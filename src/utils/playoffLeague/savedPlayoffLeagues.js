/*
 * Saved Playoff Leagues. Kept outside `sleeper_state_v1`: a disconnect clears
 * that key, and league discovery drops leagues missing from the user's list,
 * which Playoff Leagues always are.
 */
import { getPlayoffLeagueMode, isPlayoffLeagueId } from './playoffLeagueFormat.js';

export const PLAYOFF_LEAGUES_KEY = 'gridshift:playoffLeagues:v1';
const listeners = new Set();
let cachedRaw;
let cachedState;

function sanitize(value) {
  const seen = new Set();
  const leagues = (Array.isArray(value?.leagues) ? value.leagues : []).filter((league) => {
    if (!isPlayoffLeagueId(league?.leagueId) || seen.has(league.leagueId)) return false;
    seen.add(league.leagueId);
    return true;
  });
  const openId = seen.has(value?.openId) ? value.openId : null;
  return { leagues, openId };
}

function readRaw() {
  try {
    return globalThis.localStorage?.getItem(PLAYOFF_LEAGUES_KEY) ?? null;
  } catch {
    return null;
  }
}

/** Stable snapshot for useSyncExternalStore: same object until storage changes. */
export function getSavedPlayoffLeagues() {
  const raw = readRaw();
  if (cachedState && raw === cachedRaw) return cachedState;
  let parsed = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch { /* damaged value: start with an empty list */ }
  cachedRaw = raw;
  cachedState = sanitize(parsed);
  return cachedState;
}

function write(state) {
  try {
    globalThis.localStorage?.setItem(PLAYOFF_LEAGUES_KEY, JSON.stringify(sanitize(state)));
  } catch { /* quota or blocked storage */ }
  listeners.forEach((listener) => listener());
}

export function subscribeSavedPlayoffLeagues(listener) {
  listeners.add(listener);
  const onStorage = (event) => {
    if (event.key === PLAYOFF_LEAGUES_KEY || event.key == null) listener();
  };
  globalThis.addEventListener?.('storage', onStorage);
  return () => {
    listeners.delete(listener);
    globalThis.removeEventListener?.('storage', onStorage);
  };
}

export function savePlayoffLeague(league) {
  const leagueId = String(league?.league_id ?? '');
  if (!isPlayoffLeagueId(leagueId)) return;
  const entry = {
    leagueId,
    name: league.name ?? 'Playoff League',
    avatar: league.avatar ?? null,
    season: league.season == null ? null : String(league.season),
    teams: Number(league.total_rosters) || null,
    mode: getPlayoffLeagueMode(league),
  };
  const state = getSavedPlayoffLeagues();
  const index = state.leagues.findIndex((item) => item.leagueId === leagueId);
  if (index >= 0 && JSON.stringify(state.leagues[index]) === JSON.stringify(entry)) return;
  const leagues = index >= 0
    ? state.leagues.map((item, position) => (position === index ? entry : item))
    : [...state.leagues, entry];
  write({ ...state, leagues });
}

export function removePlayoffLeague(leagueId) {
  const state = getSavedPlayoffLeagues();
  write({ ...state, leagues: state.leagues.filter((item) => item.leagueId !== leagueId) });
}

/** The league the user is viewing, so Statistics can return to it. */
export function setOpenPlayoffLeague(leagueId) {
  const state = getSavedPlayoffLeagues();
  if (state.openId === (leagueId ?? null)) return;
  write({ ...state, openId: leagueId ?? null });
}
