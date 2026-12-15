// Sleeper fantasy playoff format: bracket size, byes, round weeks, re-seeding,
// and lower-bracket type. Shared by finished-season and current-season brackets.
// Verified against completed Sleeper leagues with 4-8 teams, every
// playoff_round_type, and both playoff_seed_type values.
import { getFantasyLeagueMaxWeek } from './fantasySeasonWeeks.js';

function toNumber(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function positiveInteger(value) {
  const number = toNumber(value);
  return number != null && number > 0 ? Math.floor(number) : null;
}

/**
 * Bracket format from Sleeper league settings.
 * playoff_round_type: 0 = one week per round, 1 = two-week championship,
 * 2 = two weeks per round. playoff_seed_type: 1 re-seeds after each round.
 */
export function getFantasyPlayoffFormat(league) {
  const settings = league?.settings ?? {};
  const totalTeams = positiveInteger(league?.total_rosters) ?? null;
  const rawTeams = positiveInteger(settings.playoff_teams);
  const playoffTeams = rawTeams && rawTeams >= 2 ? Math.min(rawTeams, totalTeams ?? rawTeams) : null;
  const playoffStart = positiveInteger(settings.playoff_week_start);
  const maxWeek = getFantasyLeagueMaxWeek(league);
  if (!playoffTeams || !playoffStart || playoffStart > maxWeek) return null;
  const rounds = Math.ceil(Math.log2(playoffTeams));
  const bracketSize = 2 ** rounds;
  const roundType = toNumber(settings.playoff_round_type, 0);
  const roundWeeks = Array.from({ length: rounds }, (_, index) => {
    const twoWeeks = roundType === 2 || (roundType === 1 && index === rounds - 1);
    return twoWeeks ? 2 : 1;
  });
  const roundStartWeeks = [];
  roundWeeks.reduce((week, length) => {
    roundStartWeeks.push(week);
    return week + length;
  }, playoffStart);
  return {
    playoffTeams,
    playoffStart,
    regularSeasonWeeks: playoffStart - 1,
    lastPlayoffWeek: playoffStart + roundWeeks.reduce((sum, length) => sum + length, 0) - 1,
    rounds,
    bracketSize,
    byeCount: bracketSize - playoffTeams,
    roundWeeks,
    roundStartWeeks,
    reseed: toNumber(settings.playoff_seed_type, 0) === 1,
    // playoff_type: 0 Toilet Bowl, 1 consolation bracket.
    lowerBracket: toNumber(settings.playoff_type, null) === 0 ? 'toilet-bowl' : toNumber(settings.playoff_type, null) === 1 ? 'consolation' : null,
  };
}

/** Standard bracket order: 1 v N, then the halves mirror (8 -> 1,8,4,5,3,6,2,7). */
export function bracketSeedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const next = order.length * 2 + 1;
    order = order.flatMap((seed) => [seed, next - seed]);
  }
  return order;
}

/**
 * The weeks a bracket round is scored over. A two-week round adds both weeks.
 * `round` is Sleeper's 1-based bracket round (`r`).
 */
export function getPlayoffRoundWeeks(format, round) {
  if (!format) return [];
  const index = Math.max(0, Math.min(format.rounds - 1, Number(round) - 1));
  const start = format.roundStartWeeks[index];
  return Array.from({ length: format.roundWeeks[index] }, (_, offset) => start + offset);
}
