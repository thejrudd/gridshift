import { NFL_SEASON_PHASES } from './espnNflScoreboard.js';
import { isOutsideNflRegularSeason } from './fantasySeasonWeeks.js';
import { POSTSEASON_PHASE } from './nflPostseason.js';

const NFL_SCHEDULE_TIME_ZONE = 'America/New_York';
const NFL_CALENDAR_DAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: NFL_SCHEDULE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Find the normalized Scores week ID for a fantasy week number.
 *
 * ESPN-backed weeks use `reg-N` IDs while the development fixture uses the
 * plain `N` form. Keeping that translation here lets a connected Scores view
 * consume the shared fantasy current-week value without coupling the context
 * to a provider-specific scoreboard shape.
 *
 * Null once Sleeper's NFL state leaves the regular season: the fantasy week
 * then stays on the league's last week, which can be before the last NFL week,
 * and Scores hides every week after its current one.
 */
export function resolveStatisticsScoresWeekId(weeks, fantasyWeek, nflState = null) {
  if (isOutsideNflRegularSeason(nflState)) return null;
  const weekNumber = Number(fantasyWeek);
  if (!Number.isInteger(weekNumber) || weekNumber < 1) return null;
  const target = String(weekNumber);

  return weeks.find((week) => {
    const id = String(week?.id ?? '');
    return Number(week?.week) === weekNumber
      || id === target
      || id.replace(/^(?:pre|reg)-/, '') === target;
  })?.id ?? null;
}

function getNflCalendarDay(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = Object.fromEntries(
    NFL_CALENDAR_DAY_FORMATTER
      .formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  );
  return (parts.year * 10_000) + (parts.month * 100) + parts.day;
}

export function resolveStatisticsScoresCurrentWeekId(weeks, {
  now = Date.now(),
  phase = weeks[0]?.phase,
} = {}) {
  const populated = weeks.filter((week) => week.games.length > 0);
  if (!populated.length) return weeks[0]?.id ?? null;

  const dated = populated
    .map((week) => ({
      id: week.id,
      kickoff: Math.min(...week.games.map((game) => Date.parse(game.kickoff)).filter(Number.isFinite)),
    }))
    .filter((week) => Number.isFinite(week.kickoff))
    .sort((left, right) => left.kickoff - right.kickoff);
  if (!dated.length) return populated[0].id;

  const nowValue = phase === NFL_SEASON_PHASES.PRESEASON
    ? getNflCalendarDay(now)
    : new Date(now).getTime();
  if (!Number.isFinite(nowValue)) return dated[0].id;

  const getBoundary = phase === NFL_SEASON_PHASES.PRESEASON
    ? (week) => getNflCalendarDay(week.kickoff)
    : (week) => week.kickoff;
  let currentId = dated[0].id;
  for (const week of dated) {
    const boundary = getBoundary(week);
    if (!Number.isFinite(boundary) || nowValue < boundary) break;
    currentId = week.id;
  }

  // A playoff round opens as soon as its matchups are set: when every game
  // before it is final, not at its first kickoff.
  const current = dated.findIndex((week) => week.id === currentId);
  const next = populated.find((week) => week.id === dated[current + 1]?.id);
  if (next?.phase === POSTSEASON_PHASE) {
    const currentWeek = populated.find((week) => week.id === currentId);
    if (currentWeek.games.every((game) => game.status === 'final')) return next.id;
  }
  return currentId;
}

/** True when the week is a playoff round. */
export function isPostseasonWeekId(weeks, weekId) {
  return weeks.find((week) => week.id === weekId)?.phase === POSTSEASON_PHASE;
}
