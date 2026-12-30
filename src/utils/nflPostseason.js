// The four NFL playoff rounds and how the score feeds number them.
//
// Rounds count 1–4 here. Feeds agree on 1–3, but the Super Bowl is week 4 in a
// season with no Pro Bowl week before it (2002–2008, 2026) and week 5 in the
// others, where week 4 holds the all-star game. Never hard-code one of the two.

export const POSTSEASON_PHASE = 'postseason';

export const POSTSEASON_ROUNDS = Object.freeze([
  { id: 'wc', round: 1, label: 'Wild Card', shortLabel: 'WC' },
  { id: 'div', round: 2, label: 'Divisional', shortLabel: 'DIV' },
  { id: 'conf', round: 3, label: 'Conference', shortLabel: 'CONF' },
  { id: 'sb', round: 4, label: 'Super Bowl', shortLabel: 'SB' },
]);

export const SUPER_BOWL_ROUND = 4;
const SUPER_BOWL_FEED_WEEKS = [4, 5];
const NOT_PLAYOFF_TEAMS = new Set(['', 'TBD', 'AFC', 'NFC']);
const ALL_STAR_TEAMS = new Set(['AFC', 'NFC']);

// Scores holds one season in one list, so the rounds follow Week 18 as 19–22
// and a playoff week number can never match a regular-season week.
const SEASON_WEEK_OFFSET = 18;

export function getPostseasonRound(feedWeek) {
  const week = Number(feedWeek);
  if (SUPER_BOWL_FEED_WEEKS.includes(week)) return SUPER_BOWL_ROUND;
  return Number.isInteger(week) && week >= 1 && week < SUPER_BOWL_ROUND ? week : null;
}

export function getPostseasonFeedWeeks(round) {
  return Number(round) === SUPER_BOWL_ROUND ? SUPER_BOWL_FEED_WEEKS : [Number(round)];
}

export function getPostseasonWeekId(feedWeek) {
  const round = getPostseasonRound(feedWeek);
  return POSTSEASON_ROUNDS.find((entry) => entry.round === round)?.id ?? null;
}

export function toSeasonWeek(round) {
  return SEASON_WEEK_OFFSET + round;
}

/** The round of a season week number, or null for a regular-season week. */
export function getSeasonWeekRound(seasonWeek) {
  return POSTSEASON_ROUNDS.find((entry) => toSeasonWeek(entry.round) === Number(seasonWeek)) ?? null;
}

/** The `phase` and `week` the Scores API takes for one week of the season. */
export function getScoresWeekQuery(seasonWeek, seasonPhase) {
  const round = getSeasonWeekRound(seasonWeek);
  return round
    ? { phase: POSTSEASON_PHASE, week: round.round }
    : { phase: seasonPhase, week: seasonWeek };
}

/** False for the Pro Bowl and for a game whose teams are not decided yet. */
export function isPlayoffMatchup(awayId, homeId) {
  return [awayId, homeId].every((id) => !NOT_PLAYOFF_TEAMS.has(String(id ?? '').trim().toUpperCase()));
}

/** The first playoff games are in January, so no feed has them before that. */
export function hasPostseasonStarted(season, nowMs = Date.now()) {
  return nowMs >= Date.UTC(Number(season) + 1, 0, 1);
}

function hasPostseasonEvent(scoreboard) {
  return (scoreboard?.events ?? []).some((event) => !(event?.competitions?.[0]?.competitors ?? [])
    .some((entry) => ALL_STAR_TEAMS.has(String(entry?.team?.abbreviation ?? '').toUpperCase())));
}

/** Read one round's ESPN scoreboard. `fetchWeek` takes ESPN's week number. */
export async function fetchPostseasonRoundScoreboard(round, fetchWeek) {
  let scoreboard = null;
  for (const week of getPostseasonFeedWeeks(round)) {
    scoreboard = await fetchWeek(week);
    if (hasPostseasonEvent(scoreboard)) return scoreboard;
  }
  return scoreboard;
}
