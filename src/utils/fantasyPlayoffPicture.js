// League playoff picture: current-season seeds, safe clinch and elimination marks,
// seed locks, the projected bracket, and the live Sleeper bracket.
// Full rules: docs/League Playoffs.md.

import { hasLeagueMedianMatch } from './leagueMedian.js';
import {
  buildSeasonParticipantIdentities,
  buildSeasonStandings,
  normalizeSeasonBrackets,
} from './leagueHistory.js';
import { assignFantasyPlayoffSeeds, getActiveDivisionIds } from './fantasyPlayoffSeeds.js';
import { bracketSeedOrder, getFantasyPlayoffFormat, getPlayoffRoundWeeks } from './fantasyPlayoffFormat.js';

export { bracketSeedOrder, getFantasyPlayoffFormat, getPlayoffRoundWeeks };

// Head-to-head games tried in every win/loss/tie outcome. 3^9 = 19,683
// scenarios. Games past this limit stay free (any result for either team),
// which can only delay a mark, never make one wrong.
export const FANTASY_PLAYOFF_ENUMERATED_GAMES = 9;
export const FANTASY_PLAYOFF_BUBBLE_GAMES = 1;

export const FANTASY_PLAYOFF_MARKS = {
  bye: { symbol: '*', label: 'Clinched first-round bye' },
  division: { symbol: 'z', label: 'Clinched division' },
  berth: { symbol: 'x', label: 'Clinched playoff spot' },
  eliminated: { symbol: 'e', label: 'Eliminated' },
};

