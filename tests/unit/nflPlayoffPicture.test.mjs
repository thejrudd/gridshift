import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { buildPlayoffPicture, PLAYOFF_MARKS } from '../../src/utils/nflPlayoffPicture.js';

const DIVISIONS = {
  'AFC East': ['BUF', 'MIA', 'NE', 'NYJ'],
  'AFC North': ['BAL', 'CIN', 'CLE', 'PIT'],
  'AFC South': ['HOU', 'IND', 'JAX', 'TEN'],
  'AFC West': ['DEN', 'KC', 'LV', 'LAC'],
  'NFC East': ['DAL', 'NYG', 'PHI', 'WSH'],
  'NFC North': ['CHI', 'DET', 'GB', 'MIN'],
  'NFC South': ['ATL', 'CAR', 'NO', 'TB'],
  'NFC West': ['ARI', 'LAR', 'SF', 'SEA'],
};

const TEAMS = Object.entries(DIVISIONS).flatMap(([division, ids]) => ids.map((id) => ({
  id,
  name: id,
  division,
  conference: division.split(' ')[0],
})));

const publishedSchedule = JSON.parse(readFileSync(new URL('../../public/season-schedule.json', import.meta.url), 'utf8'));
const SCHEDULE_WEEKS = Object.entries(publishedSchedule.weeks)
  .map(([week, games]) => ({ week: Number(week), games }))
  .sort((left, right) => left.week - right.week);

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function strengths(seed) {
  const random = rng(seed);
  return new Map(TEAMS.map((team) => [team.id, random()]));
}

function playGame(game, random, strength) {
  const away = strength.get(game.awayTeam);
  const home = strength.get(game.homeTeam);
  const roll = random();
  if (roll < 0.01) return { ...game, status: 'STATUS_FINAL', awayScore: 20, homeScore: 20 };
  const awayWins = random() < away / (away + home + 0.0001);
  const winnerScore = 17 + Math.floor(random() * 21);
  const loserScore = Math.floor(random() * winnerScore);
  return {
    ...game,
    status: 'STATUS_FINAL',
    awayScore: awayWins ? winnerScore : loserScore,
    homeScore: awayWins ? loserScore : winnerScore,
  };
}

function seasonThrough(throughWeek, seed) {
  const random = rng(seed * 7919);
  const strength = strengths(seed);
  return SCHEDULE_WEEKS.map(({ week, games }) => ({
    week,
    games: games.map((game) => (week <= throughWeek ? playGame(game, random, strength) : { ...game, status: 'scheduled' })),
  }));
}

// Each finish draws its own, often extreme, team strengths so that runs reach
// the edge cases (a leader losing out, a trailer winning out).
function completeSeason(weeks, seed) {
  const random = rng(seed);
  const strength = new Map(TEAMS.map((team) => {
    const roll = random();
    return [team.id, roll < 0.3 ? 0.02 : (roll > 0.7 ? 0.98 : roll)];
  }));
  return weeks.map((week) => ({
    ...week,
    games: week.games.map((game) => (game.status === 'STATUS_FINAL' ? game : playGame(game, random, strength))),
  }));
}

test('seeds four division leaders first and three wild cards per conference', () => {
  const picture = buildPlayoffPicture({ teams: TEAMS, scheduleData: { weeks: seasonThrough(10, 3) } });
  for (const conference of ['AFC', 'NFC']) {
    const { seeds, wildCardGames, bye } = picture.conferences[conference];
    assert.equal(seeds.length, 7);
    assert.equal(new Set(seeds.slice(0, 4).map((row) => row.division)).size, 4);
    assert.equal(bye.seed, 1);
    assert.deepEqual(wildCardGames.map((game) => [game.home.seed, game.away.seed]), [[2, 7], [3, 6], [4, 5]]);
    for (const leader of seeds.slice(0, 4)) {
      const ordered = picture.ordering.division(DIVISIONS[leader.division]);
      assert.equal(ordered[0], leader.teamId);
    }
    for (let index = 5; index < 7; index += 1) {
      assert.ok(seeds[index - 1].winPct >= seeds[index].winPct - 1e-9, 'wild cards ordered by record');
    }
  }
});

test('no marks before any game or when the schedule is incomplete', () => {
  const empty = buildPlayoffPicture({ teams: TEAMS, scheduleData: { weeks: seasonThrough(0, 1) } });
  assert.equal(empty.hasMarks, false);
  assert.equal(empty.completedGames, 0);

  const partialTeams = TEAMS.filter((team) => team.id !== 'BUF');
  const missing = buildPlayoffPicture({ teams: partialTeams, scheduleData: { weeks: seasonThrough(17, 1) } });
  assert.equal(missing.marksSupported, false);
  assert.equal(missing.hasMarks, false);
});

