// pushPreferences.js — the one notification catalog and preference shape,
// shared by the server (validation, dispatch filters) and the Notifications
// settings screen. See docs/Push Notifications.md.

export const PUSH_GROUPS = Object.freeze({
  NFL: 'nfl',
  FANTASY: 'fantasy',
});

// `capExempt` types still send after the daily cap is reached.
// `holdInQuietHours` types wait for quiet hours to end instead of dropping.
export const PUSH_TYPES = Object.freeze([
  { id: 'nfl.score', group: 'nfl', label: 'Scores', defaultOn: true },
  { id: 'nfl.turnover', group: 'nfl', label: 'Turnovers', defaultOn: true },
  { id: 'nfl.bigPlay', group: 'nfl', label: 'Big plays', defaultOn: true },
  { id: 'nfl.quarter', group: 'nfl', label: 'Quarter results', defaultOn: true, capExempt: true },
  { id: 'nfl.final', group: 'nfl', label: 'Final scores', defaultOn: true, capExempt: true, holdInQuietHours: true },
  { id: 'nfl.kickoff', group: 'nfl', label: 'Kickoffs', defaultOn: false },
  { id: 'fantasy.starterScore', group: 'fantasy', label: 'Your starters score', defaultOn: true },
  { id: 'fantasy.starterTurnover', group: 'fantasy', label: 'Your starters turn it over', defaultOn: true },
  { id: 'fantasy.starterBigPlay', group: 'fantasy', label: 'Your starters make a big play', defaultOn: true },
  { id: 'fantasy.windowUpdate', group: 'fantasy', label: 'Matchup updates', defaultOn: true, capExempt: true },
  { id: 'fantasy.starterOut', group: 'fantasy', label: 'Starter ruled out', defaultOn: true, capExempt: true },
  { id: 'fantasy.matchupFinal', group: 'fantasy', label: 'Matchup results', defaultOn: true, capExempt: true, holdInQuietHours: true },
  { id: 'fantasy.opponent', group: 'fantasy', label: 'Opponent plays', defaultOn: false },
].map((type) => Object.freeze(type)));

export const PUSH_TYPE_BY_ID = new Map(PUSH_TYPES.map((type) => [type.id, type]));

export const PUSH_LIMITS = Object.freeze({
  maxTeams: 32,
  maxGames: 40,
  maxLeagues: 30,
  dailyCapDefault: 80,
});

const TEAM_PATTERN = /^[A-Z]{2,3}$/;
const GAME_ID_PATTERN = /^\d{1,12}$/;
const LEAGUE_ID_PATTERN = /^\d{1,24}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
// A followed single game expires after it ends. This bound stops a stale
// follow from living forever when the server misses the final.
const MAX_GAME_FOLLOW_MS = 14 * 24 * 60 * 60 * 1_000;

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

export function getDefaultPushTypes() {
  return Object.fromEntries(PUSH_TYPES.map((type) => [type.id, type.defaultOn]));
}

export function createDefaultPushPreferences({ teams = [] } = {}) {
  return normalizePushPreferences({ teams });
}

function normalizeTeams(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value
    .map((team) => String(team ?? '').trim().toUpperCase())
    .filter((team) => TEAM_PATTERN.test(team)))]
    .slice(0, PUSH_LIMITS.maxTeams);
}

function normalizeGames(value, nowMs) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value
    .map((game) => {
      const id = String(isPlainObject(game) ? game.id : game ?? '').trim();
      if (!GAME_ID_PATTERN.test(id) || seen.has(id)) return null;
      seen.add(id);
      const rawUntil = Number(isPlainObject(game) ? game.until : null);
      const until = Number.isFinite(rawUntil) && rawUntil > 0
        ? Math.min(rawUntil, nowMs + MAX_GAME_FOLLOW_MS)
        : nowMs + MAX_GAME_FOLLOW_MS;
      const label = isPlainObject(game) && typeof game.label === 'string'
        ? game.label.trim().slice(0, 40)
        : null;
      return { id, until, ...(label ? { label } : {}) };
    })
    .filter((game) => game && game.until > nowMs)
    .slice(0, PUSH_LIMITS.maxGames);
}

function normalizeLeagues(value) {
  if (!isPlainObject(value)) return {};
  return Object.fromEntries(Object.entries(value)
    .filter(([leagueId]) => LEAGUE_ID_PATTERN.test(leagueId))
    .slice(0, PUSH_LIMITS.maxLeagues)
    .map(([leagueId, enabled]) => [leagueId, enabled !== false]));
}

function normalizeQuietHours(value) {
  if (!isPlainObject(value)) return null;
  const start = String(value.start ?? '');
  const end = String(value.end ?? '');
  if (!TIME_PATTERN.test(start) || !TIME_PATTERN.test(end) || start === end) return null;
  return { start, end };
}

/**
 * The one preference shape. Unknown keys drop; missing type switches take
 * their catalog default, so a new notification type reaches existing
 * subscribers in its default state.
 */
export function normalizePushPreferences(raw = {}, { now = Date.now() } = {}) {
  const source = isPlainObject(raw) ? raw : {};
  const rawTypes = isPlainObject(source.types) ? source.types : {};
  const types = Object.fromEntries(PUSH_TYPES.map((type) => [
    type.id,
    typeof rawTypes[type.id] === 'boolean' ? rawTypes[type.id] : type.defaultOn,
  ]));
  return {
    enabled: source.enabled !== false,
    types,
    teams: normalizeTeams(source.teams),
    games: normalizeGames(source.games, Number(now)),
    leagues: normalizeLeagues(source.leagues),
    quietHours: normalizeQuietHours(source.quietHours),
  };
}

export function isPushTypeEnabled(prefs, typeId) {
  return Boolean(prefs?.enabled !== false && prefs?.types?.[typeId]);
}

export function isGameFollowed(prefs, { gameId, homeTeam, awayTeam } = {}, nowMs = Date.now()) {
  const teams = prefs?.teams ?? [];
  if (homeTeam && teams.includes(homeTeam)) return true;
  if (awayTeam && teams.includes(awayTeam)) return true;
  const id = gameId == null ? null : String(gameId);
  return Boolean(id && (prefs?.games ?? []).some((game) => game.id === id && game.until > nowMs));
}

/** Minutes after midnight for an "HH:MM" string. */
function toMinutes(value) {
  const match = TIME_PATTERN.exec(String(value ?? ''));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** Local minutes after midnight in an IANA time zone; UTC when the zone is unknown. */
export function getLocalMinutes(nowMs, timeZone = 'UTC') {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(nowMs));
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value);
    if (Number.isFinite(hour) && Number.isFinite(minute)) return (hour % 24) * 60 + minute;
  } catch {
    // Unknown zone: fall through to UTC.
  }
  const date = new Date(nowMs);
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}

/** Local calendar day ("YYYY-MM-DD") in an IANA time zone, for the daily cap. */
export function getLocalDay(nowMs, timeZone = 'UTC') {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(nowMs));
  } catch {
    return new Date(nowMs).toISOString().slice(0, 10);
  }
}

export function isInQuietHours(quietHours, nowMs, timeZone) {
  const start = toMinutes(quietHours?.start);
  const end = toMinutes(quietHours?.end);
  if (start == null || end == null || start === end) return false;
  const local = getLocalMinutes(nowMs, timeZone);
  // A range that crosses midnight (22:00–08:00) wraps.
  return start < end ? local >= start && local < end : local >= start || local < end;
}

export function isValidTimeZone(value) {
  if (typeof value !== 'string' || !value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
