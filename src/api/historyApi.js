const HISTORY_API_BASE = '/api/statistics/history';

let seasonsPromise = null;

async function fetchHistoryJson(path, { signal } = {}) {
  const response = await fetch(`${HISTORY_API_BASE}${path}`, {
    headers: { Accept: 'application/json' },
    signal,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok === false) {
    const error = new Error(payload?.error || `History request failed (${response.status})`);
    error.statusCode = response.status;
    throw error;
  }
  return payload;
}

// The seasons list is shared by every caller, so the request is not tied to one
// caller's abort signal. Callers ignore the result after their own abort.
export async function getHistoricalSeasons() {
  if (!seasonsPromise) {
    seasonsPromise = fetchHistoryJson('/seasons').catch((error) => {
      seasonsPromise = null;
      throw error;
    });
  }
  return seasonsPromise;
}

export function clearHistoricalSeasonsCache() {
  seasonsPromise = null;
}

export async function getHistoricalStandings(season, { signal } = {}) {
  return fetchHistoryJson(`/standings?season=${encodeURIComponent(String(season))}`, { signal });
}

export async function searchHistoricalStats({
  q = '',
  season = null,
  teams = [],
  positions = [],
  divisions = [],
  conferences = [],
  stats = [],
  intents = [],
  direction = null,
  limit = 8,
} = {}, { signal } = {}) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (season != null) params.set('season', String(season));
  if (teams.length) params.set('teams', teams.join(','));
  if (positions.length) params.set('positions', positions.join(','));
  if (divisions.length) params.set('divisions', divisions.join(','));
  if (conferences.length) params.set('conferences', conferences.join(','));
  if (stats.length) params.set('stats', stats.join(','));
  if (intents.length) params.set('intents', intents.join(','));
  if (direction) params.set('direction', direction);
  if (limit) params.set('limit', String(limit));
  return fetchHistoryJson(`/search?${params.toString()}`, { signal });
}

export async function getHistoricalPlayer(bdlPlayerId, { signal } = {}) {
  return fetchHistoryJson(`/player/${encodeURIComponent(String(bdlPlayerId))}`, { signal });
}

export async function getHistoricalPlayerGameLog(bdlPlayerId, season, { signal } = {}) {
  return fetchHistoryJson(
    `/player/${encodeURIComponent(String(bdlPlayerId))}/gamelog?season=${encodeURIComponent(String(season))}`,
    { signal },
  );
}
