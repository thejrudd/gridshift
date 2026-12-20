import { useSyncExternalStore } from 'react';
import {
  createPushSubscription,
  deleteMyPushSubscription,
  getMyPushSubscription,
  getPushStatus,
  sendTestPush,
  updateMyPushSubscription,
} from '../api/pushApi.js';
import { getTeamAbbr } from '../utils/liveScoringFeed.js';
import { normalizePushPreferences } from '../utils/pushPreferences.js';

// One module-level store, so the Notifications screen, the game bells and the
// league sync all read the same state. See docs/Push Notifications.md.

export const PUSH_PHASE = Object.freeze({
  CHECKING: 'checking',
  HIDDEN: 'hidden', // the server does not offer push
  UNSUPPORTED: 'unsupported',
  NEEDS_INSTALL: 'needs-install', // iPhone/iPad Safari tab
  DENIED: 'denied',
  OFF: 'off',
  ON: 'on',
});

const PUSH_DB = 'gridshift-push';
const PUSH_STORE = 'kv';
const SAVE_DELAY_MS = 600;

let state = {
  phase: PUSH_PHASE.CHECKING,
  publicKey: null,
  prefs: normalizePushPreferences({}),
  busy: false,
  error: null,
};
let credential = null;
let context = { sleeperUserId: null, leagueIds: [], favoriteTeam: null };
let started = false;
let saveTimer = null;
const listeners = new Set();

function setState(patch) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  if (!started) start();
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return state;
}

// ---- IndexedDB (shared with public/push-sw.js) -----------------------------

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PUSH_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(PUSH_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idb(mode, action) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const store = db.transaction(PUSH_STORE, mode).objectStore(PUSH_STORE);
    const request = action(store);
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);
  });
}

const readValue = (key) => idb('readonly', (store) => store.get(key)).catch(() => null);
const writeValue = (key, value) => idb('readwrite', (store) => store.put(value, key)).catch(() => null);
const deleteValue = (key) => idb('readwrite', (store) => store.delete(key)).catch(() => null);

// ---- Environment ------------------------------------------------------------

export function isIosDevice(nav = globalThis.navigator) {
  if (!nav) return false;
  return /iPad|iPhone|iPod/.test(nav.userAgent ?? '')
    || (nav.platform === 'MacIntel' && Number(nav.maxTouchPoints) > 1);
}

export function isStandaloneDisplay(win = globalThis.window) {
  return Boolean(win?.matchMedia?.('(display-mode: standalone)')?.matches || win?.navigator?.standalone);
}

function hasPushSupport() {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

function timeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function urlBase64ToBytes(value) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const raw = atob((value + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

async function getRegistration() {
  // `ready` never settles where no worker registers (development builds).
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Notifications need the installed app worker. Reload GridShift and try again.')), 10_000)),
  ]);
}

// ---- Lifecycle --------------------------------------------------------------

async function start() {
  started = true;
  if (typeof window === 'undefined') return;
  navigator.serviceWorker?.addEventListener?.('message', (event) => {
    if (event.data?.type === 'gridshift:navigate' && typeof event.data.url === 'string') {
      const url = new URL(event.data.url, window.location.origin);
      if (url.origin === window.location.origin) window.location.assign(url.href);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') navigator.clearAppBadge?.().catch?.(() => {});
  });
  navigator.clearAppBadge?.().catch?.(() => {});
  await refresh();
}

async function refresh() {
  let status;
  try {
    status = await getPushStatus();
  } catch {
    status = { ready: false };
  }
  if (!status.ready || !status.publicKey) return setState({ phase: PUSH_PHASE.HIDDEN });
  setState({ publicKey: status.publicKey });
  if (!hasPushSupport()) {
    return setState({ phase: isIosDevice() && !isStandaloneDisplay() ? PUSH_PHASE.NEEDS_INSTALL : PUSH_PHASE.UNSUPPORTED });
  }
  if (Notification.permission === 'denied') return setState({ phase: PUSH_PHASE.DENIED });

  credential = await readValue('credential');
  if (!credential) return setState({ phase: PUSH_PHASE.OFF });
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription || Notification.permission !== 'granted') throw Object.assign(new Error('gone'), { status: 401 });
    const remote = await getMyPushSubscription(credential);
    setState({ phase: PUSH_PHASE.ON, prefs: normalizePushPreferences(remote.prefs) });
    syncContext();
  } catch (error) {
    if (error?.status === 401) {
      credential = null;
      await deleteValue('credential');
    }
    setState({ phase: error?.status === 401 ? PUSH_PHASE.OFF : PUSH_PHASE.ON, error: error?.status === 401 ? null : error.message });
  }
}

function defaultPrefsFromContext(extra = {}) {
  return normalizePushPreferences({
    teams: context.favoriteTeam ? [context.favoriteTeam] : [],
    leagues: Object.fromEntries(context.leagueIds.map((id) => [id, true])),
    ...extra,
  });
}

