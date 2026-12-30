/*
 * Sleeper Playoff Leagues: input rules, mode detection, and roster slots.
 * Every Sleeper field that identifies a Playoff League is read here, so a
 * provider change has one place to land. See docs/Playoff Leagues.md.
 */

export const PLAYOFF_LEAGUE_MODES = Object.freeze({
  points: 'points',
  chopped: 'chopped',
  unknown: 'unknown',
});

export const PLAYOFF_LEAGUE_VIEWS = Object.freeze(['team', 'scores', 'rankings', 'draft']);

const MODE_LABELS = { points: 'Playoff Points', chopped: 'Playoff Chopped', unknown: 'Playoff League' };
const SLOT_LABELS = { SUPER_FLEX: 'SF', REC_FLEX: 'FLEX', WRRB_FLEX: 'FLEX', DEF: 'D/ST' };
const NON_STARTER_SLOTS = new Set(['BN', 'IR', 'TAXI']);
const LEAGUE_ID_LENGTH = 19;
const SLEEPER_HOSTS = new Set(['sleeper.com', 'www.sleeper.com', 'sleeper.app', 'www.sleeper.app']);

export const PLAYOFF_LEAGUE_ERRORS = Object.freeze({
  invalid: 'Enter a Sleeper league ID or league link.',
  incomplete: 'This ID looks incomplete. Copy it again from Sleeper.',
  notFound: 'Sleeper did not find this league. Check the ID.',
  regular: 'This is not a Playoff League. Choose it from your league list.',
  network: 'Sleeper did not respond. Try again.',
});

export function isPlayoffLeagueId(value) {
  return new RegExp(`^\\d{${LEAGUE_ID_LENGTH}}$`).test(String(value ?? ''));
}

function readLeagueIdFromUrl(text) {
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!SLEEPER_HOSTS.has(url.hostname.toLowerCase())) return null;
  return url.pathname.match(/^\/leagues\/(\d+)(?:\/|$)/)?.[1] ?? null;
}

/**
 * Read a league ID from an ID or a Sleeper league link. A wrong-length ID is
 * reported, never repaired: a guess could open another person's league.
 */
export function parsePlayoffLeagueInput(value) {
  const text = String(value ?? '').trim();
  const digits = /^\d+$/.test(text) ? text : readLeagueIdFromUrl(text);
  if (!digits) return { leagueId: null, error: 'invalid' };
  if (!isPlayoffLeagueId(digits)) return { leagueId: null, error: 'incomplete' };
  return { leagueId: digits, error: null };
}

// `settings.type` is 0 for both modes, so it cannot identify either one.
export function isPlayoffLeague(league) {
  return league?.season_type === 'post';
}

export function getPlayoffLeagueMode(league) {
  const format = Number(league?.settings?.playoff_format);
  if (format === 1) return PLAYOFF_LEAGUE_MODES.points;
  if (format === 2) return PLAYOFF_LEAGUE_MODES.chopped;
  return PLAYOFF_LEAGUE_MODES.unknown;
}

export function getPlayoffLeagueModeLabel(mode) {
  return MODE_LABELS[mode] ?? MODE_LABELS.unknown;
}

export function getSlotLabel(slot) {
  return SLOT_LABELS[slot] ?? String(slot ?? '');
}

export function getStarterSlots(league) {
  return (league?.roster_positions ?? []).filter((slot) => !NON_STARTER_SLOTS.has(slot));
}

/** Validate a league response. Throws an Error whose `code` keys PLAYOFF_LEAGUE_ERRORS. */
export function assertPlayoffLeague(league) {
  if (!league?.league_id) throw playoffLeagueError('notFound');
  if (!isPlayoffLeague(league)) throw playoffLeagueError('regular');
  return league;
}

export function playoffLeagueError(code) {
  return Object.assign(new Error(PLAYOFF_LEAGUE_ERRORS[code] ?? PLAYOFF_LEAGUE_ERRORS.network), { code });
}

export function toPlayoffLeagueError(error) {
  if (PLAYOFF_LEAGUE_ERRORS[error?.code]) return error;
  return playoffLeagueError(/Sleeper API error: 404\b/.test(error?.message ?? '') ? 'notFound' : 'network');
}
