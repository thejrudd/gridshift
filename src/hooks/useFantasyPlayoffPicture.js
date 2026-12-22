import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AVAILABLE_SLEEPER_SEASONS, useFantasyLeague } from '../context/SleeperContext.jsx';
import {
  getLiveLeague,
  getLiveLosersBracket,
  getLiveMatchups,
  getLiveWinnersBracket,
  getMatchups,
} from '../api/sleeperApi.js';
import { buildFantasyPlayoffPicture, getFantasyPlayoffFormat, hasUnrecordedPlayoffResults } from '../utils/fantasyPlayoffPicture.js';

// The race only changes when Sleeper finalizes a week, so a snapshot is kept
// per league, season, finalized week, and live week. A visible page re-checks
// the league every five minutes to notice a newly finalized week. In the
// playoffs it also reloads the scored week and the brackets until Sleeper
// records every result, so a stat correction can still change a winner.
const REFRESH_MS = 5 * 60 * 1000;
const RECHECK_MIN_AGE_MS = 60 * 1000;
const SNAPSHOT_CACHE = new Map();
const IN_FLIGHT = new Map();
const PICTURE_CACHE = new WeakMap();

function toWeek(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

async function loadSnapshot({ leagueId, season, league, rosters, users, currentWeek }) {
  const freshLeague = await getLiveLeague(leagueId).catch(() => null);
  const mergedLeague = freshLeague?.league_id
    ? { ...league, ...freshLeague, settings: { ...(league?.settings ?? {}), ...(freshLeague.settings ?? {}) } }
    : league;
  const format = getFantasyPlayoffFormat(mergedLeague);
  if (!format) return { key: null, snapshot: null };
  const lastScored = toWeek(mergedLeague?.settings?.last_scored_leg);
  const liveWeek = toWeek(currentWeek);
  const cacheKey = [leagueId, season, lastScored, liveWeek].join('|');
  const cached = SNAPSHOT_CACHE.get(cacheKey) ?? null;
  if (cached && (Date.now() - cached.loadedAt < RECHECK_MIN_AGE_MS || !hasUnrecordedPlayoffResults(cached.snapshot))) {
    return { key: cacheKey, snapshot: cached.snapshot };
  }
  if (IN_FLIGHT.has(cacheKey)) return IN_FLIGHT.get(cacheKey);

  const lastPlayoffWeekToLoad = Math.min(format.lastPlayoffWeek, Math.max(lastScored, liveWeek));
  const weeks = [];
  for (let week = 1; week <= format.regularSeasonWeeks; week += 1) weeks.push(week);
  for (let week = format.playoffStart; week <= lastPlayoffWeekToLoad; week += 1) weeks.push(week);
  const wantsBracket = Math.max(lastScored, liveWeek) >= format.regularSeasonWeeks;

  const request = Promise.all([
    Promise.all(weeks.map((week) => {
      // The live week and the latest finalized week can still change.
      const live = week === liveWeek || week === lastScored;
      if (!live && cached) return Promise.resolve([week, cached.snapshot.matchupsByWeek[week]]);
      return Promise.resolve(live ? getLiveMatchups(leagueId, week) : getMatchups(leagueId, week))
        .then((rows) => [week, Array.isArray(rows) ? rows : null])
        .catch(() => [week, null]);
    })),
    wantsBracket ? getLiveWinnersBracket(leagueId).catch(() => cached?.snapshot.winnersBracket ?? []) : Promise.resolve([]),
    wantsBracket ? getLiveLosersBracket(leagueId).catch(() => cached?.snapshot.losersBracket ?? []) : Promise.resolve([]),
  ]).then(([weekEntries, winnersBracket, losersBracket]) => {
    // Finished weeks that failed would read as unplayed; do not cache that.
    const failed = weekEntries.some(([week, rows]) => rows == null && week <= lastScored);
    const snapshot = {
      leagueId,
      league: mergedLeague,
      season: String(season),
      completed: false,
      rosters: Array.isArray(rosters) ? rosters : [],
      users: Array.isArray(users) ? users : [],
      matchupsByWeek: Object.fromEntries(weekEntries.map(([week, rows]) => [week, rows ?? []])),
      winnersBracket: Array.isArray(winnersBracket) ? winnersBracket : [],
      losersBracket: Array.isArray(losersBracket) ? losersBracket : [],
      incomplete: failed,
    };
    // A failed re-check keeps the last good copy.
    if (failed && cached) return { key: cacheKey, snapshot: cached.snapshot };
    if (!failed) SNAPSHOT_CACHE.set(cacheKey, { snapshot, loadedAt: Date.now() });
    return { key: cacheKey, snapshot };
  }).finally(() => IN_FLIGHT.delete(cacheKey));
  IN_FLIGHT.set(cacheKey, request);
  return request;
}

/**
 * Builds (once per snapshot, week, and set of final NFL weeks) the league
 * playoff picture.
 */
export function getFantasyPlayoffPictureFor(snapshot, currentWeek, finalWeeks = null) {
  if (!snapshot) return null;
  const byWeek = PICTURE_CACHE.get(snapshot) ?? new Map();
  const finalKey = finalWeeks ? [...finalWeeks].sort((a, b) => a - b).join(',') : '';
  const weekKey = `${currentWeek ?? ''}|${finalKey}`;
  if (!byWeek.has(weekKey)) {
    byWeek.set(weekKey, buildFantasyPlayoffPicture(snapshot, { currentWeek, finalWeeks }));
    PICTURE_CACHE.set(snapshot, byWeek);
  }
  return byWeek.get(weekKey);
}

/**
 * Current-season playoff picture data for the connected Sleeper league.
 * Other seasons return `enabled: false`.
 */
export default function useFantasyPlayoffPicture() {
  const { selectedLeagueId, league, rosters, leagueUsers, season, currentFantasyWeek } = useFantasyLeague();
  const enabled = Boolean(selectedLeagueId && league)
    && String(season) === String(AVAILABLE_SLEEPER_SEASONS[0]);
  const [state, setState] = useState({ key: null, snapshot: null, error: false, scope: null });
  const [tick, setTick] = useState(0);
  const scope = enabled ? `${selectedLeagueId}|${season}` : null;
  // League objects change identity on every context update; only the scope,
  // the live week, and the refresh tick should start a load.
  const inputsRef = useRef(null);
  useEffect(() => {
    inputsRef.current = { league, rosters, users: leagueUsers };
  }, [league, leagueUsers, rosters]);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    loadSnapshot({ leagueId: selectedLeagueId, season, ...inputsRef.current, currentWeek: currentFantasyWeek })
      .then((result) => {
        if (!cancelled) setState({ key: result.key, snapshot: result.snapshot, error: false, scope });
      })
      .catch(() => {
        if (!cancelled) setState((previous) => ({ ...previous, error: true, scope }));
      });
    return () => { cancelled = true; };
  }, [currentFantasyWeek, enabled, scope, season, selectedLeagueId, tick]);

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return undefined;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setTick((value) => value + 1);
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [enabled]);

  const retry = useCallback(() => setTick((value) => value + 1), []);
  const current = state.scope === scope ? state : { snapshot: null, error: false };
  const snapshot = enabled ? current.snapshot : null;
  const picture = useMemo(
    () => getFantasyPlayoffPictureFor(snapshot, currentFantasyWeek),
    [currentFantasyWeek, snapshot],
  );

  return {
    enabled,
    loading: enabled && !snapshot && !current.error,
    error: enabled && current.error && !snapshot,
    snapshot,
    picture,
    visible: Boolean(enabled && picture?.visible),
    currentWeek: currentFantasyWeek,
    leagueId: selectedLeagueId,
    retry,
  };
}
