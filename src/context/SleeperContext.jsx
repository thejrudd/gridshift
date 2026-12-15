import { usePublishedSchedule } from './PublishedScheduleContext.js';
import { mergeSeasonScheduleResultsIntoMap } from '../utils/seasonScheduleResults.js';
import { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo, startTransition } from 'react';
import {
  getUserByUsername,
  getLeaguesForUser,
  getLeague,
  getLeagueRosters,
  getLeagueUsers,
  getAllPlayers,
  subscribePlayersUpdates,
  getWeeksWithTeams,
  getLiveWeeklyStats,
  aggregateSeasonStats,
  getMatchups,
  getLiveMatchups,
  getWinnersBracket,
  getLosersBracket,
  getLiveWinnersBracket,
  getLiveLosersBracket,
  getNflState,
  getTradedPicks,
  getLeagueDrafts,
} from '../api/sleeperApi';
import { fetchSeasonSchedule, fetchRoster } from '../utils/playerApi';
import { DEFAULT_SCORING, importLeagueScoring } from '../utils/scoringEngine';
import { clearPlayerCache, checkAndBustCacheIfNeeded } from '../utils/playerCache';
import { createSleeperRosterSync } from '../utils/sleeperRosterSync';
import { sanitizePersistedSleeperState } from '../utils/sleeperSeasonState.js';
import { getFantasyCurrentWeek } from '../utils/fantasySeasonWeeks.js';
import { getFantasyPlayoffFormat } from '../utils/fantasyPlayoffFormat.js';
import { alignPlayoffMatchupRows } from '../utils/fantasyPlayoffMatchups.js';
import {
  getSeasonStats as getCachedSeasonStats,
  setSeasonStats as putCachedSeasonStats,
  clearStatsCache,
  checkAndBustStatsCacheIfNeeded,
  isCacheableWeeklyStats,
  CURRENT_SEASON_TTL,
} from '../utils/statsCache';
import {
  TEAM_BY_WEEK_POSITIONS,
  capSeasonPackages,
  fillScheduleWeekTeams,
  mergeFetchedWeeks,
  planSeasonWeekFetch,
  resolveStatsWeekRange,
} from '../utils/sleeperWeekTeams.js';

// Run once when this module first loads — wipes stale caches if app version changed.
checkAndBustCacheIfNeeded();
checkAndBustStatsCacheIfNeeded();

const LIVE_WEEKLY_STATS_CACHE_MS = 25_000;
const MAX_LIVE_WEEKLY_STATS_CACHE_ENTRIES = 32;

const SleeperLeagueContext = createContext(null);
const SleeperStatsContext = createContext(null);
const SleeperStatsProgressContext = createContext(0);
const SleeperStatsEnhancingContext = createContext(false);

const STORAGE_KEY = 'sleeper_state_v1';
const LEAGUE_YEAR_START_MONTH = 2; // March, zero-based
const MIN_SLEEPER_SEASON = 2017;
// Season packages held in memory (statsBySeason); older ones reload from IndexedDB.
const MAX_SEASON_PACKAGES = 3;
const ROSTER_ID_LOOKUP_CONCURRENCY = 4;
const NFL_STATE_REUSE_MS = 60_000;

// Stats loads that start before the context's own /state/nfl poll resolves
// share one request instead of each issuing their own.
let sharedNflState = null;
let sharedNflStateRequest = null;
function getNflStateShared() {
  if (sharedNflState && Date.now() - sharedNflState.at < NFL_STATE_REUSE_MS) {
    return Promise.resolve(sharedNflState.value);
  }
  if (sharedNflStateRequest) return sharedNflStateRequest;
  sharedNflStateRequest = getNflState()
    .then((value) => {
      sharedNflState = { value, at: Date.now() };
      return value;
    })
    .finally(() => { sharedNflStateRequest = null; });
  return sharedNflStateRequest;
}

/**
 * Weeks of a Sleeper season that can have stats. Completed league years are
 * every week, all final; the current one follows Sleeper's live NFL state.
 */
async function resolveSeasonWeekRange(seasonKey, knownNflState) {
  if (Number(seasonKey) < Number(AVAILABLE_SLEEPER_SEASONS[0])) {
    return resolveStatsWeekRange(null, seasonKey, { completed: true });
  }
  const state = knownNflState?.season != null
    ? knownNflState
    : await getNflStateShared().catch(() => null);
  return resolveStatsWeekRange(state, seasonKey);
}

function toCachedSeasonPackage(stored, seasonKey) {
  if (!stored?.weeklyStats) return null;
  return {
    season: seasonKey,
    weeks: stored.weeks ?? {},
    weeklyStats: stored.weeklyStats,
    seasonStats: stored.seasonStats,
    scheduleMap: stored.scheduleMap ?? null,
  };
}

// seasonKey -> in-flight refresh, shared by loadSeasonStats and loadStatsForSeason.
const seasonRefreshes = new Map();

/**
 * Bring a stored Sleeper season package up to date: fetch only the weeks the
 * planner says are missing or still open, merge them, and persist the result
 * (rows already carry Sleeper's game-time team, so nothing is re-derived).
 * Resolves `{ pkg, changed, failedWeeks }`; `pkg` is `cached` when nothing
 * needed fetching.
 */
function refreshSleeperSeasonPackage(seasonKey, cached, range, { onProgress } = {}) {
  const weeksToFetch = planSeasonWeekFetch(cached, range, { ttl: CURRENT_SEASON_TTL });
  if (cached && weeksToFetch.length === 0) {
    return Promise.resolve({ pkg: cached, changed: false, failedWeeks: [] });
  }
  const inFlight = seasonRefreshes.get(seasonKey);
  if (inFlight) return inFlight;
  const request = (async () => {
    const failedWeeks = [];
    const [fetched, schedule] = await Promise.all([
      getWeeksWithTeams(seasonKey, weeksToFetch, { onProgress, failedWeeks }),
      fetchSeasonSchedule(seasonKey).catch(() => null),
    ]);
    const merged = mergeFetchedWeeks(cached, fetched, range);
    const pkg = {
      season: seasonKey,
      weeks: merged.weeks,
      weeklyStats: merged.weeklyStats,
      seasonStats: aggregateSeasonStats(merged.weeklyStats),
      scheduleMap: schedule ?? cached?.scheduleMap ?? null,
    };
    if (Object.keys(fetched).length > 0 && isCacheableWeeklyStats(pkg.weeklyStats)) {
      void putCachedSeasonStats(`sleeper:${seasonKey}`, pkg);
    }
    return { pkg, changed: true, failedWeeks };
  })().finally(() => { seasonRefreshes.delete(seasonKey); });
  seasonRefreshes.set(seasonKey, request);
  return request;
}

