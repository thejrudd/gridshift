/*
 * Pure rules for Playoff League scores: round points, totals, the Chopped cut
 * line, and each player's game. No fetching and no React.
 * See docs/Playoff Leagues.md.
 */
import { getOfficialMatchupRowPoints, getSleeperCustomPointsOverride } from '../liveScoringFeed.js';
import { normalizeLeaguePlayerPosition } from '../leaguePositions.js';
import { normalizeProviderTeam } from '../providerPlayerIdentity.js';
import { createPointsCalculator } from '../scoringEngine.js';
import { PLAYOFF_LEAGUE_MODES, getPlayoffLeagueMode } from './playoffLeagueFormat.js';
import { buildLeagueScoring, buildLineup } from './playoffLeagueModel.js';

export const PLAYOFF_ROUND_COUNT = 4;
const GAMES_PER_ROUND = [6, 4, 2, 1];
const LIVE_STATUSES = new Set(['live', 'halftime', 'delayed']);

// Teams chopped after each round, by league size. Source: Sleeper's Playoff
// Chopped rules. Every row leaves one champion.
const CUTS_BY_SIZE = {
  5: [1, 1, 1, 1],
  6: [1, 1, 2, 1],
  7: [2, 1, 2, 1],
  8: [3, 1, 2, 1],
  9: [3, 2, 2, 1],
  10: [4, 2, 2, 1],
  11: [4, 3, 2, 1],
  12: [4, 4, 2, 1],
};

const roundPoints = (value) => Math.round(value * 100) / 100;

/** Teams chopped after `round`, or null for a league size Sleeper does not list. */
export function getChoppedCut(size, round) {
  return CUTS_BY_SIZE[Number(size)]?.[Number(round) - 1] ?? null;
}

/** NFL facts for one round. Teams that lost in an earlier round are out. */
export function buildRoundGames(gamesByRound, round) {
  const games = gamesByRound?.[round] ?? [];
  const byTeam = new Map();
  games.forEach((game) => [game.away.id, game.home.id].forEach((id) => byTeam.set(normalizeProviderTeam(id), game)));
  const losersOf = (list) => list
    .filter((game) => game.status === 'final' && game.awayScore != null && game.homeScore != null && game.awayScore !== game.homeScore)
    .map((game) => normalizeProviderTeam(game.awayScore < game.homeScore ? game.away.id : game.home.id));
  const earlier = Array.from({ length: round - 1 }, (_, index) => gamesByRound?.[index + 1] ?? []).flat();
  const outBefore = new Set(losersOf(earlier));
  const complete = games.length === GAMES_PER_ROUND[round - 1];
  return {
    round,
    games,
    byTeam,
    outBefore,
    outAfter: new Set([...outBefore, ...losersOf(games)]),
    complete,
    final: complete && games.every((game) => game.status === 'final'),
    live: games.some((game) => LIVE_STATUSES.has(game.status)),
    started: games.some((game) => game.status === 'final' || LIVE_STATUSES.has(game.status)),
    firstKickoff: games.map((game) => game.kickoff).filter(Boolean).sort()[0] ?? null,
  };
}

/** One player's game in the round: state is live, scheduled, final, bye, out, or unknown. */
export function getPlayerGame(team, roundGames) {
  const id = normalizeProviderTeam(team);
  if (!id) return { state: 'unknown', game: null };
  if (roundGames.outBefore.has(id)) return { state: 'out', game: null };
  const game = roundGames.byTeam.get(id) ?? null;
  if (!game) {
    // With every game known, a team without one rests in Wild Card and is out later.
    const idle = roundGames.round === 1 ? 'bye' : 'out';
    return { state: roundGames.complete ? idle : 'unknown', game: null };
  }
  if (LIVE_STATUSES.has(game.status)) return { state: 'live', game };
  return { state: game.status === 'final' ? 'final' : 'scheduled', game };
}

function hasPoints(row) {
  return (getOfficialMatchupRowPoints(row) ?? 0) !== 0
    || Object.values(row?.players_points ?? {}).some((value) => Number(value) !== 0);
}

/**
 * True when Sleeper has no usable scores for a round that has started, so the
 * round needs the raw stat lines. All-zero rows count as not usable.
 */
export function needsEstimatedScores(rows, roundGames) {
  if (!roundGames.started) return false;
  const filled = (rows ?? []).filter((row) => (row?.starters ?? []).some((id) => id && id !== '0'));
  return filled.length === 0 || !filled.some(hasPoints)
    || filled.some((row) => getOfficialMatchupRowPoints(row) == null);
}

