import { useEffect, useState } from 'react';
import { getOffensiveLine } from '../api/teamSeasonApi.js';

const LOADING = { status: 'loading', data: null, error: null };

/** One team's offensive line grades and usual starters for a season. */
export function useOffensiveLine({ season, team }) {
  const key = `${season}:${team}`;
  const [result, setResult] = useState({ key: null, ...LOADING });
  useEffect(() => {
    const controller = new AbortController();
    getOffensiveLine({ season, team, signal: controller.signal })
      .then((data) => setResult({ key, status: 'ready', data, error: null }))
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ key, status: 'error', data: null, error: error?.message ?? 'Unavailable' });
      });
    return () => controller.abort();
  }, [key, season, team]);
  return result.key === key ? result : LOADING;
}
