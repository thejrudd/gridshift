// Persistent per-season stats cache backed by IndexedDB.
//
// Sleeper weekly-stat packages are multiple MB per season (all NFL players ×
// 18 weeks), so they can't live in localStorage alongside the nfl_pc_ player
// cache — IndexedDB stores structured clones without a main-thread
// JSON.stringify and has a far larger quota. Semantics mirror playerCache.js:
// permanent entries for completed seasons, TTL for the current season, and a
// version bust at startup.

const DB_NAME = 'gridshift-stats';
const DB_VERSION = 1;
const STORE = 'seasonStats';
const VERSION_KEY = 'gs_stats_cache_version';

// Bump when the cached package shape changes independently of the app version.
// v2: weekly rows carry Sleeper's game-time team (team/opp/_teamSource) and the
// package stores per-week metadata `weeks: { [week]: { fetchedAt, final } }`,
// so completed weeks are kept permanently and only open weeks are refetched.
// The same store also holds the Sleeper players DB (sleeperApi.js).
export const STATS_CACHE_SCHEMA_VERSION = 2;

// A week that is not final yet (the current week) is refetched after this.
export const CURRENT_SEASON_TTL = 1 * 60 * 60 * 1000; // 1 hour

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('indexedDB open blocked'));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Read a cached season package. Returns the stored entry
 * `{ ts, schemaVersion, season, weeks, weeklyStats, seasonStats, scheduleMap }`
 * or null on miss/any storage failure. TTL/staleness is the caller's decision
 * (the caller knows whether the season is completed).
 */
export async function getSeasonStats(key) {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readonly');
    const entry = await requestToPromise(tx.objectStore(STORE).get(key));
    if (!entry || entry.schemaVersion !== STATS_CACHE_SCHEMA_VERSION) return null;
    return entry;
  } catch {
    return null;
  }
}

/**
 * Persist a season package. Silently no-ops on storage failure
 * (Safari private mode, quota, blocked upgrades).
 */
export async function setSeasonStats(key, pkg) {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ ts: Date.now(), schemaVersion: STATS_CACHE_SCHEMA_VERSION, ...pkg }, key);
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch { /* ignore — cache is best-effort */ }
}

const PLAYERS_DB_KEY = 'sleeper:players:nfl';

/**
 * True when a cached entry is either the self-revalidating Sleeper players DB
 * (24h TTL) or a season package whose recorded weeks are all final. These
 * entries survive routine app-version bumps so patch releases don't force
 * multi-MB re-downloads on mobile or desktop.
 */
export function isCompletedStatsEntry(key, entry) {
  if (!entry || entry.schemaVersion !== STATS_CACHE_SCHEMA_VERSION) return false;
  if (key === PLAYERS_DB_KEY) return Boolean(entry.players && typeof entry.players === 'object');
  const weekEntries = entry.weeks && typeof entry.weeks === 'object' ? Object.values(entry.weeks) : [];
  return weekEntries.length > 0 && weekEntries.every((weekMeta) => weekMeta?.final === true);
}

export async function clearVolatileStatsCache() {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const cursorRequest = store.openCursor();
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      if (!isCompletedStatsEntry(cursor.key, cursor.value)) cursor.delete();
      cursor.continue();
    };
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch { /* ignore */ }
}

export async function clearStatsCache() {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch { /* ignore */ }
}

/**
 * Called once at app startup, next to checkAndBustCacheIfNeeded(). Evicts
 * volatile current-season and outdated-schema entries on release while keeping
 * completed historical seasons and the self-revalidating players directory.
 */
export function checkAndBustStatsCacheIfNeeded() {
  try {
    const stored = localStorage.getItem(VERSION_KEY);
    const current = __APP_VERSION__;
    if (stored !== current) {
      void clearVolatileStatsCache();
      localStorage.setItem(VERSION_KEY, current);
    }
  } catch { /* ignore — Safari private mode, quota errors, etc. */ }
}

/**
 * A weekly-stats package ({ [player_id]: Array<{week, ...}> }) is cacheable
 * when no week fetch failed and at least one player has data. Guards against
 * permanently caching a package produced during a network failure.
 */
export function isCacheableWeeklyStats(weeklyStats, failedWeekCount = 0) {
  return failedWeekCount === 0
    && weeklyStats != null
    && typeof weeklyStats === 'object'
    && Object.keys(weeklyStats).length > 0;
}
