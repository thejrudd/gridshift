// pushSleeper.js — the Sleeper reads behind fantasy push alerts: NFL state,
// league settings, rosters, matchups (starters and official live points), and
// the player directory. Cached and coalesced; no key needed.

const BASE = 'https://api.sleeper.app/v1';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MAX_CACHE_ENTRIES = 512;
const FANTASY_POSITIONS = new Set(['QB', 'RB', 'WR', 'TE', 'K', 'DEF', 'DL', 'LB', 'DB', 'DE', 'DT', 'CB', 'S', 'IDP']);

/** Keep only what alerts read from Sleeper's large player directory. */
export function trimSleeperPlayers(players) {
  const trimmed = {};
  Object.entries(players ?? {}).forEach(([id, player]) => {
    if (!player || typeof player !== 'object') return;
    const position = String(player.position ?? '').toUpperCase();
    if (!FANTASY_POSITIONS.has(position)) return;
    trimmed[id] = {
      full_name: player.full_name || [player.first_name, player.last_name].filter(Boolean).join(' ') || null,
      first_name: player.first_name ?? null,
      last_name: player.last_name ?? null,
      team: player.team ?? (position === 'DEF' ? id : null),
      position,
      injury_status: player.injury_status ?? null,
    };
  });
  return trimmed;
}

export function createPushSleeperSource({ fetchImpl = fetch, now = () => Date.now() } = {}) {
  const cache = new Map();
  const inFlight = new Map();

  async function read(path, ttlMs, transform = (value) => value) {
    const entry = cache.get(path);
    // `ttlMs` is the caller's maximum age, so one entry can serve a relaxed
    // reader and a caller that needs fresh points.
    if (entry && now() - entry.fetchedAt < ttlMs) return entry.value;
    if (inFlight.has(path)) return inFlight.get(path);
    const request = (async () => {
      try {
        const response = await fetchImpl(BASE + path, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(20_000),
        });
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`Sleeper request failed (${response.status})`);
        const value = transform(await response.json());
        cache.delete(path);
        cache.set(path, { value, fetchedAt: now() });
        if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
        return value;
      } catch (error) {
        // A failed refresh keeps serving the last good value.
        if (entry) return entry.value;
        throw error;
      }
    })().finally(() => inFlight.delete(path));
    inFlight.set(path, request);
    return request;
  }

  return {
    getState: () => read('/state/nfl', 5 * MINUTE),
    getLeague: (leagueId) => read(`/league/${leagueId}`, HOUR),
    getUsers: (leagueId) => read(`/league/${leagueId}/users`, HOUR),
    getRosters: (leagueId, ttlMs = 10 * MINUTE) => read(`/league/${leagueId}/rosters`, ttlMs),
    getMatchups: (leagueId, week, ttlMs = 10 * MINUTE) => read(`/league/${leagueId}/matchups/${week}`, ttlMs),
    // Sleeper asks callers to read the player directory at most once a day.
    getPlayers: () => read('/players/nfl', DAY, trimSleeperPlayers),
  };
}