function buildTeamRound({ league, team, row, useOfficial, canEstimate, roundGames, players, scorePlayer }) {
  const lineup = row?.players?.length || row?.starters?.some((id) => id && id !== '0')
    ? buildLineup(league, row)
    : { starters: team.starters, bench: team.bench };
  const ids = [...lineup.starters.map((starter) => starter.playerId), ...lineup.bench].filter(Boolean);
  const playerRows = new Map(ids.map((playerId) => {
    const { state, game } = getPlayerGame(players?.[playerId]?.team, roundGames);
    const raw = useOfficial ? row?.players_points?.[playerId] : null;
    const official = raw != null && raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null;
    const points = official ?? scorePlayer(playerId);
    const played = state === 'live' || state === 'final' || (points != null && points !== 0);
    return [playerId, { state, game, points: played ? points ?? 0 : null }];
  }));
  const starterStates = lineup.starters.map(({ playerId }) => playerRows.get(playerId)?.state);
  const official = useOfficial ? getOfficialMatchupRowPoints(row) : null;
  const estimate = lineup.starters.reduce((sum, { playerId }) => sum + (playerRows.get(playerId)?.points ?? 0), 0);
  return {
    ...lineup,
    playerRows,
    points: official ?? (canEstimate ? roundPoints(estimate) : null),
    estimated: official == null && canEstimate,
    live: starterStates.filter((state) => state === 'live').length,
    toPlay: starterStates.filter((state) => state === 'scheduled').length,
    stillIn: ids.filter((id) => playerRows.get(id).state !== 'out'
      && !roundGames.outAfter.has(normalizeProviderTeam(players?.[id]?.team))).length,
    playerCount: ids.length,
  };
}

/** Every team's score and lineup for one round. */
export function buildRoundScores({ league, teams, rows, stats, roundGames, players }) {
  const byRoster = new Map((rows ?? []).map((row) => [String(row.roster_id), row]));
  const calculate = createPointsCalculator(buildLeagueScoring(league));
  const scorePlayer = (playerId) => {
    const line = stats?.[playerId];
    const position = normalizeLeaguePlayerPosition(players?.[playerId]?.position);
    return line && position ? roundPoints(calculate(line, position)) : null;
  };
  // Zero scores are real until the stat lines prove that Sleeper is behind.
  const canEstimate = Boolean(stats) && roundGames.started;
  const behind = canEstimate && !(rows ?? []).some(hasPoints)
    && (rows ?? []).some((row) => (row?.starters ?? []).some((playerId) => scorePlayer(playerId)));
  return new Map(teams.map((team) => {
    const row = byRoster.get(team.rosterId) ?? null;
    const useOfficial = Boolean(row) && (!behind || getSleeperCustomPointsOverride(row) != null);
    return [team.rosterId, buildTeamRound({ league, team, row, useOfficial, canEstimate, roundGames, players, scorePlayer })];
  }));
}

const byPoints = (left, right) => (right.points ?? -Infinity) - (left.points ?? -Infinity)
  || Number(left.team.rosterId) - Number(right.team.rosterId);

/** Tied teams share a rank. */
function addRanks(rows, key) {
  let rank = 0;
  return rows.map((row, index) => {
    if (index === 0 || row[key] !== rows[index - 1][key]) rank = index + 1;
    return { ...row, rank: row[key] == null ? null : rank };
  });
}

/**
 * Walk the rounds in order to find who was chopped and when. Sleeper's own
 * mark wins. Without it, a finished round with official scores and no tie at
 * the line gives a pending result. An unclear round stops the walk, and later
 * rounds then have no line.
 */
function resolveChopped({ league, teams, rounds, roundGames, throughRound }) {
  const chopped = new Map();
  const size = Number(league?.total_rosters);
  let known = teams.length === size;
  for (let round = 1; round < throughRound; round += 1) {
    const cut = getChoppedCut(size, round);
    const alive = teams.filter((team) => !chopped.has(team.rosterId));
    const confirmed = alive.filter((team) => team.choppedRound === round);
    confirmed.forEach((team) => chopped.set(team.rosterId, { round, pending: false }));
    const missing = cut == null ? 0 : cut - confirmed.length;
    if (cut == null) known = false;
    if (!known || missing <= 0) continue;
    const scored = alive
      .filter((team) => !chopped.has(team.rosterId))
      .map((team) => ({ team, ...rounds[round]?.get(team.rosterId) }))
      .sort(byPoints);
    const lastSafe = scored.at(-missing - 1);
    const firstOut = scored.at(-missing);
    const clear = roundGames[round]?.final
      && scored.every((row) => row.points != null && !row.estimated)
      && lastSafe?.points > firstOut?.points;
    if (!clear) {
      known = false;
      continue;
    }
    scored.slice(-missing).forEach((row) => chopped.set(row.team.rosterId, { round, pending: true }));
  }
  return { chopped, known };
}