test('a finished season marks every seed as clinched and every other club as eliminated', () => {
  const picture = buildPlayoffPicture({ teams: TEAMS, scheduleData: { weeks: seasonThrough(18, 5) } });
  assert.equal(picture.remainingGames, 0);
  assert.equal(picture.seasonComplete, true);
  for (const conference of ['AFC', 'NFC']) {
    const { seeds, hunt, eliminated } = picture.conferences[conference];
    assert.equal(seeds[0].mark, PLAYOFF_MARKS.topSeed);
    for (const row of seeds.slice(1, 4)) assert.equal(row.mark, PLAYOFF_MARKS.division);
    for (const row of seeds.slice(4)) assert.equal(row.mark, PLAYOFF_MARKS.wildCard);
    assert.equal(hunt.length, 0);
    assert.equal(eliminated.length, 9);
    assert.ok(seeds.every((row) => row.seedLocked));
    assert.equal(picture.conferences[conference].lockedSeeds, 7);
    assert.ok(picture.conferences[conference].wildCardGames.every((game) => game.set));
  }
});

test('two-club division tie goes to the head-to-head winner', () => {
  const teams = TEAMS.filter((team) => team.division === 'AFC East');
  const final = (awayTeam, homeTeam, awayScore, homeScore) => ({ awayTeam, homeTeam, status: 'STATUS_FINAL', awayScore, homeScore });
  const picture = buildPlayoffPicture({
    teams,
    scheduleData: {
      weeks: [
        { week: 1, games: [final('MIA', 'BUF', 10, 3), final('NE', 'NYJ', 3, 10)] },
        { week: 2, games: [final('BUF', 'NE', 30, 0), final('NYJ', 'MIA', 3, 10)] },
        { week: 3, games: [final('BUF', 'NYJ', 30, 0), final('MIA', 'NE', 0, 10)] },
      ],
    },
  });
  // BUF and MIA are 2-1; MIA beat BUF, despite BUF's better point differential.
  assert.deepEqual(picture.ordering.division(['BUF', 'MIA', 'NE', 'NYJ']).slice(0, 2), ['MIA', 'BUF']);
});

// Soundness: from many mid- and late-season states, finish the season many
// ways. A mark must hold in every finished season.
test('clinch and elimination marks hold for every way the season can finish', () => {
  let checkedMarks = 0;
  const kinds = new Map();
  for (const seed of [2, 11, 23, 41, 59]) {
    for (const throughWeek of [12, 14, 15, 16, 17]) {
      const weeks = seasonThrough(throughWeek, seed);
      const now = buildPlayoffPicture({ teams: TEAMS, scheduleData: { weeks } });
      const marked = [...now.statusById.values()].filter((row) => row.mark || row.eliminatedDivision || row.lockedSeed);
      if (!marked.length) continue;
      for (const row of marked.filter((entry) => entry.lockedSeed)) kinds.set('lockedSeed', (kinds.get('lockedSeed') ?? 0) + 1);
      for (const row of marked) kinds.set(row.mark?.id ?? 'divisionOut', (kinds.get(row.mark?.id ?? 'divisionOut') ?? 0) + 1);

      for (let run = 0; run < 60; run += 1) {
        const final = buildPlayoffPicture({ teams: TEAMS, scheduleData: { weeks: completeSeason(weeks, seed * 1000 + throughWeek * 50 + run) } });
        for (const row of marked) {
          const end = final.statusById.get(row.teamId);
          const context = `${row.teamId} seed ${seed} week ${throughWeek} run ${run}`;
          if (row.clinchedTopSeed) assert.equal(end.seed, 1, context);
          if (row.clinchedDivision) assert.ok(end.seed != null && end.seed <= 4, context);
          if (row.clinchedPlayoff) assert.ok(end.seed != null, context);
          if (row.eliminated) assert.equal(end.seed, null, context);
          if (row.lockedSeed) assert.equal(end.seed, row.lockedSeed, `${context} locked seed`);
          if (row.eliminatedDivision) assert.ok(end.seed == null || end.seed > 4, context);
          checkedMarks += 1;
        }
      }
    }
  }
  assert.ok(checkedMarks > 1000, `checked ${checkedMarks} marks`);
  for (const kind of ['topSeed', 'division', 'playoff', 'eliminated', 'lockedSeed']) {
    assert.ok(kinds.get(kind) > 0, `exercised ${kind}: ${JSON.stringify([...kinds])}`);
  }
});

// Final scores through Week 15 of 2026, "away@home away-home" by week. Houston,
// Las Vegas, and the Jets could still finish 8-9 with New England and
// Cleveland, but they lose every tiebreak that finish allows.
const RESULTS_2026_THROUGH_WEEK_15 = JSON.parse(readFileSync(new URL('../fixtures/nflResults2026Week15.json', import.meta.url), 'utf8'));