function toNumber(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function key(value) {
  return value == null || value === '' ? null : String(value);
}

function groupWeekPairs(rows) {
  const groups = new Map();
  (rows ?? []).forEach((row) => {
    const matchupId = key(row?.matchup_id);
    const rosterId = key(row?.roster_id);
    if (!matchupId || !rosterId) return;
    if (!groups.has(matchupId)) groups.set(matchupId, []);
    groups.get(matchupId).push(rosterId);
  });
  return [...groups.values()];
}

/**
 * Remaining regular-season schedule. A week the provider did not return
 * gives every team a free result that week, so the marks stay safe.
 */
export function buildRemainingSchedule(snapshot, { fromWeek, throughWeek, identities }) {
  const games = [];
  const freeGames = new Map();
  const addFree = (participantId, count = 1) => freeGames.set(participantId, (freeGames.get(participantId) ?? 0) + count);
  const participantIds = [...identities.values()].map((identity) => identity.id);
  for (let week = fromWeek; week <= throughWeek; week += 1) {
    const rows = snapshot?.matchupsByWeek?.[week];
    if (!Array.isArray(rows) || rows.length === 0) {
      participantIds.forEach((id) => addFree(id));
      continue;
    }
    const paired = new Set();
    groupWeekPairs(rows).forEach((pair) => {
      if (pair.length !== 2) return;
      const [left, right] = pair.map((rosterId) => identities.get(rosterId)?.id ?? null);
      if (!left || !right) return;
      games.push({ week, left, right });
      paired.add(left);
      paired.add(right);
    });
    // A team with a row but no pair is on a bye: no game, nothing to add.
    const rostersWithRows = new Set((rows ?? []).map((row) => identities.get(key(row?.roster_id))?.id).filter(Boolean));
    participantIds.forEach((id) => {
      if (!rostersWithRows.has(id)) addFree(id);
    });
  }
  return { games, freeGames };
}

// Seed bounds for one team when its own value and every rival's value are
// pushed to opposite extremes. Ties on record go against the team for its
// worst seed and for it for its best seed, because points for cannot be
// known in advance. Seeds are monotone in each team's wins, so the extremes
// of the ranges are the extremes of the seed. `scratch` is a reused buffer.
// Returns seed * 2, plus 1 when the team wins its division (no allocation:
// this runs for every team in every scenario).
function seedBound(index, ownValue, rivalValue, best, divisionIndex, divisionCount, scratch) {
  const count = rivalValue.length;
  if (divisionCount) scratch.fill(Number.NEGATIVE_INFINITY, 0, divisionCount);
  let ahead = 0;
  for (let other = 0; other < count; other += 1) {
    if (other === index) continue;
    const value = rivalValue[other];
    if (best ? value > ownValue : value >= ownValue) ahead += 1;
    if (divisionCount) {
      const division = divisionIndex[other];
      if (value > scratch[division]) scratch[division] = value;
    }
  }
  if (!divisionCount) return (1 + ahead) * 2;
  const ownDivision = divisionIndex[index];
  const ownRivalMax = scratch[ownDivision];
  let leadersAhead = 0;
  let otherLeadersAhead = 0;
  for (let division = 0; division < divisionCount; division += 1) {
    const value = scratch[division];
    const isAhead = best ? value > ownValue : value >= ownValue;
    if (!isAhead) continue;
    leadersAhead += 1;
    if (division !== ownDivision) otherLeadersAhead += 1;
  }
  const winsDivision = best ? ownRivalMax <= ownValue : ownRivalMax < ownValue;
  if (winsDivision) return (1 + otherLeadersAhead) * 2 + 1;
  return (divisionCount + 1 + ahead - leadersAhead) * 2;
}

function pickEnumeratedGames(games, seedById, playoffTeams) {
  // Bubble games first: the closer both teams sit to the cut line, the more
  // their result decides a mark.
  const distance = (id) => Math.abs((seedById.get(id) ?? playoffTeams) - (playoffTeams + 0.5));
  return [...games]
    .map((game, index) => ({ game, index, weight: distance(game.left) + distance(game.right) }))
    .sort((left, right) => left.weight - right.weight || left.index - right.index)
    .map((entry, order) => ({ ...entry, enumerate: order < FANTASY_PLAYOFF_ENUMERATED_GAMES }));
}

/**
 * Safe seed range for every team.
 * `rows`: standings rows (wins, losses, ties include league-median results).
 * Returns null when teams finish with unequal game counts.
 */
export function buildFantasyPlayoffRace({ rows, games = [], freeGames = new Map(), medianWeeks = 0, playoffTeams, byeCount = 0 }) {
  if (!rows?.length || !playoffTeams) return null;
  const ids = rows.map((row) => row.participantId);
  const indexById = new Map(ids.map((id, index) => [id, index]));
  const divisionIds = getActiveDivisionIds(rows);
  const divisionCount = divisionIds.length;
  const divisionIndex = divisionCount ? rows.map((row) => divisionIds.indexOf(String(row.division))) : null;

  const current = rows.map((row) => 2 * (row.wins ?? 0) + (row.ties ?? 0));
  const played = rows.map((row) => (row.wins ?? 0) + (row.losses ?? 0) + (row.ties ?? 0));
  const remainingGames = new Array(rows.length).fill(0);
  const validGames = games.filter((game) => indexById.has(game.left) && indexById.has(game.right));
  validGames.forEach((game) => {
    remainingGames[indexById.get(game.left)] += 1;
    remainingGames[indexById.get(game.right)] += 1;
  });
  const free = rows.map((row) => (freeGames.get(row.participantId) ?? 0) + medianWeeks);
  const totals = rows.map((_, index) => played[index] + remainingGames[index] + free[index]);
  if (new Set(totals).size > 1) return null;

  const seedById = new Map(assignFantasyPlayoffSeeds(rows).map((row) => [row.participantId, row.seed]));
  const ordered = pickEnumeratedGames(validGames, seedById, playoffTeams);
  const enumerated = ordered.filter((entry) => entry.enumerate).map((entry) => entry.game);
  const relaxed = ordered.filter((entry) => !entry.enumerate).map((entry) => entry.game);

  const baseLow = [...current];
  const baseHigh = current.map((value, index) => value + 2 * free[index]);
  relaxed.forEach((game) => {
    baseHigh[indexById.get(game.left)] += 2;
    baseHigh[indexById.get(game.right)] += 2;
  });

  const result = rows.map(() => ({ best: Number.POSITIVE_INFINITY, worst: 0, canWinDivision: false, clinchedDivision: true }));
  const low = new Float64Array(rows.length);
  const high = new Float64Array(rows.length);
  const scratch = new Float64Array(Math.max(1, divisionCount));
  const pairs = enumerated.map((game) => [indexById.get(game.left), indexById.get(game.right)]);
  const pairLeft = Int32Array.from(pairs, (pair) => pair[0]);
  const pairRight = Int32Array.from(pairs, (pair) => pair[1]);
  const scenarios = 3 ** pairs.length;
  for (let scenario = 0; scenario < scenarios; scenario += 1) {
    for (let index = 0; index < rows.length; index += 1) {
      low[index] = baseLow[index];
      high[index] = baseHigh[index];
    }
    let code = scenario;
    for (let pair = 0; pair < pairLeft.length; pair += 1) {
      const left = pairLeft[pair];
      const right = pairRight[pair];
      const outcome = code % 3;
      code = (code - outcome) / 3;
      const leftPoints = outcome === 0 ? 2 : outcome === 1 ? 1 : 0;
      low[left] += leftPoints;
      high[left] += leftPoints;
      low[right] += 2 - leftPoints;
      high[right] += 2 - leftPoints;
    }
    for (let index = 0; index < rows.length; index += 1) {
      const best = seedBound(index, high[index], low, true, divisionIndex, divisionCount, scratch);
      const worst = seedBound(index, low[index], high, false, divisionIndex, divisionCount, scratch);
      const entry = result[index];
      const bestSeed = best >> 1;
      const worstSeed = worst >> 1;
      if (bestSeed < entry.best) entry.best = bestSeed;
      if (worstSeed > entry.worst) entry.worst = worstSeed;
      if (best & 1) entry.canWinDivision = true;
      if (!(worst & 1)) entry.clinchedDivision = false;
    }
  }

  return new Map(rows.map((row, index) => {
    const entry = result[index];
    return [row.participantId, finalizeRaceEntry(entry, { playoffTeams, byeCount, divisions: divisionCount > 0 })];
  }));
}

function finalizeRaceEntry(entry, { playoffTeams, byeCount, divisions }) {
  const clinchedDivision = divisions && entry.clinchedDivision;
  let mark = null;
  if (byeCount > 0 && entry.worst <= byeCount) mark = 'bye';
  else if (clinchedDivision) mark = 'division';
  else if (entry.worst <= playoffTeams) mark = 'berth';
  else if (entry.best > playoffTeams) mark = 'eliminated';
  return {
    bestSeed: entry.best,
    worstSeed: entry.worst,
    canWinDivision: divisions && entry.canWinDivision,
    clinchedDivision,
    lockedSeed: entry.best === entry.worst && entry.worst <= playoffTeams ? entry.best : null,
    mark,
  };
}

function finalRaceEntry(seed, row, { playoffTeams, byeCount, divisions }) {
  let mark = 'eliminated';
  if (seed <= playoffTeams) {
    if (byeCount > 0 && seed <= byeCount) mark = 'bye';
    else if (divisions && row.divisionWinner) mark = 'division';
    else mark = 'berth';
  }
  return {
    bestSeed: seed,
    worstSeed: seed,
    canWinDivision: divisions && row.divisionWinner,
    clinchedDivision: divisions && row.divisionWinner,
    lockedSeed: seed <= playoffTeams ? seed : null,
    mark,
  };
}

function weekLabel(format, roundIndex) {
  const start = format.roundStartWeeks[roundIndex];
  return start ?? null;
}

function roundWeeksFor(format, roundIndex) {
  return getPlayoffRoundWeeks(format, roundIndex + 1);
}

/**
 * Projected bracket rows in the same shape `normalizeSeasonBrackets` returns,
 * so the shared bracket renders both.
 */
export function buildProjectedBracket(seededRows, format, race) {
  if (!format) return [];
  const bySeed = new Map(seededRows.map((row) => [row.seed, row]));
  const team = (seed) => {
    const row = bySeed.get(seed);
    return row ? { id: row.participantId, rosterId: row.rosterId, teamName: row.teamName, managerName: row.managerName } : null;
  };
  const locked = (seed) => {
    const row = bySeed.get(seed);
    return Boolean(row && race?.get(row.participantId)?.lockedSeed === seed);
  };
  const order = bracketSeedOrder(format.bracketSize);
  const rows = [];
  let previous = [];
  for (let index = 0; index < order.length; index += 2) {
    const [highSeed, lowSeed] = [order[index], order[index + 1]].sort((a, b) => a - b);
    const id = `projected:1:${index / 2}`;
    if (lowSeed > format.playoffTeams) {
      rows.push({
        id: `bye:${id}`,
        round: 1,
        week: weekLabel(format, 0),
        weeks: roundWeeksFor(format, 0),
        placement: null,
        team1: team(highSeed),
        team2: null,
        team1Seed: highSeed,
        team2Seed: null,
        team1Score: null,
        team2Score: null,
        winner: team(highSeed),
        loser: null,
        team1Source: null,
        team2Source: null,
        isBye: true,
        projectedSeeds: [highSeed],
      });
      previous.push({ id: `bye:${id}`, seeds: [highSeed], bye: true });
    } else {
      rows.push({
        id,
        round: 1,
        week: weekLabel(format, 0),
        weeks: roundWeeksFor(format, 0),
        placement: null,
        team1: team(highSeed),
        team2: team(lowSeed),
        team1Seed: highSeed,
        team2Seed: lowSeed,
        team1Score: null,
        team2Score: null,
        winner: null,
        loser: null,
        team1Source: null,
        team2Source: null,
        status: locked(highSeed) && locked(lowSeed) ? 'set' : 'projected',
      });
      previous.push({ id, seeds: [highSeed, lowSeed], bye: false });
    }
  }
  for (let round = 2; round <= format.rounds; round += 1) {
    const next = [];
    for (let index = 0; index < previous.length; index += 2) {
      const left = previous[index];
      const right = previous[index + 1];
      const id = `projected:${round}:${index / 2}`;
      // A bye team's place is known. With re-seeding, every other slot waits
      // for the round before it, so it gets no feeder line (Sleeper's own
      // re-seed bracket leaves these slots empty too).
      const knownBye = (feeder) => feeder.bye && round === 2;
      const sideTeam = (feeder) => (knownBye(feeder) || (!format.reseed && feeder.bye) ? team(feeder.seeds[0]) : null);
      const sideSeed = (feeder) => (knownBye(feeder) || (!format.reseed && feeder.bye) ? feeder.seeds[0] : null);
      const source = (feeder) => (format.reseed ? null : { matchupId: feeder.id, outcome: 'w', synthetic: feeder.bye });
      rows.push({
        id,
        round,
        week: weekLabel(format, round - 1),
        weeks: roundWeeksFor(format, round - 1),
        placement: round === format.rounds ? 1 : null,
        team1: sideTeam(left),
        team2: sideTeam(right),
        team1Seed: sideSeed(left),
        team2Seed: sideSeed(right),
        team1Score: null,
        team2Score: null,
        winner: null,
        loser: null,
        team1Source: source(left),
        team2Source: source(right),
        pendingLabel: format.reseed ? 'Re-seeded' : null,
      });
      next.push({ id, seeds: [...left.seeds, ...right.seeds], bye: false });
    }
    previous = next;
  }
  return rows;
}

// The finished-season bracket reader can borrow a regular-season game's
// scores for a round that has not been played yet. In the current season a
// round's scores only come from its own playoff weeks, and the open week is
// tagged Live until Sleeper records a winner.
function cleanBracketRow(row, format, currentWeek, lastScoredWeek) {
  if (row.isBye) return row;
  const roundWeeks = getPlayoffRoundWeeks(format, row.round);
  const scoredInPlayoffs = row.week != null && row.week >= format.playoffStart && (currentWeek == null || row.week <= currentWeek);
  const next = scoredInPlayoffs ? row : { ...row, week: roundWeeks[0] ?? row.week, team1Score: null, team2Score: null };
  // A two-week round stays open through its second week.
  const open = currentWeek != null && roundWeeks.includes(currentWeek) && currentWeek > lastScoredWeek && !next.winner;
  const hasTeams = Boolean(next.team1 && next.team2);
  return open && hasTeams ? { ...next, status: 'live' } : next;
}

// A round is decided once Sleeper scores its last week, or once every NFL
// game of each of its weeks is final (`finalWeeks`, from the NFL scoreboard).
function roundDecided(format, round, lastScoredWeek, finalWeeks) {
  const weeks = getPlayoffRoundWeeks(format, round);
  return weeks.length > 0 && weeks.every((week) => week <= lastScoredWeek || finalWeeks?.has(week));
}

function sumRoundPoints(matchupsByWeek, weeks, rosterId) {
  if (rosterId == null) return null;
  let total = null;
  for (const week of weeks) {
    const row = (matchupsByWeek?.[week] ?? []).find((entry) => key(entry?.roster_id) === key(rosterId));
    const points = toNumber(row?.custom_points ?? row?.points, null);
    if (points != null) total = Math.round(((total ?? 0) + points) * 100) / 100;
  }
  return total;
}

// A lower bracket lists its title games and placement games together. The
// title games are the ones that feed its final; re-seeded rounds carry no
// links, so every first-round game counts. Null for the championship bracket.
function lowerBracketTitleIds(rows, firstRound) {
  const final = rows.find((row) => row.bracketPlacement === 1);
  if (!final) return null;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ids = new Set(rows.filter((row) => row.round === firstRound).map((row) => row.id));
  const visit = (row) => {
    if (!row || (ids.has(row.id) && row.round !== firstRound)) return;
    ids.add(row.id);
    [row.team1Source, row.team2Source].forEach((source) => {
      if (source?.outcome === 'w') visit(byId.get(source.matchupId));
    });
  };
  visit(final);
  return ids;
}

/**
 * Fills each round as soon as it is decided, before Sleeper records it.
 * A decided game without a Sleeper winner takes its winner from the round's
 * final scores (in a Toilet Bowl Sleeper's winner is the lower score; ties
 * wait for Sleeper). The winner or loser then moves into the slot that its
 * game feeds. In a re-seed league, a round fills once the round before it is
 * decided: the best remaining seed meets the worst, and so on. The losers of
 * that round pair the same way in its placement games. `titleIds` names the
 * championship bracket's title games; a lower bracket finds its own.
 */
export function fillDecidedBracketRounds(rows, {
  format,
  lastScoredWeek = 0,
  finalWeeks = null,
  matchupsByWeek = {},
  seedOf = () => null,
  lowerScoreWins = false,
  reseed = false,
  titleIds: givenTitleIds = null,
} = {}) {
  if (!format || !Array.isArray(rows) || !rows.length) return rows ?? [];
  const filled = rows.map((row) => ({ ...row }));
  const byId = new Map(filled.map((row) => [row.id, row]));
  const rounds = [...new Set(filled.map((row) => row.round))].filter((round) => round > 0).sort((a, b) => a - b);
  const placeTeam = (row, side, team) => {
    const weeks = getPlayoffRoundWeeks(format, row.round);
    if (row.week == null || row.week < format.playoffStart) row.week = weeks[0] ?? row.week;
    if (!row.weeks) row.weeks = weeks;
    row[`team${side}`] = team;
    row[`team${side}Seed`] = seedOf(team.id);
    row[`team${side}Score`] = sumRoundPoints(matchupsByWeek, getPlayoffRoundWeeks(format, row.round), team.rosterId);
  };
  const titleIds = givenTitleIds ?? lowerBracketTitleIds(filled, rounds[0]);
  const titleRows = (round) => filled
    .filter((row) => row.round === round && !row.isBye && (titleIds ? titleIds.has(row.id) : row.placement !== 3))
    .sort((left, right) => String(left.id).localeCompare(String(right.id), undefined, { numeric: true }));

  rounds.forEach((round) => {
    const roundRows = filled.filter((row) => row.round === round && !row.isBye);

    // Each team's own score. Sleeper's weekly rows can pair teams differently
    // from the bracket in an open playoff week, so the pairing is not needed.
    roundRows.forEach((row) => {
      [1, 2].forEach((side) => {
        const points = sumRoundPoints(matchupsByWeek, getPlayoffRoundWeeks(format, round), row[`team${side}`]?.rosterId ?? null);
        if (points != null) row[`team${side}Score`] = points;
      });
    });

    // Teams that now know their next game.
    roundRows.forEach((row) => {
      [1, 2].forEach((side) => {
        const source = row[`team${side}Source`];
        if (row[`team${side}`] || !source?.matchupId) return;
        const feeder = byId.get(source.matchupId);
        // A re-seeded team that sits out a round is the best losing seed, not
        // always the loser Sleeper names, so wait for that whole round.
        if (reseed && source.outcome === 'l' && feeder && feeder.round < round - 1
          && !titleRows(feeder.round).every((entry) => entry.winner)) return;
        const team = source.outcome === 'l' ? feeder?.loser : feeder?.winner;
        if (team) placeTeam(row, side, team);
      });
    });

    if (reseed && round > 1) {
      const previousTitle = titleRows(round - 1);
      const previousDone = previousTitle.length > 0 && previousTitle.every((row) => row.winner);
      if (previousDone) {
        const current = titleRows(round);
        const placed = new Set(current.flatMap((row) => [row.team1?.id, row.team2?.id]).filter(Boolean));
        const byes = filled.filter((row) => row.isBye && row.round === round - 1).map((row) => row.winner).filter(Boolean);
        const alive = [...previousTitle.map((row) => row.winner), ...byes]
          .filter((team, index, list) => list.findIndex((other) => other.id === team.id) === index)
          .sort((left, right) => (seedOf(left.id) ?? 99) - (seedOf(right.id) ?? 99));
        for (let index = 0; index < Math.floor(alive.length / 2); index += 1) {
          const pair = [alive[index], alive[alive.length - 1 - index]];
          if (pair.every((team) => placed.has(team.id))) continue;
          const row = current.find((entry) => pair.some((team) => team.id === entry.team1?.id || team.id === entry.team2?.id))
            ?? current.find((entry) => !entry.team1 && !entry.team2);
          if (!row) continue;
          pair.forEach((team) => {
            if (placed.has(team.id)) return;
            const side = row.team1 ? 2 : 1;
            if (row[`team${side}`]) return;
            placeTeam(row, side, team);
            placed.add(team.id);
          });
          // Higher seed on top, as Sleeper shows it.
          if (row.team1 && row.team2 && (row.team1Seed ?? 99) > (row.team2Seed ?? 99)) {
            [row.team1, row.team2] = [row.team2, row.team1];
            [row.team1Seed, row.team2Seed] = [row.team2Seed, row.team1Seed];
            [row.team1Score, row.team2Score] = [row.team2Score, row.team1Score];
          }
        }
        // The third-place game takes the two semifinal losers.
        const third = filled.find((row) => row.round === round && row.placement === 3);
        const losers = previousTitle.map((row) => row.loser).filter(Boolean);
        if (third && !third.team1 && !third.team2 && round === rounds.at(-1) && losers.length === 2) {
          losers.sort((left, right) => (seedOf(left.id) ?? 99) - (seedOf(right.id) ?? 99)).forEach((team, index) => placeTeam(third, index + 1, team));
        }
        // Placement games that Sleeper does not link take the losers. With an
        // odd number, the best seed (the worst in a Toilet Bowl) sits out and
        // goes to the later placement game with a slot for it. Sleeper leaves that
        // slot without a link, or names a fixed game that can be the wrong one.
        if (titleIds) {
          const out = previousTitle.map((row) => row.loser).filter(Boolean)
            .sort((left, right) => (seedOf(left.id) ?? 99) - (seedOf(right.id) ?? 99));
          if (out.length % 2 === 1) {
            const resting = lowerScoreWins ? out.pop() : out.shift();
            const previousIds = new Set(previousTitle.map((row) => row.id));
            const restSlot = (row, side) => {
              if (row[`team${side}`]) return false;
              const source = row[`team${side}Source`];
              return source ? source.outcome === 'l' && previousIds.has(source.matchupId) : Boolean(row[`team${3 - side}Source`]);
            };
            const later = filled.find((row) => row.round === round + 1 && (restSlot(row, 1) || restSlot(row, 2)));
            if (later) placeTeam(later, restSlot(later, 1) ? 1 : 2, resting);
          }
          const seated = new Set(roundRows.flatMap((row) => [row.team1?.id, row.team2?.id]).filter(Boolean));
          const waiting = out.filter((team) => !seated.has(team.id));
          const open = roundRows
            .filter((row) => !titleIds.has(row.id) && !row.team1 && !row.team2 && !row.team1Source && !row.team2Source)
            .sort((left, right) => String(left.id).localeCompare(String(right.id), undefined, { numeric: true }));
          open.slice(0, Math.floor(waiting.length / 2)).forEach((row, index) => {
            placeTeam(row, 1, waiting[index]);
            placeTeam(row, 2, waiting[waiting.length - 1 - index]);
          });
        }
      }
    }

    // Winners from final scores once the round is decided.
    if (!roundDecided(format, round, lastScoredWeek, finalWeeks)) return;
    roundRows.forEach((row) => {
      if (row.winner || !row.team1 || !row.team2) return;
      const first = toNumber(row.team1Score, null);
      const second = toNumber(row.team2Score, null);
      if (first == null || second == null || first === second) return;
      const firstWins = lowerScoreWins ? first < second : first > second;
      row.winner = firstWins ? row.team1 : row.team2;
      row.loser = firstWins ? row.team2 : row.team1;
      if (row.status === 'live') row.status = null;
    });
  });
  return filled;
}

/** True while a scored playoff round has a game without a Sleeper result. */
export function hasUnrecordedPlayoffResults(snapshot) {
  const format = getFantasyPlayoffFormat(snapshot?.league);
  if (!format) return false;
  const lastScored = toNumber(snapshot.league.settings?.last_scored_leg, 0);
  return [...(snapshot.winnersBracket ?? []), ...(snapshot.losersBracket ?? [])].some((game) => {
    const weeks = getPlayoffRoundWeeks(format, toNumber(game?.r, 0));
    return weeks.length > 0 && weeks.at(-1) <= lastScored && game.w == null;
  });
}

function hasBracketEvidence(bracket) {
  return Array.isArray(bracket) && bracket.some((matchup) => matchup?.t1 != null || matchup?.t2 != null || matchup?.t1_from || matchup?.t2_from);
}

function gamesBack(row, cutRow) {
  if (!cutRow) return null;
  const value = ((cutRow.wins - row.wins) + (row.losses - cutRow.losses)) / 2;
  return value > 0 ? value : 0;
}

/**
 * Whole league playoff picture for one current-season snapshot.
 * `snapshot.matchupsByWeek` carries every regular-season week (finished and
 * future pairings) plus playoff weeks up to the current week.
 * `currentWeek` is the live fantasy week from Sleeper's NFL state.
 */
export function buildFantasyPlayoffPicture(snapshot, { currentWeek = null, finalWeeks = null } = {}) {
  const league = snapshot?.league;
  const format = getFantasyPlayoffFormat(league);
  if (!format) return { phase: 'unsupported', visible: false };

  const identities = buildSeasonParticipantIdentities(snapshot);
  const standings = buildSeasonStandings(snapshot, { historical: true });
  const seededRows = standings.rows;
  const divisions = getActiveDivisionIds(seededRows).length > 0;
  const regularSeasonComplete = standings.throughWeek >= format.regularSeasonWeeks;
  const bracketPublished = hasBracketEvidence(snapshot?.winnersBracket);
  const week = toNumber(currentWeek, null);
  const inPlayoffWeeks = week != null && week >= format.playoffStart;

  let race = null;
  if (regularSeasonComplete) {
    race = new Map(seededRows.map((row) => [row.participantId, finalRaceEntry(row.seed, row, { ...format, divisions })]));
  } else if (standings.throughWeek >= 1) {
    const { games, freeGames } = buildRemainingSchedule(snapshot, {
      fromWeek: standings.throughWeek + 1,
      throughWeek: format.regularSeasonWeeks,
      identities,
    });
    race = buildFantasyPlayoffRace({
      rows: seededRows,
      games,
      freeGames,
      medianWeeks: hasLeagueMedianMatch(league) ? format.regularSeasonWeeks - standings.throughWeek : 0,
      playoffTeams: format.playoffTeams,
      byeCount: format.byeCount,
    });
  }

  const anyMark = Boolean(race && [...race.values()].some((entry) => entry.mark));
  // race: regular season in progress. seeded: seeds final, bracket not yet
  // published. bracket: Sleeper's bracket drives the view.
  const phase = bracketPublished && (regularSeasonComplete || inPlayoffWeeks)
    ? 'bracket'
    : regularSeasonComplete ? 'seeded' : 'race';

  const brackets = phase === 'bracket' ? normalizeSeasonBrackets(snapshot, { guessUnrecorded: false }) : null;
  const lastScoredWeek = toNumber(league?.settings?.last_scored_leg, 0);
  const finalWeekSet = finalWeeks instanceof Set ? finalWeeks : new Set(finalWeeks ?? []);
  const seedById = new Map(seededRows.map((row) => [row.participantId, row.seed]));
  const liveRows = (rows, { lowerScoreWins = false, reseed = false, titleIds = null } = {}) => {
    const cleaned = (rows ?? []).map((row) => cleanBracketRow(row, format, week, lastScoredWeek));
    const filled = fillDecidedBracketRounds(cleaned, {
      format,
      lastScoredWeek,
      finalWeeks: finalWeekSet,
      matchupsByWeek: snapshot?.matchupsByWeek,
      seedOf: (id) => seedById.get(id) ?? null,
      lowerScoreWins,
      reseed,
      titleIds,
    });
    // A slot that just filled may be playing this week.
    return filled.map((row) => cleanBracketRow(row, format, week, lastScoredWeek));
  };
  // Title and placement games feed each other, so they fill together.
  const placementIds = new Set((brackets?.championshipPlacement ?? []).map((row) => row.id));
  const championshipRows = liveRows([...(brackets?.championship ?? []), ...(brackets?.championshipPlacement ?? [])], {
    reseed: format.reseed,
    titleIds: new Set((brackets?.championship ?? []).filter((row) => !row.isBye && row.placement !== 3).map((row) => row.id)),
  });
  const projected = phase === 'bracket' ? [] : buildProjectedBracket(seededRows, format, race);

  const cutRow = seededRows[format.playoffTeams - 1] ?? null;
  const outside = seededRows.slice(format.playoffTeams).map((row) => {
    const entry = race?.get(row.participantId) ?? null;
    const behind = gamesBack(row, cutRow);
    const group = entry?.mark === 'eliminated' ? 'eliminated' : behind != null && behind <= FANTASY_PLAYOFF_BUBBLE_GAMES ? 'bubble' : 'hunt';
    return { ...row, race: entry, gamesBack: behind, group };
  });

  const lockedCount = race ? seededRows.slice(0, format.playoffTeams).filter((row) => race.get(row.participantId)?.lockedSeed === row.seed).length : 0;

  return {
    phase,
    visible: phase === 'bracket' || phase === 'seeded' || anyMark,
    format,
    divisions,
    throughWeek: standings.throughWeek,
    regularSeasonComplete,
    currentWeek: week,
    seeds: seededRows.slice(0, format.playoffTeams).map((row) => ({ ...row, race: race?.get(row.participantId) ?? null })),
    outside,
    race,
    lockedCount,
    projected,
    championship: championshipRows.filter((row) => !placementIds.has(row.id)),
    championshipPlacement: championshipRows.filter((row) => placementIds.has(row.id)),
    consolation: liveRows(brackets?.consolation, { lowerScoreWins: brackets?.losersBracketType === 'toilet-bowl', reseed: format.reseed }),
    hasConsolation: Boolean(brackets?.hasConsolation),
    losersBracketType: brackets?.losersBracketType ?? null,
    leagueMedianEnabled: standings.leagueMedianEnabled,
  };
}
