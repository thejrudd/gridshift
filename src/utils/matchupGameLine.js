// The game line on a Fantasy Matchups player card (see the Matchups rows in
// docs/Companion Shared Rows.md). One line holds only what fits a card:
//   before kickoff: "JAX v. PIT", then rank, weather and range on wide cards;
//   live:           the live dot and clock (the row's prefix), then "3-3 v. KC";
//   final:          "W 10-9 @ NE".
// The play-by-play stop reason stays on the hover card and Statistics Scores.
import { getTeamAbbr } from './liveScoringFeed.js';

export function getFinalGameResult(player) {
  const entry = player?.scheduleEntry;
  if (player?.hideGameResult || entry?.completed !== true) return null;
  const teamScore = Number(entry.ptsFor);
  const oppScore = Number(entry.ptsAgainst);
  if (entry.ptsFor == null || entry.ptsAgainst == null || !Number.isFinite(teamScore) || !Number.isFinite(oppScore)) return null;
  const outcome = teamScore > oppScore ? 'W' : teamScore < oppScore ? 'L' : 'T';
  return `${outcome} ${teamScore}-${oppScore}`;
}

/**
 * The game label. A live card drops the player's own team and leads with the
 * score when one is known (`liveScore`, the player's team first); a phone card
 * also drops "@" / "v." beside a score so clock, score and opponent fit.
 */
export function getMatchupGameLabel(player, { includeTeam = true, state = null, liveScore = null, compact = false } = {}) {
  if (!player?.team) return null;
  if (!player.oppTeam) return player.team;
  if (state === 'live') return getLiveGameLineParts(player, { liveScore, compact }).filter(Boolean).join(' ');
  const venue = getVenue(player);
  const result = getFinalGameResult(player);
  const team = !includeTeam && result ? '' : `${player.team} `;
  return result
    ? `${team}${result} ${venue} ${player.oppTeam}`
    : `${team}${venue} ${player.oppTeam}`;
}

function getVenue(player) {
  return player.isHome === true ? 'v.' : player.isHome === false ? '@' : 'vs';
}

/**
 * A live card's game line as [score, opponent]: the card renders them as two
 * parts so a line too narrow for both drops the opponent whole, never cutting
 * a word ("Halftime · 14-10" on a narrow phone). Score is null when unknown.
 */
export function getLiveGameLineParts(player, { liveScore = null, compact = false } = {}) {
  if (!player?.oppTeam) return [null, player?.team ?? null];
  const venue = getVenue(player);
  if (!liveScore) return [null, `${venue} ${player.oppTeam}`];
  return [`${liveScore.teamScore}-${liveScore.oppScore}`, compact ? player.oppTeam : `${venue} ${player.oppTeam}`];
}

/** Rank, weather and the projection range describe the game ahead: pregame only. */
export function getMatchupDetailSegments({ state, rankText = null, weatherText = null, rangeText = null } = {}) {
  if (state !== 'pre') return [];
  return [rankText, weatherText, rangeText].filter(Boolean);
}

/** A live provider game's score with the player's team first, or null. */
export function getLiveTeamScore(game, team, abbr = getTeamAbbr) {
  if (!game || !team) return null;
  const own = abbr(team);
  const home = abbr(game.home_team);
  const away = abbr(game.visitor_team);
  const homeScore = game.home_team_score;
  const awayScore = game.visitor_team_score;
  if (homeScore == null || awayScore == null) return null;
  const homeValue = Number(homeScore);
  const awayValue = Number(awayScore);
  if (!Number.isFinite(homeValue) || !Number.isFinite(awayValue)) return null;
  if (own === home) return { teamScore: homeValue, oppScore: awayValue };
  if (own === away) return { teamScore: awayValue, oppScore: homeValue };
  return null;
}