function weeksFromResults(results) {
  return SCHEDULE_WEEKS.map(({ week, games }) => ({
    week,
    games: games.map((game) => {
      const score = results[week]?.[`${game.awayTeam}@${game.homeTeam}`];
      return score
        ? { ...game, status: 'STATUS_FINAL', awayScore: score[0], homeScore: score[1] }
        : { ...game, status: 'scheduled' };
    }),
  }));
}

function marksById(picture) {
  return Object.fromEntries([...picture.statusById.values()].filter((row) => row.mark).map((row) => [row.teamId, row.mark.code]));
}

test('a club that can only tie for the last wild card and loses the tiebreaks is eliminated', () => {
  const after = buildPlayoffPicture({ teams: TEAMS, scheduleData: { weeks: weeksFromResults(RESULTS_2026_THROUGH_WEEK_15) } });
  // The official marks after New England won on Monday night.
  assert.deepEqual(marksById(after), {
    BUF: 'z', JAX: 'z', HOU: 'e', LV: 'e', NYJ: 'e', BAL: 'e', IND: 'e', TEN: 'e', LAC: 'e', MIA: 'e',
    SF: 'z', CAR: 'z', TB: 'e', DAL: 'e', ATL: 'e', ARI: 'e', NO: 'e', PHI: 'e',
  });

  // Before that game New England could still finish behind them.
  const { 'NE@KC': _mondayNight, ...weekFifteen } = RESULTS_2026_THROUGH_WEEK_15[15];
  const before = marksById(buildPlayoffPicture({
    teams: TEAMS,
    scheduleData: { weeks: weeksFromResults({ ...RESULTS_2026_THROUGH_WEEK_15, 15: weekFifteen }) },
  }));
  assert.equal(before.HOU, undefined);
  assert.equal(before.NYJ, undefined);
});

// Random finishes rarely give a tie for the last wild card, so force one: the
// marked club wins out, every club certain to finish level or ahead loses out,
// and the other games go every way.
test('tiebreak eliminations hold when the season is steered into the tie', () => {
  let tiebreakMarks = 0;
  const check = (weeks, label) => {
    const now = buildPlayoffPicture({ teams: TEAMS, scheduleData: { weeks } });
    const rows = [...now.statusById.values()];
    const left = new Map(TEAMS.map((team) => [team.id, 0]));
    weeks.forEach((week) => week.games.filter((game) => game.status !== 'STATUS_FINAL').forEach((game) => {
      left.set(game.awayTeam, left.get(game.awayTeam) + 1);
      left.set(game.homeTeam, left.get(game.homeTeam) + 1);
    }));
    const floor = (row) => row.wins * 2 + row.ties;
    for (const row of rows.filter((entry) => entry.eliminated)) {
      const conference = row.team.conference;
      const best = floor(row) + left.get(row.teamId) * 2;
      const rivals = rows.filter((other) => other.teamId !== row.teamId && other.team.conference === conference);
      const level = new Set(rivals.filter((other) => floor(other) === best).map((other) => other.teamId));
      const divisions = Map.groupBy(rivals.filter((other) => floor(other) > best), (other) => other.division);
      const wildCardsAhead = [...divisions.values()].reduce((sum, clubs) => sum + clubs.length - 1, 0);
      if (wildCardsAhead >= 3) continue; // Out on record alone.
      tiebreakMarks += 1;
      for (let run = 0; run < 60; run += 1) {
        const random = rng(run * 97 + 13);
        const finished = weeks.map((week) => ({
          ...week,
          games: week.games.map((game) => {
            if (game.status === 'STATUS_FINAL') return game;
            const roll = random();
            let awayWins = roll < 0.5;
            if (level.has(game.awayTeam) !== level.has(game.homeTeam)) awayWins = level.has(game.homeTeam);
            if (game.awayTeam === row.teamId) awayWins = true;
            if (game.homeTeam === row.teamId) awayWins = false;
            const margin = 1 + Math.floor(random() * 40);
            return { ...game, status: 'STATUS_FINAL', awayScore: awayWins ? 10 + margin : 10, homeScore: awayWins ? 10 : 10 + margin };
          }),
        }));
        const final = buildPlayoffPicture({ teams: TEAMS, scheduleData: { weeks: finished } });
        assert.equal(final.statusById.get(row.teamId).seed, null, `${row.teamId} ${label} run ${run}`);
      }
    }
  };
  check(weeksFromResults(RESULTS_2026_THROUGH_WEEK_15), '2026');
  for (let seed = 1; seed <= 20; seed += 1) {
    for (const throughWeek of [14, 15, 16]) check(seasonThrough(throughWeek, seed), `seed ${seed} week ${throughWeek}`);
  }
  assert.ok(tiebreakMarks >= 10, `exercised ${tiebreakMarks} tiebreak eliminations`);
});

