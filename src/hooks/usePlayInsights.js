import { useEffect, useState } from 'react';
import { getPlayInsights } from '../api/playInsightsApi.js';
import { isNflSeasonCompleted } from '../utils/nflSeason.js';
import { createRequestCache } from '../utils/requestCache.js';

const REVALIDATE_AFTER_MS = 5 * 60_000;
const cache = createRequestCache({ maxEntries: 4 });

/**
 * The season's play insights, or null until they load and whenever they are
 * unavailable: every surface that uses them simply leaves its part out.
 */
export function usePlayInsights({ season, enabled = true }) {
  const key = enabled && Number(season) >= 2022 ? String(season) : null;
  const [result, setResult] = useState({ key: null, data: null });

  useEffect(() => {
    if (!key) return undefined;
    const cached = cache.peek(key);
    const settled = cached?.value && isNflSeasonCompleted(Number(key));
    if (cached && (settled || Date.now() - cached.at < REVALIDATE_AFTER_MS)) return undefined;
    let cancelled = false;
    cache.load(key, () => getPlayInsights({ season: key }), { force: Boolean(cached) })
      .then((data) => { if (!cancelled) setResult({ key, data }); })
      .catch(() => { /* optional data: the page keeps what it has */ });
    return () => { cancelled = true; };
  }, [key]);

  if (!key) return null;
  return result.key === key ? result.data : cache.peek(key)?.value ?? null;
}
