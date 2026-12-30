import { useEffect, useMemo, useState } from 'react';
import { getOffensiveLine, getOffensiveLineWeeks } from '../api/teamSeasonApi.js';
import { CURRENT_SEASON, fetchCurrentRoster } from '../utils/playerApi.js';
import { lineStarterStatus } from '../utils/teamSeason/offensiveLineModel.js';

const LOADING = { status: 'loading', data: null, error: null };

// `key` null means nothing to load.
function useLineData(key, load) {
  const [result, setResult] = useState({ key: null, ...LOADING });
  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    const [season, team] = key.split(':');
    load({ season, team, signal: controller.signal })
      .then((data) => setResult({ key, status: 'ready', data, error: null }))
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ key, status: 'error', data: null, error: error?.message ?? 'Unavailable' });
      });
    return () => controller.abort();
  }, [key, load]);
  return key && result.key === key ? result : LOADING;
}

/** One team's offensive line grades and usual starters for a season. */
export function useOffensiveLine({ season, team, enabled = true }) {
  return useLineData(enabled ? `${season}:${team}` : null, getOffensiveLine);
}

/** Every team's blocking numbers by week for a season. */
export function useOffensiveLineWeeks({ season, enabled = true }) {
  return useLineData(enabled ? `${season}` : null, getOffensiveLineWeeks);
}

const NO_ROSTER = [];

/** The usual starters in a `useOffensiveLine` answer, with today's roster status for the current season. */
export function useLineStarters({ season, team, data }) {
  const current = Number(season) === CURRENT_SEASON;
  const enabled = current && Boolean(data);
  const [result, setResult] = useState({ team: null, roster: NO_ROSTER });
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    fetchCurrentRoster(team)
      .then((roster) => { if (!cancelled) setResult({ team, roster }); })
      .catch(() => { /* without a roster the grades still show */ });
    return () => { cancelled = true; };
  }, [team, enabled]);
  const roster = enabled && result.team === team ? result.roster : NO_ROSTER;
  return useMemo(() => lineStarterStatus(data?.starters, roster, { current, games: data?.games }), [data, roster, current]);
}