function buildChoppedBoard({ league, teams, rounds, roundGames, round }) {
  const { chopped, known } = resolveChopped({ league, teams, rounds, roundGames, throughRound: round });
  const games = roundGames[round];
  const cut = getChoppedCut(league?.total_rosters, round);
  const alive = teams
    .filter((team) => !chopped.has(team.rosterId))
    .map((team) => ({ team, ...rounds[round].get(team.rosterId) }));
  const confirmed = alive.filter((row) => row.team.choppedRound === round).length;
  const settled = cut != null && confirmed >= cut;
  const isOut = (row) => row.team.choppedRound === round;
  const sorted = addRanks(alive.sort((left, right) => Number(isOut(left)) - Number(isOut(right)) || byPoints(left, right)), 'points');

  const safeCount = cut == null ? 0 : sorted.length - cut;
  const hasLine = !settled && known && games.started && safeCount > 0
    && sorted.every((row) => row.points != null) && sorted.some((row) => row.points > 0);
  const lineScore = hasLine ? sorted[safeCount - 1].points : null;
  const tied = hasLine && sorted[safeCount].points === lineScore;
  const champion = settled && sorted.length - confirmed === 1;

  const rows = sorted.map((row, index) => {
    let state = null;
    if (isOut(row)) state = 'chopped';
    else if (settled) state = champion ? 'champion' : 'through';
    else if (hasLine) {
      if (tied && row.points === lineScore) state = 'tied';
      else if (index < safeCount) state = 'safe';
      else state = games.final ? 'pending' : 'danger';
    }
    return { ...row, state, margin: hasLine ? roundPoints(row.points - lineScore) : null };
  });
  const earlier = teams
    .filter((team) => chopped.has(team.rosterId))
    .map((team) => {
      const { round: choppedRound, pending } = chopped.get(team.rosterId);
      return { team, ...rounds[choppedRound]?.get(team.rosterId), rank: null, margin: null, state: 'earlier', choppedRound, pending };
    })
    .sort((left, right) => right.choppedRound - left.choppedRound || byPoints(left, right));
  return {
    rows,
    earlier,
    line: hasLine ? { score: lineScore, cut, tied, final: games.final } : null,
    // The divider sits before this row: the first team below the line, or the first chopped team.
    dividerIndex: hasLine ? safeCount : rows.findIndex((row) => row.state === 'chopped'),
    settled,
    teamsLeft: settled ? sorted.length - confirmed : sorted.length,
  };
}

function buildPointsBoard({ teams, rounds, round, sortBy }) {
  const rows = teams.map((team) => {
    const perRound = Array.from({ length: round }, (_, index) => rounds[index + 1]?.get(team.rosterId) ?? null);
    const values = perRound.map((entry) => entry?.points ?? null);
    // A round that has not started adds nothing; a finished round with no score makes the total unknown.
    const earlierKnown = values.slice(0, -1).every((value) => value != null);
    const any = values.some((value) => value != null);
    return {
      team,
      ...rounds[round].get(team.rosterId),
      roundScores: values,
      total: earlierKnown && any ? roundPoints(values.reduce((sum, value) => sum + (value ?? 0), 0)) : null,
      estimated: perRound.some((entry) => entry?.estimated),
      state: null,
      margin: null,
    };
  });
  const totalRank = new Map(addRanks([...rows].sort((left, right) => (
    (right.total ?? -Infinity) - (left.total ?? -Infinity) || byPoints(left, right)
  )), 'total').map((row) => [row.team.rosterId, row]));
  const leader = [...totalRank.values()][0]?.total ?? null;
  const ordered = sortBy === 'round' ? addRanks([...rows].sort(byPoints), 'points') : [...totalRank.values()];
  return {
    rows: ordered.map((row) => ({
      ...row,
      totalRank: totalRank.get(row.team.rosterId).rank,
      behind: row.total == null || leader == null ? null : roundPoints(leader - row.total),
    })),
    earlier: [],
    line: null,
    dividerIndex: -1,
    settled: false,
    teamsLeft: teams.length,
  };
}

/**
 * Everything the score views need for one round. `data` holds what is loaded:
 * { games: { [round]: [] }, rows: { [round]: [] }, stats: { [round]: {} } }.
 */
export function buildPlayoffScoreboard({ league, teams, players, data, round, sortBy = 'total' }) {
  const mode = getPlayoffLeagueMode(league);
  const rounds = {};
  const roundGames = {};
  for (let number = 1; number <= round; number += 1) {
    roundGames[number] = buildRoundGames(data.games, number);
    rounds[number] = buildRoundScores({
      league, teams, players, rows: data.rows?.[number], stats: data.stats?.[number], roundGames: roundGames[number],
    });
  }
  const board = mode === PLAYOFF_LEAGUE_MODES.chopped
    ? buildChoppedBoard({ league, teams, rounds, roundGames, round })
    : buildPointsBoard({ teams, rounds, round, sortBy });
  const all = [...board.rows, ...board.earlier];
  return {
    ...board,
    mode,
    round,
    games: roundGames[round],
    started: roundGames[round].started || board.rows.some((row) => row.points > 0),
    maxPoints: Math.max(0, ...board.rows.map((row) => row.points ?? 0)),
    mine: all.find((row) => row.team.isMine) ?? null,
  };
}

/** Points with one decimal. A real difference never shows as 0.0. */
export function formatPlayoffPoints(value, { signed = false } = {}) {
  if (value == null) return '–';
  const size = Math.abs(value);
  const text = size > 0 && size < 0.05 ? size.toFixed(2) : size.toFixed(1);
  if (value < 0) return `−${text}`;
  return signed && value > 0 ? `+${text}` : text;
}
