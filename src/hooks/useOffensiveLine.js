import { useEffect, useState } from 'react';
import { getOffensiveLine, getOffensiveLineWeeks } from '../api/teamSeasonApi.js';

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
