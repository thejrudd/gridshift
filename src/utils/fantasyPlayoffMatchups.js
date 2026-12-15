// Sleeper playoff-week pairings. Sleeper's weekly matchup rows keep a
// schedule-style matchup_id in playoff weeks that does not follow the playoff
// bracket, so two bracket opponents can carry different ids. The published
// winners and losers brackets are the source of truth for who plays whom.
import { getFantasyPlayoffFormat, getPlayoffRoundWeeks } from './fantasyPlayoffFormat.js';

// Losers-bracket games get ids above any winners-bracket game id.
const LOSERS_BRACKET_ID_OFFSET = 100;

function key(value) {
  return value == null || value === '' ? null : String(value);
}

function playoffRoundForWeek(format, week) {
  for (let round = 1; round <= format.rounds; round += 1) {
    if (getPlayoffRoundWeeks(format, round).includes(week)) return round;
  }
  return null;
}

function hasBracketTeams(bracket) {
  return Array.isArray(bracket) && bracket.some((game) => game?.t1 != null || game?.t2 != null);
}

/**
 * Re-pairs one playoff week's Sleeper matchup rows by the published bracket.
 * Rows of teams in a bracket game of that week's round (both teams known) share
 * that game's matchup_id. Every other row gets matchup_id null. While the round
 * still has an open slot, a bracket team without a set game is marked
 * `playoffOpponentPending` (its opponent is not decided yet); otherwise it has
 * a bye or is out of the playoffs.
 * Returns the rows unchanged outside playoff weeks or before Sleeper publishes
 * the bracket.
 */
export function alignPlayoffMatchupRows(rows, { league, week, winnersBracket, losersBracket } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) return rows;
  const format = getFantasyPlayoffFormat(league);
  const weekNumber = Number(week);
  if (!format || !Number.isFinite(weekNumber)) return rows;
  if (weekNumber < format.playoffStart || weekNumber > format.lastPlayoffWeek) return rows;
  if (!hasBracketTeams(winnersBracket)) return rows;
  const round = playoffRoundForWeek(format, weekNumber);
  if (round == null) return rows;

  const matchupIdByRosterId = new Map();
  const bracketRosterIds = new Set();
  let roundHasOpenSlot = false;
  const addGames = (bracket, offset) => {
    (bracket ?? []).forEach((game, index) => {
      const gameRound = Number(game?.r);
      const first = key(game?.t1);
      const second = key(game?.t2);
      if (gameRound <= round) {
        if (first) bracketRosterIds.add(first);
        if (second) bracketRosterIds.add(second);
      }
      if (gameRound !== round) return;
      if (!first || !second || first === second) {
        roundHasOpenSlot = true;
        return;
      }
      const gameId = Number(game?.m);
      const matchupId = offset + (Number.isFinite(gameId) ? gameId : index + 1);
      matchupIdByRosterId.set(first, matchupId);
      matchupIdByRosterId.set(second, matchupId);
    });
  };
  addGames(winnersBracket, 0);
  addGames(losersBracket, LOSERS_BRACKET_ID_OFFSET);

  return rows.map((row) => {
    const rosterId = key(row?.roster_id);
    const matchupId = matchupIdByRosterId.get(rosterId) ?? null;
    const pending = matchupId == null && roundHasOpenSlot && bracketRosterIds.has(rosterId);
    if (row?.matchup_id === matchupId && Boolean(row?.playoffOpponentPending) === pending) return row;
    const next = { ...row, matchup_id: matchupId };
    if (pending) next.playoffOpponentPending = true;
    else delete next.playoffOpponentPending;
    return next;
  });
}