function runWhenIdle(task) {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => { void task(); }, { timeout: 5000 });
  } else {
    setTimeout(() => { void task(); }, 1500);
  }
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

function getCurrentLeagueYear(date = new Date()) {
  return date.getMonth() >= LEAGUE_YEAR_START_MONTH ? date.getFullYear() : date.getFullYear() - 1;
}

function getSeasonRange() {
  const currentLeagueYear = getCurrentLeagueYear();
  return Array.from(
    { length: Math.max(1, currentLeagueYear - MIN_SLEEPER_SEASON + 1) },
    (_, index) => String(currentLeagueYear - index),
  );
}

export const AVAILABLE_SLEEPER_SEASONS = getSeasonRange();
const DEFAULT_SEASON = AVAILABLE_SLEEPER_SEASONS[0];

function loadPersistedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const state = JSON.parse(raw);
      // Drop state saved by a retired non-Sleeper connection and start fresh.
      if (state.platform === 'espn' || state.league?.platform === 'espn') return null;
      // Reset season if the persisted value falls outside the supported Sleeper season window.
      if (state.season == null || AVAILABLE_SLEEPER_SEASONS.includes(String(state.season)) === false) state.season = DEFAULT_SEASON;
      if (!Array.isArray(state.availableSeasons)) state.availableSeasons = [];
      if (!state.leaguesBySeason || typeof state.leaguesBySeason !== 'object') state.leaguesBySeason = {};
      return sanitizePersistedSleeperState(state);
    }
  } catch { /* ignore */ }
  return null;
}

function savePersistedState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch { /* quota */ }
}

function normalizeLeagueId(id) {
  return id == null ? null : String(id);
}

function getAllSeasonLeagues(leaguesBySeason) {
  return Object.values(leaguesBySeason ?? {}).flatMap((seasonLeagues) => seasonLeagues ?? []);
}

function buildLeagueLineageIds(startLeague, leaguesBySeason) {
  const ids = new Set();
  const queue = [];
  const addId = (id) => {
    const normalized = normalizeLeagueId(id);
    if (!normalized || ids.has(normalized)) return;
    ids.add(normalized);
    queue.push(normalized);
  };

  addId(startLeague?.league_id);
  addId(startLeague?.previous_league_id);

  const allLeagues = getAllSeasonLeagues(leaguesBySeason);
  while (queue.length > 0) {
    queue.shift();
    for (const item of allLeagues) {
      const leagueId = normalizeLeagueId(item?.league_id);
      const previousLeagueId = normalizeLeagueId(item?.previous_league_id);
      if (leagueId && ids.has(leagueId)) addId(previousLeagueId);
      if (previousLeagueId && ids.has(previousLeagueId)) addId(leagueId);
    }
  }

  return ids;
}

function isLeagueInLineage(candidateLeague, lineageIds) {
  const leagueId = normalizeLeagueId(candidateLeague?.league_id);
  const previousLeagueId = normalizeLeagueId(candidateLeague?.previous_league_id);
  return (leagueId && lineageIds.has(leagueId)) || (previousLeagueId && lineageIds.has(previousLeagueId));
}

function findLinkedLeagueForSeason(currentLeague, targetLeagues, leaguesBySeason) {
  if (!currentLeague || !targetLeagues?.length) return null;
  const lineageIds = buildLeagueLineageIds(currentLeague, leaguesBySeason);
  return targetLeagues.find((item) => isLeagueInLineage(item, lineageIds)) ?? null;
}

function mergeWeeklyStatsMaps(target = {}, source = {}) {
  const next = { ...(target ?? {}) };
  for (const [playerId, rows] of Object.entries(source ?? {})) {
    const byWeek = new Map(
      (next[playerId] ?? [])
        .filter((row) => Number.isFinite(Number(row?.week)))
        .map((row) => [Number(row.week), row]),
    );

    for (const row of rows ?? []) {
      const week = Number(row?.week);
      if (!Number.isFinite(week)) continue;
      byWeek.set(week, { ...(byWeek.get(week) ?? {}), ...row });
    }

    next[playerId] = [...byWeek.values()].sort((left, right) => Number(left.week) - Number(right.week));
  }
  return next;
}

function hasUsableSeasonStats(seasonStats) {
  return Object.values(seasonStats ?? {}).some((stats) => {
    const gamesPlayed = Number(stats?.gp ?? stats?.games_played ?? stats?.gamesPlayed);
    return Number.isFinite(gamesPlayed) && gamesPlayed > 0;
  });
}

function normalizeSeasonStatsPackage(pkg, seasonKey) {
  if (!isCacheableWeeklyStats(pkg?.weeklyStats)) return null;
  const seasonStats = hasUsableSeasonStats(pkg?.seasonStats)
    ? pkg.seasonStats
    : aggregateSeasonStats(pkg.weeklyStats);
  if (!hasUsableSeasonStats(seasonStats)) return null;
  return {
    ...pkg,
    season: String(pkg?.season ?? seasonKey),
    seasonStats,
  };
}
	