/** Must run from a tap: browsers allow the permission prompt only then. */
async function enable(initial = {}) {
  setState({ busy: true, error: null });
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setState({ phase: permission === 'denied' ? PUSH_PHASE.DENIED : PUSH_PHASE.OFF, busy: false });
      return false;
    }
    const registration = await getRegistration();
    const subscription = await registration.pushManager.getSubscription()
      ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToBytes(state.publicKey),
      });
    const prefs = defaultPrefsFromContext(initial);
    const created = await createPushSubscription({
      subscription: subscription.toJSON(),
      prefs,
      sleeperUserId: context.sleeperUserId,
      timeZone: timeZone(),
    });
    credential = created.credential;
    await writeValue('credential', credential);
    await writeValue('publicKey', state.publicKey);
    setState({ phase: PUSH_PHASE.ON, prefs: normalizePushPreferences(created.prefs), busy: false });
    return true;
  } catch (error) {
    setState({ busy: false, error: error?.message ?? 'Could not turn on notifications.' });
    return false;
  }
}

async function disable() {
  setState({ busy: true, error: null });
  try {
    if (credential) await deleteMyPushSubscription(credential).catch(() => null);
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    await subscription?.unsubscribe();
  } finally {
    credential = null;
    await deleteValue('credential');
    setState({ phase: PUSH_PHASE.OFF, busy: false });
  }
}

function scheduleSave(changes) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    if (!credential) return;
    try {
      const saved = await updateMyPushSubscription(credential, { ...changes, timeZone: timeZone() });
      setState({ prefs: normalizePushPreferences(saved.prefs), error: null });
    } catch (error) {
      setState({ error: error?.message ?? 'Could not save notification settings.' });
    }
  }, SAVE_DELAY_MS);
}

function updatePrefs(updater) {
  const next = normalizePushPreferences(typeof updater === 'function' ? updater(state.prefs) : { ...state.prefs, ...updater });
  setState({ prefs: next });
  scheduleSave({ prefs: next, sleeperUserId: context.sleeperUserId });
}

async function sendTest() {
  if (!credential) return false;
  setState({ busy: true, error: null });
  try {
    await sendTestPush(credential);
    setState({ busy: false });
    return true;
  } catch (error) {
    setState({ busy: false, error: error?.message ?? 'Could not send a test alert.' });
    return false;
  }
}

/** Follow one game. From the off state this turns notifications on (a tap). */
async function followGame(game) {
  const entry = { id: String(game.id), until: game.until ?? undefined, label: game.label ?? undefined };
  if (state.phase === PUSH_PHASE.OFF) return enable({ games: [entry] });
  if (state.phase !== PUSH_PHASE.ON) return false;
  updatePrefs((prefs) => ({ ...prefs, games: [...prefs.games.filter((item) => item.id !== entry.id), entry] }));
  return true;
}

function unfollowGame(gameId) {
  updatePrefs((prefs) => ({ ...prefs, games: prefs.games.filter((item) => item.id !== String(gameId)) }));
}

/**
 * Keep the subscription's Sleeper link current: new leagues start switched
 * on, leagues the user left drop, and disconnecting Sleeper keeps NFL alerts
 * while removing fantasy ones.
 */
function syncContext() {
  if (state.phase !== PUSH_PHASE.ON || !credential) return;
  const current = state.prefs.leagues ?? {};
  const nextLeagues = Object.fromEntries(context.leagueIds.map((id) => [id, current[id] ?? true]));
  const leaguesChanged = JSON.stringify(Object.keys(current).sort()) !== JSON.stringify(Object.keys(nextLeagues).sort());
  if (!leaguesChanged && context.sleeperUserId === state.syncedUserId) return;
  setState({ syncedUserId: context.sleeperUserId });
  updatePrefs((prefs) => ({ ...prefs, leagues: nextLeagues }));
}

export function setPushContext(next) {
  const leagueIds = [...new Set((next.leagueIds ?? []).map(String))].sort();
  const favoriteTeam = next.favoriteTeam ? getTeamAbbr(next.favoriteTeam) : null;
  const changed = (next.sleeperUserId ?? null) !== context.sleeperUserId
    || favoriteTeam !== context.favoriteTeam
    || leagueIds.join(',') !== context.leagueIds.join(',');
  context = { sleeperUserId: next.sleeperUserId ?? null, leagueIds, favoriteTeam: next.favoriteTeam ? getTeamAbbr(next.favoriteTeam) : null };
  if (changed) syncContext();
}

export const pushActions = Object.freeze({ enable, disable, updatePrefs, sendTest, followGame, unfollowGame, refresh });

export default function usePushNotifications() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return { ...snapshot, ...pushActions };
}