test('Detroit clinches in Week 16 of 2026 after Green Bay loses to Chicago because Seattle and Los Angeles play twice', () => {
  const before = marksById(buildPlayoffPicture({
    teams: TEAMS,
    scheduleData: { weeks: weeksFromResults(RESULTS_2026_THROUGH_WEEK_15) },
  }));
  assert.equal(before.DET, undefined);
  assert.equal(before.CHI, undefined);

  const afterPackersLoss = marksById(buildPlayoffPicture({
    teams: TEAMS,
    scheduleData: { weeks: weeksFromResults({ ...RESULTS_2026_THROUGH_WEEK_15, 16: { 'GB@CHI': [19, 21] } }) },
  }));
  assert.equal(afterPackersLoss.CHI, 'x');
  assert.equal(afterPackersLoss.DET, 'x');
  assert.equal(afterPackersLoss.MIN, undefined);
  assert.equal(afterPackersLoss.SEA, undefined);

  // If Green Bay had won instead, Detroit would not have clinched yet.
  const afterPackersWin = marksById(buildPlayoffPicture({
    teams: TEAMS,
    scheduleData: { weeks: weeksFromResults({ ...RESULTS_2026_THROUGH_WEEK_15, 16: { 'GB@CHI': [21, 19] } }) },
  }));
  assert.equal(afterPackersWin.DET, undefined);
});

// Steer remaining games against clubs that clinched via mutual-schedule or
// tiebreak search (the clinched club loses out; rivals win outside games).
test('mutual-schedule and tiebreak clinches hold when the season is steered against the clinched club', () => {
  let searchClinches = 0;
  const check = (weeks, label) => {
    const now = buildPlayoffPicture({ teams: TEAMS, scheduleData: { weeks } });
    const rows = [...now.statusById.values()];
    const left = new Map(TEAMS.map((team) => [team.id, 0]));
    weeks.forEach((week) => week.games.filter((game) => game.status !== 'STATUS_FINAL').forEach((game) => {
      left.set(game.awayTeam, left.get(game.awayTeam) + 1);
      left.set(game.homeTeam, left.get(game.homeTeam) + 1);
    }));
    const floor = (row) => row.wins * 2 + row.ties;
    const ceiling = (row) => floor(row) + left.get(row.teamId) * 2;
    for (const row of rows.filter((entry) => entry.clinchedPlayoff && !entry.clinchedDivision)) {
      const conference = row.team.conference;
      const target = floor(row);
      const rivals = rows.filter((other) => other.teamId !== row.teamId && other.team.conference === conference);
      const divisions = Map.groupBy(rivals.filter((other) => ceiling(other) >= target), (other) => other.division);
      const independentWildCards = [...divisions.values()].reduce((sum, clubs) => sum + clubs.length - 1, 0);
      if (independentWildCards < 3) continue; // Clinched on independent ceilings alone.
      searchClinches += 1;
      const threats = new Set(rivals.filter((other) => ceiling(other) >= target).map((other) => other.teamId));
      for (let run = 0; run < 60; run += 1) {
        const random = rng(run * 131 + 7);
        const finished = weeks.map((week) => ({
          ...week,
          games: week.games.map((game) => {
            if (game.status === 'STATUS_FINAL') return game;
            const roll = random();
            let awayWins = roll < 0.5;
            let tie = roll >= 0.48 && roll < 0.52;
            if (threats.has(game.awayTeam) !== threats.has(game.homeTeam)) {
              awayWins = threats.has(game.awayTeam);
              tie = false;
            }
            if (game.awayTeam === row.teamId) { awayWins = false; tie = false; }
            if (game.homeTeam === row.teamId) { awayWins = true; tie = false; }
            if (tie) return { ...game, status: 'STATUS_FINAL', awayScore: 20, homeScore: 20 };
            const margin = 1 + Math.floor(random() * 40);
            return { ...game, status: 'STATUS_FINAL', awayScore: awayWins ? 10 + margin : 10, homeScore: awayWins ? 10 : 10 + margin };
          }),
        }));
        const final = buildPlayoffPicture({ teams: TEAMS, scheduleData: { weeks: finished } });
        assert.ok(final.statusById.get(row.teamId).seed != null, `${row.teamId} ${label} run ${run}`);
      }
    }
  };
  check(weeksFromResults({ ...RESULTS_2026_THROUGH_WEEK_15, 16: { 'GB@CHI': [19, 21] } }), '2026-w16');
  for (let seed = 1; seed <= 20; seed += 1) {
    for (const throughWeek of [14, 15, 16]) check(seasonThrough(throughWeek, seed), `seed ${seed} week ${throughWeek}`);
  }
  assert.ok(searchClinches >= 5, `exercised ${searchClinches} mutual-schedule/tiebreak clinches`);
});