export function FantasyProvider({ children }) {
  const persisted = loadPersistedState();

  // Connection state
  const [sleeperUser, setSleeperUser] = useState(persisted?.sleeperUser ?? null);
  const [leagues, setLeagues] = useState(persisted?.leagues ?? []);
  const [selectedLeagueId, setSelectedLeagueId] = useState(persisted?.selectedLeagueId ?? null);
  const [league, setLeague] = useState(persisted?.league ?? null);
  const [rosters, setRosters] = useState(persisted?.rosters ?? []);
  const [leagueUsers, setLeagueUsers] = useState(persisted?.leagueUsers ?? []);
  const [season, setSeason] = useState(persisted?.season ?? DEFAULT_SEASON);
  const [availableSeasons, setAvailableSeasons] = useState(persisted?.availableSeasons ?? []);
  const [leaguesBySeason, setLeaguesBySeason] = useState(persisted?.leaguesBySeason ?? {});

  // Scoring — always re-derive from persisted league on startup so newly
  // supported scoring fields (bonus_rec_te, bonus_rec_rb, etc.) are picked
  // up without requiring the user to manually re-select their league.
  const [scoringSettings, setScoringSettings] = useState(() => {
    if (persisted?.league?.scoring_settings) {
      const imported = importLeagueScoring(persisted.league.scoring_settings);
      return { ...DEFAULT_SCORING, ...imported };
    }
    return persisted?.scoringSettings ?? DEFAULT_SCORING;
  });
  // Temporary scoring override — not persisted, always null on load.
  // { settings, leagueName, leagueId, season }
  const [scoringOverride, setScoringOverride] = useState(null);
  const [scoringOverridePaused, setScoringOverridePaused] = useState(false);
  const clearScoringOverride = useCallback(() => setScoringOverride(null), []);
  const activeScoringSettings = (scoringOverride && !scoringOverridePaused) ? scoringOverride.settings : scoringSettings;

  // Players DB
  const [players, setPlayers] = useState(null); // loaded on demand

  // Stats
  const [weeklyStats, setWeeklyStats] = useState(null); // { [playerId]: weekArray[] }
  const [seasonStats, setSeasonStats] = useState(null);  // { [playerId]: aggregated }
  const [scheduleMap, setScheduleMap] = useState(null);  // { [week]: { [teamAbbr]: { opp, home } } }
  const [statsBySeason, setStatsBySeason] = useState({});
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsEnhancing, setStatsEnhancing] = useState(false);
  const [statsProgress, setStatsProgress] = useState(0);
  const [espnIdOverrides, setEspnIdOverrides] = useState({}); // sleeperId → espnId, for null-espn_id players matched on ESPN team rosters

  // UI state
  const [connectError, setConnectError] = useState(null);
  const [connectLoading, setConnectLoading] = useState(false);
  // Sleeper's live NFL state is shared by every fantasy surface. It is not
  // persisted because a cached week is exactly what makes current-week
  // defaults drift after a slate rolls over.
  const [nflState, setNflState] = useState(null);
  const [nflStateLoading, setNflStateLoading] = useState(false);
  const [nflStateError, setNflStateError] = useState('');
  // Target season string while a changeSeason() is in flight, else null —
  // drives pending states on every season-switch control.
  const [seasonSwitching, setSeasonSwitching] = useState(null);

  const statsAbortRef = useRef(null);
  const statsLoadBySeasonRef = useRef(new Map());
  const liveWeeklyStatsRequestsRef = useRef(new Map());
  const leagueSnapshotVersionRef = useRef(0);
  const nflStateRequestRef = useRef(0);
  // Mirror of statsBySeason readable inside loadSeasonStats without adding it
  // to that callback's hand-tuned dependency array.
  const statsBySeasonRef = useRef({});
  useEffect(() => { statsBySeasonRef.current = statsBySeason; }, [statsBySeason]);
  const weeklyStatsRef = useRef(weeklyStats);
  useEffect(() => { weeklyStatsRef.current = weeklyStats; }, [weeklyStats]);
  const statsLoadingRef = useRef(statsLoading);
  useEffect(() => { statsLoadingRef.current = statsLoading; }, [statsLoading]);
  // Season whose null-espn_id roster lookup has run or is running.
  const espnIdLookupSeasonRef = useRef(null);
  // statsBySeason keys, least recently stored first (see capSeasonPackages).
  const seasonRecencyRef = useRef([]);
  const seasonRef = useRef(season);
  useEffect(() => { seasonRef.current = season; }, [season]);
  const nflStateRef = useRef(nflState);
  useEffect(() => { nflStateRef.current = nflState; }, [nflState]);
  const leagueUserById = useMemo(
    () => new Map((leagueUsers ?? []).map((user) => [user.user_id, user])),
    [leagueUsers],
  );

  const resetFantasyState = useCallback(() => {
    leagueSnapshotVersionRef.current += 1;
    setSleeperUser(null);
    setLeagues([]);
    setSelectedLeagueId(null);
    setLeague(null);
    setRosters([]);
    setLeagueUsers([]);
    setAvailableSeasons([]);
    setLeaguesBySeason({});
    setNflState(null);
    setNflStateLoading(false);
    setNflStateError('');
    setScoringSettings(DEFAULT_SCORING);
    setScoringOverride(null);
    setScoringOverridePaused(false);
    setPlayers(null);
    setWeeklyStats(null);
    setSeasonStats(null);
    setScheduleMap(null);
    setStatsBySeason({});
    seasonRecencyRef.current = [];
    espnIdLookupSeasonRef.current = null;
    setStatsEnhancing(false);
    statsAbortRef.current = false;
    statsLoadBySeasonRef.current.clear();
    localStorage.removeItem(STORAGE_KEY);
    clearPlayerCache();
    void clearStatsCache();
  }, []);

  const refreshNflState = useCallback(async ({ silent = false } = {}) => {
    const requestId = nflStateRequestRef.current + 1;
    nflStateRequestRef.current = requestId;

    if (!selectedLeagueId || !season) {
      if (!silent) {
        setNflState(null);
        setNflStateLoading(false);
        setNflStateError('');
      }
      return null;
    }

    if (!silent) {
      setNflStateLoading(true);
      setNflStateError('');
    }

    try {
      const payload = await getNflState();
      if (requestId !== nflStateRequestRef.current) return null;
      setNflState(payload ?? null);
      setNflStateError('');
      return payload ?? null;
    } catch (error) {
      if (requestId !== nflStateRequestRef.current) return null;
      setNflStateError(error?.message ?? 'Could not confirm the current NFL week.');
      return null;
    } finally {
      if (requestId === nflStateRequestRef.current) setNflStateLoading(false);
    }
  }, [season, selectedLeagueId]);

  // Refresh on connection, when the window regains focus, and periodically
  // while the app remains open. This keeps every fantasy surface on the same
  // rollover without each page issuing its own state request.
  useEffect(() => {
    if (!selectedLeagueId || !season) {
      nflStateRequestRef.current += 1;
      setNflState(null);
      setNflStateLoading(false);
      setNflStateError('');
      return undefined;
    }

    void refreshNflState();
    const refreshSilently = () => { void refreshNflState({ silent: true }); };
    const intervalId = typeof window !== 'undefined'
      ? window.setInterval(refreshSilently, 5 * 60 * 1000)
      : null;
    if (typeof window !== 'undefined') window.addEventListener('focus', refreshSilently);

    return () => {
      nflStateRequestRef.current += 1;
      if (intervalId != null) window.clearInterval(intervalId);
      if (typeof window !== 'undefined') window.removeEventListener('focus', refreshSilently);
    };
  }, [refreshNflState, season, selectedLeagueId]);

  const currentFantasyWeek = useMemo(
    () => getFantasyCurrentWeek({
      state: selectedLeagueId ? nflState : null,
      league,
      season,
    }),
    [league, nflState, season, selectedLeagueId],
  );

  // Persist key state to localStorage
  useEffect(() => {
    savePersistedState({
      sleeperUser,
      leagues,
      selectedLeagueId,
      league,
      rosters,
      leagueUsers,
      season,
      availableSeasons,
      leaguesBySeason,
      scoringSettings,
    });
  }, [sleeperUser, leagues, selectedLeagueId, league, rosters, leagueUsers, season, availableSeasons, leaguesBySeason, scoringSettings]);

  // ── Connection flow ─────────────────────────────────────────────────────────

  const discoverUserLeagueSeasons = useCallback(async (userId, preferredSeason = null) => {
    const requestVersion = leagueSnapshotVersionRef.current;
    const seasonEntries = await Promise.all(
      AVAILABLE_SLEEPER_SEASONS.map(async (seasonKey) => {
        try {
          const seasonLeagues = await getLeaguesForUser(userId, seasonKey);
          return [seasonKey, seasonLeagues ?? []];
        } catch {
          return [seasonKey, []];
        }
      }),
    );

    if (requestVersion !== leagueSnapshotVersionRef.current) return null;

    const nextLeaguesBySeason = Object.fromEntries(seasonEntries);
    const nextAvailableSeasons = AVAILABLE_SLEEPER_SEASONS.filter((seasonKey) => (nextLeaguesBySeason[seasonKey]?.length ?? 0) > 0);
    const nextSeason =
      (preferredSeason && nextAvailableSeasons.includes(preferredSeason) ? preferredSeason : null)
      ?? nextAvailableSeasons[0]
      ?? DEFAULT_SEASON;

    setAvailableSeasons(nextAvailableSeasons);
    setLeaguesBySeason(nextLeaguesBySeason);
    setSeason(nextSeason);
    setLeagues(nextLeaguesBySeason[nextSeason] ?? []);

    return {
      leaguesBySeason: nextLeaguesBySeason,
      availableSeasons: nextAvailableSeasons,
      season: nextSeason,
    };
  }, []);

  const connect = useCallback(async (username) => {
    setConnectError(null);
    setConnectLoading(true);
    try {
      const user = await getUserByUsername(username.trim().toLowerCase());
      if (!user?.user_id) throw new Error('User not found. Check your Sleeper username.');
      setSleeperUser(user);
      await discoverUserLeagueSeasons(user.user_id, season);

      return user;
    } catch (err) {
      setConnectError(err.message);
      throw err;
    } finally {
      setConnectLoading(false);
    }
  }, [discoverUserLeagueSeasons, season]);

  const loadLeagueSelection = useCallback(async (leagueId) => {
    const requestVersion = leagueSnapshotVersionRef.current;
    const [leagueData, rostersData, usersData] = await Promise.all([
      getLeague(leagueId),
      getLeagueRosters(leagueId),
      getLeagueUsers(leagueId),
    ]);

    if (requestVersion !== leagueSnapshotVersionRef.current) return null;

    setLeague(leagueData);
    setRosters(rostersData ?? []);
    setLeagueUsers(usersData ?? []);
    setSelectedLeagueId(leagueId);

    // Auto-import league scoring settings
    if (leagueData?.scoring_settings) {
      const imported = importLeagueScoring(leagueData.scoring_settings);
      setScoringSettings({ ...DEFAULT_SCORING, ...imported });
    }
  }, []);

  const clearLeagueSnapshot = useCallback(() => {
    leagueSnapshotVersionRef.current += 1;
    setSelectedLeagueId(null);
    setLeague(null);
    setRosters([]);
    setLeagueUsers([]);
  }, []);

  const selectLeague = useCallback(async (leagueId) => {
    setConnectError(null);
    setConnectLoading(true);
    try {
      clearLeagueSnapshot();
      await loadLeagueSelection(leagueId);
    } catch (err) {
      setConnectError(err.message);
      throw err;
    } finally {
      setConnectLoading(false);
    }
  }, [clearLeagueSnapshot, loadLeagueSelection]);

  const disconnect = useCallback(() => {
    resetFantasyState();
  }, [resetFantasyState]);

  const changeSeason = useCallback(async (newSeason) => {
    const targetSeason = String(newSeason);
    if (targetSeason === String(season)) return;

    setConnectError(null);
    setSeasonSwitching(targetSeason);
    const initialSwitchVersion = leagueSnapshotVersionRef.current + 1;
    leagueSnapshotVersionRef.current = initialSwitchVersion;

    const previousLeague = league;
    const previousSelectedLeagueId = selectedLeagueId;
    clearLeagueSnapshot();
    const switchVersion = leagueSnapshotVersionRef.current;
    setSeason(targetSeason);
    setLeagues([]);
    setWeeklyStats(null);
    setSeasonStats(null);
    setStatsEnhancing(false);
    statsAbortRef.current = false; // allow reload on season change

    if (sleeperUser) {
      try {
        const cachedLeagues = leaguesBySeason[targetSeason];
        if (cachedLeagues == null) setConnectLoading(true);
        const userLeagues = cachedLeagues ?? await getLeaguesForUser(sleeperUser.user_id, targetSeason);
        if (switchVersion !== leagueSnapshotVersionRef.current) return;
        const nextLeaguesBySeason = cachedLeagues == null
          ? { ...leaguesBySeason, [targetSeason]: userLeagues ?? [] }
          : leaguesBySeason;
        if (cachedLeagues == null) {
          setLeaguesBySeason(nextLeaguesBySeason);
          if ((userLeagues?.length ?? 0) > 0) {
            setAvailableSeasons((prev) => (prev.includes(targetSeason) ? prev : [...prev, targetSeason].sort((a, b) => Number(b) - Number(a))));
          }
        }
        setLeagues(userLeagues ?? []);
        const linkedLeague = findLinkedLeagueForSeason(previousLeague, userLeagues ?? [], nextLeaguesBySeason);
        const stillExists = userLeagues?.find(l => normalizeLeagueId(l.league_id) === normalizeLeagueId(previousSelectedLeagueId));
        const targetLeague = linkedLeague ?? stillExists;
        if (targetLeague) {
          await loadLeagueSelection(targetLeague.league_id);
        }
      } catch { /* ignore */ }
      finally {
        if (switchVersion === leagueSnapshotVersionRef.current) setConnectLoading(false);
      }
    }
    if (switchVersion === leagueSnapshotVersionRef.current) setSeasonSwitching(null);
  }, [clearLeagueSnapshot, sleeperUser, selectedLeagueId, leaguesBySeason, season, league, loadLeagueSelection]);

  useEffect(() => {
    if (!sleeperUser?.user_id || connectLoading) return;
    if (Object.keys(leaguesBySeason).length === AVAILABLE_SLEEPER_SEASONS.length) return;

    let cancelled = false;
    void (async () => {
      try {
        const discovered = await discoverUserLeagueSeasons(sleeperUser.user_id, season);
        if (cancelled || !discovered) return;

        if (selectedLeagueId) {
          const stillExists = (discovered.leaguesBySeason[discovered.season] ?? []).some((item) => item.league_id === selectedLeagueId);
          if (!stillExists) {
            setSelectedLeagueId(null);
            setLeague(null);
            setRosters([]);
            setLeagueUsers([]);
          }
        }
      } catch {
        // Ignore background refresh failures and keep persisted state.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sleeperUser, connectLoading, leaguesBySeason, season, selectedLeagueId, discoverUserLeagueSeasons]);

  // Keep the authoritative Sleeper roster collection current for every view
  // that consumes league context. The controller pauses while hidden and
  // ignores any response that resolves after this league session is replaced.
  useEffect(() => {
    if (!selectedLeagueId) return undefined;

    const rosterSync = createSleeperRosterSync({
      leagueId: selectedLeagueId,
      fetchRosters: getLeagueRosters,
      applyRosters: setRosters,
    });
    rosterSync.start();
    return () => rosterSync.stop();
  }, [selectedLeagueId]);

  // Store one season package in statsBySeason, keeping at most
  // MAX_SEASON_PACKAGES; the selected season is never evicted.
  const storeSeasonPackage = useCallback((seasonKey, pkg) => {
    setStatsBySeason((current) => {
      const { packages, recency } = capSeasonPackages(
        { ...current, [seasonKey]: pkg },
        seasonRecencyRef.current,
        seasonKey,
        { limit: MAX_SEASON_PACKAGES, keep: [String(seasonRef.current)] },
      );
      seasonRecencyRef.current = recency;
      return packages;
    });
  }, []);

  // ── Player DB ───────────────────────────────────────────────────────────────

  const loadPlayers = useCallback(async () => {
    if (players && Object.keys(players).length > 0) return players;
    const data = await getAllPlayers();
    setPlayers(data);
    return data;
  }, [players]);

  // A stale players DB served from IndexedDB is replaced in this session once
  // its background refresh lands (injury and team designations move daily).
  useEffect(() => subscribePlayersUpdates((fresh) => {
    setPlayers((current) => (current ? fresh : current));
  }), []);

  // ── Stats loading ───────────────────────────────────────────────────────────

  const loadSeasonStats = useCallback(async () => {
    const requestVersion = leagueSnapshotVersionRef.current;
    const isCurrentRequest = () => requestVersion === leagueSnapshotVersionRef.current;
    if (statsAbortRef.current) return; // guard against concurrent calls
    // Already loaded for the selected season — prevents re-entrant loops from
    // views that call loadSeasonStats whenever its identity changes.
    if (weeklyStats && seasonStats) return;
    statsAbortRef.current = true;

    const seasonKey = String(season);
    const applyPackage = (pkg) => {
      if (!isCurrentRequest()) return;
      setWeeklyStats(pkg.weeklyStats);
      setSeasonStats(pkg.seasonStats);
      setScheduleMap(pkg.scheduleMap ?? null);
      storeSeasonPackage(seasonKey, pkg);
    };

    // In-memory per-season cache — instant on revisits within this session.
    // Its rows already carry game-time teams, so nothing is re-derived.
    const memHit = statsBySeasonRef.current[seasonKey];
    if (memHit?.weeklyStats) {
      if (!isCurrentRequest()) return;
      applyPackage(memHit);
      setStatsEnhancing(false);
      setStatsProgress(100);
      statsAbortRef.current = false;
      return;
    }

    setStatsLoading(true);
    setStatsProgress(0);

    try {
      // Persistent cache (IndexedDB): serve the stored package at once, then
      // fetch only weeks that are missing or still open (normally just the
      // current week). Completed weeks are never fetched again.
      const cached = toCachedSeasonPackage(await getCachedSeasonStats(`sleeper:${seasonKey}`), seasonKey);
      if (cached) {
        applyPackage(cached);
        if (isCurrentRequest()) {
          setStatsProgress(100);
          setStatsLoading(false);
        }
      }

      const range = await resolveSeasonWeekRange(seasonKey, nflStateRef.current);
      const { pkg, changed } = await refreshSleeperSeasonPackage(seasonKey, cached, range, {
        onProgress: (done, total) => {
          if (!cached && isCurrentRequest()) setStatsProgress(Math.round((done / total) * 100));
        },
      });
      if (changed) applyPackage(pkg);
      if (isCurrentRequest()) setStatsProgress(100);
    } catch (err) {
      console.error('Failed to load stats:', err);
    } finally {
      if (isCurrentRequest()) {
        statsAbortRef.current = false;
        setStatsLoading(false);
      }
    }
  }, [season, seasonStats, storeSeasonPackage, weeklyStats]); // removed statsLoading — guarded by ref instead

  const loadStatsForSeason = useCallback(async (targetSeason) => {
    const seasonKey = String(targetSeason ?? season ?? '').trim();
    if (!seasonKey) return null;

    if (seasonKey === String(season)) {
      const selectedSeasonPackage = normalizeSeasonStatsPackage({
        season: seasonKey,
        weeklyStats,
        seasonStats,
        scheduleMap,
      }, seasonKey);
      if (selectedSeasonPackage) return selectedSeasonPackage;
    }

    const cached = statsBySeason[seasonKey];
    const normalizedCached = normalizeSeasonStatsPackage(cached, seasonKey);
    if (normalizedCached) {
      if (normalizedCached.seasonStats !== cached.seasonStats) {
        storeSeasonPackage(seasonKey, normalizedCached);
      }
      return normalizedCached;
    }

    const inFlight = statsLoadBySeasonRef.current.get(seasonKey);
    if (inFlight) return inFlight;

    const request = (async () => {
      // Persistent cache (IndexedDB): completed weeks are kept permanently and
      // only missing or still-open weeks are fetched.
      const cached = toCachedSeasonPackage(await getCachedSeasonStats(`sleeper:${seasonKey}`), seasonKey);
      const range = await resolveSeasonWeekRange(seasonKey, nflStateRef.current);
      let { pkg, failedWeeks } = await refreshSleeperSeasonPackage(seasonKey, cached, range);
      let nextPackage = normalizeSeasonStatsPackage(pkg, seasonKey);

      // A transient provider failure previously left an empty package in memory,
      // which looked like a completed load and permanently suppressed retries.
      // Failed weeks have no stored metadata, so a retry fetches only those.
      if (!nextPackage && failedWeeks.length > 0) {
        ({ pkg } = await refreshSleeperSeasonPackage(seasonKey, pkg, range));
        nextPackage = normalizeSeasonStatsPackage(pkg, seasonKey);
      }
      if (!nextPackage) {
        throw new Error(`Sleeper did not return usable ${seasonKey} player production.`);
      }
      storeSeasonPackage(seasonKey, nextPackage);
      return nextPackage;
    })().finally(() => {
      statsLoadBySeasonRef.current.delete(seasonKey);
    });

    statsLoadBySeasonRef.current.set(seasonKey, request);
    return request;
  }, [season, weeklyStats, seasonStats, scheduleMap, statsBySeason, storeSeasonPackage]);

  const refreshLiveWeeklyStats = useCallback(async (requestedSeason = season, requestedWeek) => {
    const seasonKey = String(requestedSeason ?? '').trim();
    const week = Number(requestedWeek);
    if (
      !selectedLeagueId
      || !seasonKey
      || seasonKey !== String(season)
      || !Number.isInteger(week)
      || week < 1
    ) return null;

    const providerKey = `${selectedLeagueId}:${seasonKey}:${week}`;
    const refreshCache = liveWeeklyStatsRequestsRef.current;
    const now = Date.now();
    const trimRefreshCache = (protectedKey = null) => {
      const trimmedAt = Date.now();
      for (const [key, entry] of refreshCache) {
        if (!entry.promise && (!entry.rawStats || trimmedAt - entry.fetchedAt >= LIVE_WEEKLY_STATS_CACHE_MS)) {
          refreshCache.delete(key);
        }
      }
      while (refreshCache.size > MAX_LIVE_WEEKLY_STATS_CACHE_ENTRIES) {
        const oldestSettledKey = [...refreshCache.entries()].find(([key, entry]) => (
          key !== protectedKey && !entry.promise
        ))?.[0];
        if (!oldestSettledKey) break;
        refreshCache.delete(oldestSettledKey);
      }
    };
    const applyWeekRows = (weekRows) => {
      if (!weeklyStatsRef.current || statsLoadingRef.current) return false;

      const nextWeeklyStats = mergeWeeklyStatsMaps(weeklyStatsRef.current, weekRows);
      weeklyStatsRef.current = nextWeeklyStats;
      const nextSeasonStats = aggregateSeasonStats(nextWeeklyStats);

      const existingPackage = statsBySeasonRef.current[seasonKey];
      let nextStatsBySeason = statsBySeasonRef.current;
      if (existingPackage?.weeklyStats) {
        nextStatsBySeason = {
          ...statsBySeasonRef.current,
          [seasonKey]: {
            ...existingPackage,
            weeklyStats: nextWeeklyStats,
            seasonStats: nextSeasonStats ?? existingPackage.seasonStats,
          },
        };
        statsBySeasonRef.current = nextStatsBySeason;
      }

      startTransition(() => {
        setWeeklyStats(nextWeeklyStats);
        setSeasonStats(nextSeasonStats);
        if (existingPackage?.weeklyStats) setStatsBySeason(nextStatsBySeason);
      });
      return true;
    };
    trimRefreshCache();
    const cachedRequest = refreshCache.get(providerKey);
    if (cachedRequest?.promise) return cachedRequest.promise;
    if (cachedRequest?.rawStats && now - cachedRequest.fetchedAt < LIVE_WEEKLY_STATS_CACHE_MS) {
      const cachedWeekRows = Object.fromEntries(Object.entries(cachedRequest.rawStats).map(([playerId, stats]) => (
        [playerId, [{ week, ...(stats ?? {}) }]]
      )));
      applyWeekRows(cachedWeekRows);
      return cachedRequest.rawStats;
    }

    const requestVersion = leagueSnapshotVersionRef.current;
    const requestLeagueId = selectedLeagueId;
    const entry = cachedRequest ?? { fetchedAt: 0, rawStats: null, promise: null };
    const request = (async () => {
      try {
        const rawStats = await getLiveWeeklyStats(seasonKey, week) ?? {};
        const weekRows = Object.fromEntries(Object.entries(rawStats).map(([playerId, stats]) => (
          [playerId, [{ week, ...(stats ?? {}) }]]
        )));

        if (
          requestVersion !== leagueSnapshotVersionRef.current
          || requestLeagueId !== selectedLeagueId
          || seasonKey !== String(season)
        ) return null;

        applyWeekRows(weekRows);

        entry.rawStats = rawStats;
        entry.fetchedAt = Date.now();
        refreshCache.set(providerKey, entry);
        return rawStats;
      } finally {
        entry.promise = null;
        trimRefreshCache(providerKey);
      }
    })();

    entry.promise = request;
    refreshCache.set(providerKey, entry);
    trimRefreshCache(providerKey);
    return request;
  }, [season, selectedLeagueId]);

  // Game-time teams — see docs/Architecture Map.md › SleeperContext. Sleeper's
  // weekly rows already carry each player's team and opponent for that week
  // (sleeperWeekTeams.js), so no per-player lookup runs. This only fills rows
  // that still have no team (a live-feed row for a player with no earlier
  // row) from his current team and the schedule, as the old Pass 3 did.
  useEffect(() => {
    if (statsLoading || !weeklyStats || !players || !scheduleMap) return;
    const filled = fillScheduleWeekTeams(weeklyStats, players, scheduleMap);
    if (!filled) return;
    startTransition(() => {
      setWeeklyStats((prev) => (
        prev === weeklyStats ? filled : (fillScheduleWeekTeams(prev, players, scheduleMap) ?? prev)
      ));
    });
  }, [statsLoading, weeklyStats, players, scheduleMap]);

  // ESPN ids for players Sleeper lists without one, matched by name on their
  // current team's ESPN roster. Headshots, search and the player drill-in read
  // espnIdOverrides. Runs once per season, after first paint, a few rosters at
  // a time; the rosters are cached for a day (playerApi.js fetchRoster).
  useEffect(() => {
    if (!weeklyStats || !players) return;
    if (espnIdLookupSeasonRef.current === season) return;
    const candidates = Object.keys(weeklyStats).filter((id) => {
      const player = players[id];
      return player && TEAM_BY_WEEK_POSITIONS.has(player.position) && !player.espn_id && player.team;
    });
    espnIdLookupSeasonRef.current = season;
    if (!candidates.length) return;
    const requestVersion = leagueSnapshotVersionRef.current;
    runWhenIdle(async () => {
      const teamsNeeded = [...new Set(candidates.map((id) => players[id].team.toUpperCase()))];
      const rosterResults = await mapWithConcurrency(
        teamsNeeded,
        ROSTER_ID_LOOKUP_CONCURRENCY,
        (team) => fetchRoster(team).catch(() => []),
      );
      if (requestVersion !== leagueSnapshotVersionRef.current) return;
      const teamRosters = Object.fromEntries(teamsNeeded.map((team, index) => [team, rosterResults[index] ?? []]));
      const normalizeName = (name) =>
        (name ?? '').toLowerCase().replace(/\./g, '').replace(/\s+(jr|sr|ii|iii|iv|v)$/i, '').trim();
      const resolvedEspnIds = {};
      for (const sleeperId of candidates) {
        const player = players[sleeperId];
        const roster = teamRosters[player.team.toUpperCase()] ?? [];
        const normSleeper = normalizeName(player.full_name);
        const match = roster.find((entry) => entry.displayName?.toLowerCase() === player.full_name?.toLowerCase())
          ?? roster.find((entry) => normalizeName(entry.displayName) === normSleeper);
        if (match) resolvedEspnIds[sleeperId] = match.id;
      }
      if (Object.keys(resolvedEspnIds).length > 0) {
        startTransition(() => {
          setEspnIdOverrides((prev) => ({ ...prev, ...resolvedEspnIds }));
        });
      }
    });
  }, [weeklyStats, players, season]);

  // ── Derived helpers ─────────────────────────────────────────────────────────

  // Find this user's roster in the league
  const myRoster = useCallback(() => {
    if (!sleeperUser || !rosters.length) return null;
    return rosters.find(r => r.owner_id === sleeperUser.user_id) ?? null;
  }, [sleeperUser, rosters]);

  // Map user_id → display name from leagueUsers
  const getUserDisplayName = useCallback((userId) => {
    const u = leagueUserById.get(userId);
    if (!u) return 'Unknown';
    return u.metadata?.team_name || u.display_name || u.username || 'Unknown';
  }, [leagueUserById]);

  const isConnected = !!sleeperUser;
  const hasLeague = !!selectedLeagueId && !!league;
  const linkedLeagueHistory = useMemo(() => {
    if (!league) return [];
    const combinedLeaguesBySeason = {
      ...leaguesBySeason,
      [season]: leaguesBySeason[season] ?? leagues,
    };
    const lineageIds = buildLeagueLineageIds(league, combinedLeaguesBySeason);
    const linkedHistory = Object.entries(combinedLeaguesBySeason)
      .map(([seasonKey, seasonLeagues]) => ({
        season: String(seasonKey),
        league: (seasonLeagues ?? []).find((item) => isLeagueInLineage(item, lineageIds)) ?? null,
      }))
      .filter((entry) => entry.league);
    const currentSeason = String(league.season ?? season);
    if (!linkedHistory.some((entry) => entry.season === currentSeason)) {
      linkedHistory.push({ season: currentSeason, league });
    }
    return linkedHistory.sort((a, b) => Number(b.season) - Number(a.season));
  }, [league, leaguesBySeason, leagues, season]);

  const linkedLeagueSeasonOptions = useMemo(
    () => linkedLeagueHistory.map((entry) => entry.season),
    [linkedLeagueHistory],
  );

  // Read through a ref so loadMatchups keeps its identity when the league
  // snapshot refreshes; consumers re-run their effects on a new identity.
  const playoffLeagueRef = useRef(league);
  playoffLeagueRef.current = league;

  const loadMatchups = useCallback(async (leagueId, week, { fresh = false } = {}) => {
    const rowsRequest = fresh ? getLiveMatchups(leagueId, week) : getMatchups(leagueId, week);
    // Sleeper's playoff-week matchup ids do not follow the bracket. Pair
    // playoff weeks of the selected league by its published bracket instead.
    const playoffLeague = playoffLeagueRef.current;
    const format = normalizeLeagueId(playoffLeague?.league_id) === normalizeLeagueId(leagueId)
      ? getFantasyPlayoffFormat(playoffLeague)
      : null;
    if (!format || Number(week) < format.playoffStart || Number(week) > format.lastPlayoffWeek) return rowsRequest;
    const [rows, winnersBracket, losersBracket] = await Promise.all([
      rowsRequest,
      (fresh ? getLiveWinnersBracket(leagueId) : getWinnersBracket(leagueId)).catch(() => null),
      (fresh ? getLiveLosersBracket(leagueId) : getLosersBracket(leagueId)).catch(() => null),
    ]);
    // A failed bracket read must not hand back schedule ids for a playoff
    // week. Callers keep their last rows on an error.
    if (winnersBracket == null) throw new Error('Sleeper playoff bracket unavailable');
    return alignPlayoffMatchupRows(rows, { league: playoffLeague, week: Number(week), winnersBracket, losersBracket });
  }, []);

  const getTradedPicksForLeague = useCallback(async (leagueId) => getTradedPicks(leagueId), []);

  const getLeagueDraftsForLeague = useCallback(async (leagueId) => getLeagueDrafts(leagueId), []);

  const leagueValue = useMemo(() => ({
    fantasyUser: sleeperUser,
    sleeperUser,
    leagues,
    selectedLeagueId,
    league,
    rosters,
    leagueUsers,
    season,
    availableSeasons,
    leaguesBySeason,
    linkedLeagueSeasonOptions,
    linkedLeagueHistory,
    scoringSettings,
    scoringOverride,
    scoringOverridePaused,
    activeScoringSettings,
    connectError,
    connectLoading,
    seasonSwitching,
    nflState,
    nflStateLoading,
    nflStateError,
    refreshNflState,
    currentFantasyWeek,
    isConnected,
    hasLeague,
    connect,
    connectSleeper: connect,
    selectLeague,
    disconnect,
    changeSeason,
    loadMatchups,
    getTradedPicksForLeague,
    getLeagueDraftsForLeague,
    setScoringSettings,
    setScoringOverride,
    clearScoringOverride,
    setScoringOverridePaused,
    setConnectError,
    myRoster,
    getUserDisplayName,
  }), [
    sleeperUser,
    leagues,
    selectedLeagueId,
    league,
    rosters,
    leagueUsers,
    season,
    availableSeasons,
    leaguesBySeason,
    linkedLeagueSeasonOptions,
    linkedLeagueHistory,
    scoringSettings,
    scoringOverride,
    scoringOverridePaused,
    activeScoringSettings,
    connectError,
    connectLoading,
    seasonSwitching,
    nflState,
    nflStateLoading,
    nflStateError,
    refreshNflState,
    currentFantasyWeek,
    isConnected,
    hasLeague,
    connect,
    selectLeague,
    disconnect,
    changeSeason,
    loadMatchups,
    getTradedPicksForLeague,
    getLeagueDraftsForLeague,
    clearScoringOverride,
    myRoster,
    getUserDisplayName,
  ]);
  const publishedSchedule = usePublishedSchedule();
  const currentScheduleMap = useMemo(
    () => mergeSeasonScheduleResultsIntoMap(scheduleMap, publishedSchedule, season),
    [scheduleMap, publishedSchedule, season],
  );
  const statsValue = useMemo(() => ({
    players,
    weeklyStats,
    seasonStats,
    scheduleMap: currentScheduleMap,
    statsBySeason,
    statsLoading,
    espnIdOverrides,
    loadPlayers,
    loadSeasonStats,
    loadStatsForSeason,
    refreshLiveWeeklyStats,
  }), [
    players,
    weeklyStats,
    seasonStats,
    currentScheduleMap,
    statsBySeason,
    statsLoading,
    espnIdOverrides,
    loadPlayers,
    loadSeasonStats,
    loadStatsForSeason,
    refreshLiveWeeklyStats,
  ]);

  return (
    <SleeperLeagueContext.Provider value={leagueValue}>
      <SleeperStatsContext.Provider value={statsValue}>
        <SleeperStatsEnhancingContext.Provider value={statsEnhancing}>
          <SleeperStatsProgressContext.Provider value={statsProgress}>
            {children}
          </SleeperStatsProgressContext.Provider>
        </SleeperStatsEnhancingContext.Provider>
      </SleeperStatsContext.Provider>
    </SleeperLeagueContext.Provider>
  );
}

export const SleeperProvider = FantasyProvider;

export function useFantasyLeague() {
  const ctx = useContext(SleeperLeagueContext);
  if (!ctx) throw new Error('useFantasyLeague must be used inside <FantasyProvider>');
  return ctx;
}

export function useFantasyStats() {
  const ctx = useContext(SleeperStatsContext);
  if (!ctx) throw new Error('useFantasyStats must be used inside <FantasyProvider>');
  return ctx;
}

// Dev-only: lets the Live sandbox's synthetic league stand in for the connected
// one under a single subtree (Fantasy Matchups), so its drill-ins read the same
// league. `value` null renders children unchanged. Never used in production:
// the sandbox returns null there.
export function FantasyBaseOverride({ value, children }) {
  const league = useContext(SleeperLeagueContext);
  const stats = useContext(SleeperStatsContext);
  const leagueValue = useMemo(() => (value ? { ...league, ...value } : league), [league, value]);
  const statsValue = useMemo(() => (value ? { ...stats, ...value } : stats), [stats, value]);
  if (!value) return children;
  return (
    <SleeperLeagueContext.Provider value={leagueValue}>
      <SleeperStatsContext.Provider value={statsValue}>
        {children}
      </SleeperStatsContext.Provider>
    </SleeperLeagueContext.Provider>
  );
}

export function useFantasyBase() {
  return { ...useFantasyLeague(), ...useFantasyStats() };
}

export function useFantasyStatsProgress() {
  return useContext(SleeperStatsProgressContext);
}

export function useFantasyStatsEnhancing() {
  return useContext(SleeperStatsEnhancingContext);
}

export function useFantasy() {
  const ctx = useFantasyBase();
  const statsProgress = useFantasyStatsProgress();
  const statsEnhancing = useFantasyStatsEnhancing();
  return { ...ctx, statsProgress, statsEnhancing };
}

export function useSleeperLeague() {
  return useFantasyLeague();
}

export function useSleeperStats() {
  return useFantasyStats();
}

export function useSleeperBase() {
  return useFantasyBase();
}

export function useSleeperStatsProgress() {
  return useFantasyStatsProgress();
}

export function useSleeperStatsEnhancing() {
  return useFantasyStatsEnhancing();
}

export function useSleeper() {
  return useFantasy();
}
