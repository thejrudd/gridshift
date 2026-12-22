import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bracketSeedOrder,
  buildFantasyPlayoffPicture,
  buildFantasyPlayoffRace,
  buildProjectedBracket,
  fillDecidedBracketRounds,
  hasUnrecordedPlayoffResults,
  getFantasyPlayoffFormat,
  getPlayoffRoundWeeks,
} from '../../src/utils/fantasyPlayoffPicture.js';
import { assignFantasyPlayoffSeeds } from '../../src/utils/fantasyPlayoffSeeds.js';

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

// Round-robin style schedule: each week pairs every team once.
function makeSchedule(teamCount, weeks, random) {
  const schedule = [];
  for (let week = 1; week <= weeks; week += 1) {
    const ids = Array.from({ length: teamCount }, (_, index) => index);
    for (let index = ids.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(random() * (index + 1));
      [ids[index], ids[swap]] = [ids[swap], ids[index]];
    }
    const games = [];
    for (let index = 0; index < ids.length; index += 2) games.push([ids[index], ids[index + 1]]);
    schedule.push(games);
  }
  return schedule;
}

function playGame(random) {
  const roll = random();
  if (roll < 0.03) return 'T';
  return roll < 0.515 ? 'L' : 'W';
}

function blankRows(teamCount, divisionCount) {
  return Array.from({ length: teamCount }, (_, index) => ({
    participantId: `t${index}`,
    rosterId: String(index + 1),
    teamName: `Team ${index}`,
    managerName: `Manager ${index}`,
    division: divisionCount ? String((index % divisionCount) + 1) : null,
    wins: 0,
    losses: 0,
    ties: 0,
    pointsFor: 0,
  }));
}

function apply(rows, [left, right], outcome, random) {
  const a = rows[left];
  const b = rows[right];
  if (outcome === 'T') { a.ties += 1; b.ties += 1; } else if (outcome === 'W') { a.wins += 1; b.losses += 1; } else { a.losses += 1; b.wins += 1; }
  a.pointsFor += 80 + random() * 80;
  b.pointsFor += 80 + random() * 80;
}

function applyMedian(rows, random) {
  rows.forEach((row) => {
    const roll = random();
    if (roll < 0.5) row.wins += 1; else row.losses += 1;
  });
}

test('bracket seed order follows the standard layout', () => {
  assert.deepEqual(bracketSeedOrder(4), [1, 4, 2, 3]);
  assert.deepEqual(bracketSeedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
});

test('division winners take the top seeds', () => {
  const rows = [
    { participantId: 'a', teamName: 'A', division: '1', wins: 12, losses: 2, ties: 0, pointsFor: 1853 },
    { participantId: 'b', teamName: 'B', division: '1', wins: 10, losses: 4, ties: 0, pointsFor: 1814 },
    { participantId: 'c', teamName: 'C', division: '2', wins: 9, losses: 5, ties: 0, pointsFor: 1874 },
    { participantId: 'd', teamName: 'D', division: '2', wins: 9, losses: 5, ties: 0, pointsFor: 1758 },
  ];
  assert.deepEqual(assignFantasyPlayoffSeeds(rows).map((row) => row.participantId), ['a', 'c', 'b', 'd']);
  const noDivisions = rows.map((row) => ({ ...row, division: null }));
  assert.deepEqual(assignFantasyPlayoffSeeds(noDivisions).map((row) => row.participantId), ['a', 'b', 'c', 'd']);
});

test('format reads Sleeper bracket settings', () => {
  const format = getFantasyPlayoffFormat({ season: '2025', total_rosters: 12, settings: { playoff_teams: 6, playoff_week_start: 15, playoff_round_type: 1 } });
  assert.equal(format.byeCount, 2);
  assert.equal(format.rounds, 3);
  assert.deepEqual(format.roundStartWeeks, [15, 16, 17]);
  assert.equal(format.lastPlayoffWeek, 18);
});

test('projected 6-team bracket gives byes to seeds 1 and 2', () => {
  const rows = assignFantasyPlayoffSeeds(blankRows(10, 0).map((row, index) => ({ ...row, wins: 10 - index })));
  const format = getFantasyPlayoffFormat({ season: '2025', total_rosters: 10, settings: { playoff_teams: 6, playoff_week_start: 15 } });
  const bracket = buildProjectedBracket(rows, format, null);
  const firstRound = bracket.filter((row) => row.round === 1);
  assert.deepEqual(firstRound.filter((row) => row.isBye).map((row) => row.team1Seed).sort(), [1, 2]);
  assert.deepEqual(firstRound.filter((row) => !row.isBye).map((row) => [row.team1Seed, row.team2Seed]).sort(), [[3, 6], [4, 5]]);
  assert.equal(bracket.filter((row) => row.round === 3).length, 1);
});

// The core guarantee: a mark never turns out wrong.
test('marks and seed locks hold in every played-out season', () => {
  const random = rng(20261215);
  let checked = 0;
  let marked = 0;
  for (let league = 0; league < 60; league += 1) {
    const teamCount = [8, 10, 12, 14][league % 4];
    const divisionCount = [0, 2, 0, 3][league % 4] && teamCount % ([0, 2, 0, 3][league % 4] || 1) === 0 ? [0, 2, 0, 3][league % 4] : 0;
    const weeks = 14;
    const playoffTeams = [4, 5, 6, 7, 8][(league >> 2) % 5];
    const byeCount = 2 ** Math.ceil(Math.log2(playoffTeams)) - playoffTeams;
    const median = league % 5 === 0;
    const schedule = makeSchedule(teamCount, weeks, random);
    for (const cut of [8, 10, 11, 12, 13]) {
      const rows = blankRows(teamCount, divisionCount);
      for (let week = 0; week < cut; week += 1) {
        schedule[week].forEach((pair) => apply(rows, pair, playGame(random), random));
        if (median) applyMedian(rows, random);
      }
      const games = schedule.slice(cut).flatMap((weekGames, offset) => weekGames.map(([left, right]) => ({ week: cut + offset + 1, left: `t${left}`, right: `t${right}` })));
      const race = buildFantasyPlayoffRace({ rows, games, medianWeeks: median ? weeks - cut : 0, playoffTeams, byeCount });
      assert.ok(race, 'race builds for equal schedules');
      for (let finish = 0; finish < 25; finish += 1) {
        const final = rows.map((row) => ({ ...row }));
        for (let week = cut; week < weeks; week += 1) {
          schedule[week].forEach((pair) => apply(final, pair, playGame(random), random));
          if (median) applyMedian(final, random);
        }
        assignFantasyPlayoffSeeds(final).forEach((row) => {
          const entry = race.get(row.participantId);
          checked += 1;
          assert.ok(row.seed >= entry.bestSeed && row.seed <= entry.worstSeed, `seed ${row.seed} outside ${entry.bestSeed}-${entry.worstSeed}`);
          if (entry.mark) marked += 1;
          if (entry.mark === 'eliminated') assert.ok(row.seed > playoffTeams);
          if (entry.mark === 'berth' || entry.mark === 'division') assert.ok(row.seed <= playoffTeams);
          if (entry.mark === 'bye') assert.ok(row.seed <= byeCount);
          if (entry.clinchedDivision) assert.ok(row.divisionWinner);
          if (entry.lockedSeed != null) assert.equal(row.seed, entry.lockedSeed);
        });
      }
    }
  }
  assert.ok(checked > 10000);
  assert.ok(marked > 0, 'some marks appear');
});

function sleeperSnapshot({ teamCount = 10, weeks = 14, played = 13, playoffTeams = 6, random = rng(7) }) {
  const schedule = makeSchedule(teamCount, weeks, random);
  const matchupsByWeek = {};
  schedule.forEach((games, index) => {
    const week = index + 1;
    matchupsByWeek[week] = games.flatMap(([left, right], matchup) => {
      const finished = week <= played;
      return [
        { roster_id: left + 1, matchup_id: matchup + 1, points: finished ? 100 + left * 3 : 0 },
        { roster_id: right + 1, matchup_id: matchup + 1, points: finished ? 100 + right * 3 : 0 },
      ];
    });
  });
  return {
    season: '2026',
    completed: false,
    league: { season: '2026', total_rosters: teamCount, settings: { playoff_teams: playoffTeams, playoff_week_start: weeks + 1, last_scored_leg: played } },
    rosters: Array.from({ length: teamCount }, (_, index) => ({ roster_id: index + 1, owner_id: `u${index}`, settings: {} })),
    users: Array.from({ length: teamCount }, (_, index) => ({ user_id: `u${index}`, display_name: `Manager ${index}`, metadata: { team_name: `Team ${index}` } })),
    matchupsByWeek,
    winnersBracket: [],
    losersBracket: [],
  };
}

test('picture stays hidden before any mark and shows once one appears', () => {
  const early = buildFantasyPlayoffPicture(sleeperSnapshot({ played: 2 }), { currentWeek: 3 });
  assert.equal(early.phase, 'race');
  assert.equal(early.visible, false);
  // Higher roster ids always score more, so the order is fixed and late in
  // the season the top and bottom teams are decided.
  const late = buildFantasyPlayoffPicture(sleeperSnapshot({ played: 13 }), { currentWeek: 14 });
  assert.equal(late.phase, 'race');
  assert.equal(late.visible, true);
  assert.equal(late.seeds.length, 6);
  assert.ok(late.projected.length > 0);
});

test('picture is seeded after the regular season and shows every seed locked', () => {
  const picture = buildFantasyPlayoffPicture(sleeperSnapshot({ played: 14 }), { currentWeek: 15 });
  assert.equal(picture.phase, 'seeded');
  assert.equal(picture.visible, true);
  assert.equal(picture.lockedCount, 6);
  assert.ok(picture.projected.filter((row) => row.round === 1 && !row.isBye).every((row) => row.status === 'set'));
});

test('unequal schedules give no marks', () => {
  const rows = blankRows(4, 0);
  rows[0].wins = 3;
  const race = buildFantasyPlayoffRace({ rows, games: [], playoffTeams: 2 });
  assert.equal(race, null);
});

// Every Sleeper playoff option: 4-8 teams, the three round types, re-seed,
// and both lower-bracket types. Pairings match completed Sleeper brackets.
function seededRows(count) {
  return assignFantasyPlayoffSeeds(blankRows(count, 0).map((row, index) => ({ ...row, wins: 20 - index })));
}

function firstRound(teams, league = {}) {
  const format = getFantasyPlayoffFormat({ season: '2025', total_rosters: 12, settings: { playoff_teams: teams, playoff_week_start: 15, ...league } });
  const bracket = buildProjectedBracket(seededRows(12), format, null);
  return {
    format,
    bracket,
    byes: bracket.filter((row) => row.round === 1 && row.isBye).map((row) => row.team1Seed).sort((a, b) => a - b),
    games: bracket.filter((row) => row.round === 1 && !row.isBye).map((row) => [row.team1Seed, row.team2Seed]).sort((a, b) => a[0] - b[0]),
  };
}

test('every playoff team count gets Sleeper byes and first-round games', () => {
  assert.deepEqual(firstRound(4), { ...firstRound(4), byes: [], games: [[1, 4], [2, 3]] });
  assert.deepEqual(firstRound(5).byes, [1, 2, 3]);
  assert.deepEqual(firstRound(5).games, [[4, 5]]);
  assert.deepEqual(firstRound(6).byes, [1, 2]);
  assert.deepEqual(firstRound(6).games, [[3, 6], [4, 5]]);
  assert.deepEqual(firstRound(7).byes, [1]);
  assert.deepEqual(firstRound(7).games, [[2, 7], [3, 6], [4, 5]]);
  assert.deepEqual(firstRound(8).byes, []);
  assert.deepEqual(firstRound(8).games, [[1, 8], [2, 7], [3, 6], [4, 5]]);
  // 5 teams: seed 1 meets the 4/5 winner; 2 and 3 meet (as Sleeper does).
  const five = firstRound(5).bracket.filter((row) => row.round === 2);
  assert.ok(five.some((row) => row.team1Seed === 2 && row.team2Seed === 3));
  assert.ok(five.some((row) => row.team1Seed === 1 && row.team2 == null));
});

test('round types set the weeks of every round', () => {
  const weeks = (roundType, teams = 6) => {
    const format = getFantasyPlayoffFormat({ season: '2025', total_rosters: 12, settings: { playoff_teams: teams, playoff_week_start: 14, playoff_round_type: roundType } });
    return Array.from({ length: format.rounds }, (_, index) => getPlayoffRoundWeeks(format, index + 1));
  };
  assert.deepEqual(weeks(0), [[14], [15], [16]]);
  assert.deepEqual(weeks(1), [[14], [15], [16, 17]]);
  assert.deepEqual(weeks(2, 4), [[14, 15], [16, 17]]);
  const { bracket } = firstRound(6, { playoff_round_type: 1 });
  assert.deepEqual(bracket.find((row) => row.round === 3).weeks, [17, 18]);
});

test('re-seed leaves later opponents open and draws no fixed path', () => {
  const { bracket, format } = firstRound(6, { playoff_seed_type: 1 });
  assert.equal(format.reseed, true);
  const second = bracket.filter((row) => row.round === 2);
  assert.ok(second.every((row) => row.team1Source == null && row.team2Source == null));
  assert.deepEqual(second.map((row) => row.team1Seed).sort(), [1, 2]);
  assert.ok(second.every((row) => row.team2 == null && row.pendingLabel === 'Re-seeded'));
  const fixed = firstRound(6).bracket.filter((row) => row.round === 2);
  assert.ok(fixed.every((row) => row.team2Source?.matchupId));
});

test('lower bracket type comes from playoff_type', () => {
  assert.equal(firstRound(6, { playoff_type: 0 }).format.lowerBracket, 'toilet-bowl');
  assert.equal(firstRound(6, { playoff_type: 1 }).format.lowerBracket, 'consolation');
});

test('a two-week round adds both weeks and stays live through the second', () => {
  const base = sleeperSnapshot({ teamCount: 4, weeks: 14, played: 14, playoffTeams: 4 });
  base.league.settings.playoff_round_type = 2;
  base.league.settings.last_scored_leg = 15;
  // Round 1 is weeks 15-16. Roster 1 wins week 15 big, roster 4 wins week 16 small.
  base.matchupsByWeek[15] = [
    { roster_id: 1, matchup_id: 1, points: 150 }, { roster_id: 4, matchup_id: 1, points: 100 },
    { roster_id: 2, matchup_id: 2, points: 120 }, { roster_id: 3, matchup_id: 2, points: 110 },
  ];
  base.matchupsByWeek[16] = [
    { roster_id: 1, matchup_id: 1, points: 90 }, { roster_id: 4, matchup_id: 1, points: 110 },
    { roster_id: 2, matchup_id: 2, points: 60 }, { roster_id: 3, matchup_id: 2, points: 75 },
  ];
  base.winnersBracket = [
    { r: 1, m: 1, t1: 4, t2: 1, w: null, l: null },
    { r: 1, m: 2, t1: 3, t2: 2, w: null, l: null },
    { r: 2, m: 3, t1_from: { w: 1 }, t2_from: { w: 2 }, w: null, l: null, p: 1 },
  ];
  const picture = buildFantasyPlayoffPicture(base, { currentWeek: 16 });
  assert.equal(picture.phase, 'bracket');
  const game = picture.championship.find((row) => row.id === '1');
  const scoreOf = (rosterId) => (String(game.team1.rosterId) === String(rosterId) ? game.team1Score : game.team2Score);
  assert.equal(scoreOf(1), 240);
  assert.equal(scoreOf(4), 210);
  assert.equal(game.status, 'live');
  assert.deepEqual(game.weeks, [15, 16]);
  // The final has not been played: no scores borrowed from other weeks.
  const final = picture.championship.find((row) => row.id === '3');
  assert.equal(final.team1Score, null);
  assert.equal(final.status, undefined);
});

// Shapes copied from completed and in-progress Sleeper re-seed brackets
// (roster ids only).
function reseedSnapshot(winnersBracket, playoffTeams, lastScored) {
  const snapshot = sleeperSnapshot({ teamCount: 10, weeks: 14, played: 14, playoffTeams });
  snapshot.league.settings.playoff_seed_type = 1;
  snapshot.league.settings.last_scored_leg = lastScored;
  snapshot.winnersBracket = winnersBracket;
  return snapshot;
}

test('re-seeded brackets keep round 1 and leave placement games out', () => {
  const finished = reseedSnapshot([
    { r: 1, m: 1, t1: 3, t2: 8, w: 3, l: 8 }, { r: 1, m: 2, t1: 5, t2: 6, w: 6, l: 5 },
    { r: 1, m: 3, t1: 7, t2: 1, w: 1, l: 7 }, { r: 1, m: 4, t1: 2, t2: 10, w: 2, l: 10 },
    { r: 2, m: 5, t1: 3, t2: 1, w: 3, l: 1 }, { r: 2, m: 6, t1: 2, t2: 6, w: 6, l: 2 },
    { r: 2, m: 7, t1: 7, t2: 8, w: 7, l: 8 }, { r: 2, m: 8, t1: 5, t2: 10, w: 10, l: 5 },
    { r: 3, m: 9, t1: 3, t2: 6, t1_from: { w: 5 }, t2_from: { w: 6 }, w: 3, l: 6, p: 1 },
    { r: 3, m: 10, t1: 1, t2: 2, t1_from: { l: 5 }, t2_from: { l: 6 }, w: 1, l: 2, p: 3 },
    { r: 3, m: 11, t1: 7, t2: 10, t1_from: { w: 7 }, t2_from: { w: 8 }, w: 7, l: 10, p: 5 },
  ], 8, 17);
  const picture = buildFantasyPlayoffPicture(finished, { currentWeek: 18 });
  const ids = picture.championship.map((row) => row.id).sort((a, b) => Number(a) - Number(b));
  assert.deepEqual(ids, ['1', '2', '3', '4', '5', '6', '9', '10']);

  // Week 16 of a 6-team re-seed: round 2 knows only the bye teams.
  const pending = reseedSnapshot([
    { r: 1, m: 1, t1: 3, t2: 1, w: 3, l: 1 }, { r: 1, m: 2, t1: 7, t2: 2, w: 7, l: 2 },
    { r: 2, m: 3, t1: 6, t2: null }, { r: 2, m: 4, t1: 4, t2: null },
    { r: 2, m: 5, t1: null, t2: null, p: 5 },
    { r: 3, m: 6, t1_from: { w: 3 }, t2_from: { w: 4 }, p: 1 },
    { r: 3, m: 7, t1_from: { l: 3 }, t2_from: { l: 4 }, p: 3 },
  ], 6, 15);
  const live = buildFantasyPlayoffPicture(pending, { currentWeek: 16 });
  const rounds = live.championship.reduce((map, row) => map.set(row.round, (map.get(row.round) ?? 0) + 1), new Map());
  assert.equal(rounds.get(1), 4, 'two games and two byes');
  assert.equal(live.championship.filter((row) => row.isBye).length, 2);
  assert.ok(!live.championship.some((row) => row.id === '5'), 'the 5th-place game is not on the title path');
  assert.deepEqual(live.championshipPlacement.map((row) => row.id), ['5'], 'it shows as a placement game');
});

// Decided rounds fill the bracket before Sleeper records them.
function fillTeam(id, seed) {
  return { id: `p${id}`, rosterId: String(id), teamName: `Team ${id}`, seed };
}
function fillRow(id, round, team1, team2, extra = {}) {
  return {
    id, round, week: null, placement: null,
    team1, team2, team1Seed: team1?.seed ?? null, team2Seed: team2?.seed ?? null,
    team1Score: null, team2Score: null, winner: null, loser: null,
    team1Source: null, team2Source: null, ...extra,
  };
}
function fillOptions(format, matchupsByWeek, extra = {}) {
  const seeds = new Map(Array.from({ length: 12 }, (_, index) => [`p${index + 1}`, index + 1]));
  return { format, matchupsByWeek, seedOf: (id) => seeds.get(id) ?? null, lastScoredWeek: 14, ...extra };
}

test('a decided round moves its winners on before Sleeper records them', () => {
  const format = getFantasyPlayoffFormat({ settings: { playoff_teams: 4, playoff_week_start: 15 } });
  const [t1, t2, t3, t4] = [1, 2, 3, 4].map((id) => fillTeam(id, id));
  const rows = [
    { ...fillRow('1', 1, t1, t4), week: 15, team1Score: 120, team2Score: 101 },
    { ...fillRow('2', 1, t2, t3), week: 15, team1Score: 98, team2Score: 99.5 },
    fillRow('3', 2, null, null, { team1Source: { matchupId: '1', outcome: 'w' }, team2Source: { matchupId: '2', outcome: 'w' } }),
    fillRow('4', 2, null, null, { placement: 3, team1Source: { matchupId: '1', outcome: 'l' }, team2Source: { matchupId: '2', outcome: 'l' } }),
  ];
  const matchupsByWeek = { 16: [{ roster_id: 1, points: 40.5 }, { roster_id: 3, points: 12 }] };

  const open = fillDecidedBracketRounds(rows, fillOptions(format, matchupsByWeek));
  assert.equal(open[0].winner, null, 'week 15 is not final yet');
  assert.equal(open[2].team1, null);

  const filled = fillDecidedBracketRounds(rows, fillOptions(format, matchupsByWeek, { finalWeeks: new Set([15]) }));
  assert.equal(filled[0].winner.id, 'p1');
  assert.equal(filled[1].winner.id, 'p3');
  assert.deepEqual([filled[2].team1.id, filled[2].team2.id], ['p1', 'p3']);
  assert.deepEqual([filled[2].team1Seed, filled[2].team2Seed], [1, 3]);
  assert.deepEqual([filled[2].team1Score, filled[2].team2Score], [40.5, 12]);
  assert.deepEqual([filled[3].team1.id, filled[3].team2.id], ['p4', 'p2']);
  assert.equal(filled[2].winner, null, 'the final is not decided');
  assert.equal(rows[2].team1, null, 'input rows are not changed');
});

test('a tied or unscored decided game waits for Sleeper', () => {
  const format = getFantasyPlayoffFormat({ settings: { playoff_teams: 4, playoff_week_start: 15 } });
  const [t1, t2, t3, t4] = [1, 2, 3, 4].map((id) => fillTeam(id, id));
  const rows = [
    { ...fillRow('1', 1, t1, t4), week: 15, team1Score: 100, team2Score: 100 },
    { ...fillRow('2', 1, t2, t3), week: 15 },
  ];
  const filled = fillDecidedBracketRounds(rows, fillOptions(format, {}, { finalWeeks: new Set([15]) }));
  assert.equal(filled[0].winner, null);
  assert.equal(filled[1].winner, null);
});

test('a Toilet Bowl game is won by the lower score, as Sleeper records it', () => {
  const format = getFantasyPlayoffFormat({ settings: { playoff_teams: 4, playoff_week_start: 15 } });
  const rows = [{ ...fillRow('1', 1, fillTeam(7, 7), fillTeam(10, 10)), week: 15, team1Score: 121, team2Score: 84.6 }];
  const filled = fillDecidedBracketRounds(rows, fillOptions(format, {}, { finalWeeks: new Set([15]), lowerScoreWins: true }));
  assert.equal(filled[0].winner.id, 'p10');
  assert.equal(filled[0].loser.id, 'p7');
});

test('a two-week round is decided only after its second week', () => {
  const format = getFantasyPlayoffFormat({ settings: { playoff_teams: 4, playoff_week_start: 15, playoff_round_type: 2 } });
  const rows = [{ ...fillRow('1', 1, fillTeam(1, 1), fillTeam(4, 4)), week: 15, team1Score: 200, team2Score: 180 }];
  const firstWeek = fillDecidedBracketRounds(rows, fillOptions(format, {}, { finalWeeks: new Set([15]) }));
  assert.equal(firstWeek[0].winner, null);
  const bothWeeks = fillDecidedBracketRounds(rows, fillOptions(format, {}, { finalWeeks: new Set([15, 16]) }));
  assert.equal(bothWeeks[0].winner.id, 'p1');
});

test('a re-seed round fills best seed against worst once the round before it is decided', () => {
  const format = getFantasyPlayoffFormat({ settings: { playoff_teams: 6, playoff_week_start: 15, playoff_seed_type: 1 } });
  const team = (id) => fillTeam(id, id);
  const rows = [
    { ...fillRow('bye:1', 1, team(1), null), isBye: true, winner: team(1) },
    { ...fillRow('bye:2', 1, team(2), null), isBye: true, winner: team(2) },
    { ...fillRow('1', 1, team(3), team(6)), week: 15, team1Score: 90, team2Score: 110 },
    { ...fillRow('2', 1, team(4), team(5)), week: 15, team1Score: 130, team2Score: 100 },
    fillRow('3', 2, null, null),
    fillRow('4', 2, null, null),
  ];
  const filled = fillDecidedBracketRounds(rows, fillOptions(format, {}, { finalWeeks: new Set([15]), reseed: true }));
  const pairs = filled.filter((row) => row.round === 2).map((row) => [row.team1?.id, row.team2?.id]);
  // Alive after round 1: seeds 1, 2, 4, and 6. Seed 1 meets seed 6.
  assert.deepEqual(pairs, [['p1', 'p6'], ['p2', 'p4']]);
});

// Sleeper's published shape for a re-seeded lower bracket: round 2 has no
// teams and no links; only the finals name the games before them.
function reseedLowerBracket(teams, { oddRestSource = undefined } = {}) {
  const seeds = Array.from({ length: teams }, (_, index) => index + 8);
  const team = (seed) => fillTeam(seed, seed);
  const row = (id, round, one = null, two = null, extra = {}) => fillRow(String(id), round, one, two, extra);
  const link = (outcome, id) => ({ matchupId: String(id), outcome });
  if (teams === 8) {
    return [
      row(1, 1, team(seeds[0]), team(seeds[7])), row(2, 1, team(seeds[3]), team(seeds[4])),
      row(3, 1, team(seeds[2]), team(seeds[5])), row(4, 1, team(seeds[1]), team(seeds[6])),
      row(5, 2), row(6, 2), row(7, 2), row(8, 2),
      row(9, 3, null, null, { placement: 8, bracketPlacement: 1, team1Source: link('w', 5), team2Source: link('w', 6) }),
      row(10, 3, null, null, { placement: 10, bracketPlacement: 3, team1Source: link('l', 5), team2Source: link('l', 6) }),
      row(11, 3, null, null, { placement: 12, bracketPlacement: 5, team1Source: link('w', 7), team2Source: link('w', 8) }),
      row(12, 3, null, null, { placement: 14, bracketPlacement: 7, team1Source: link('l', 7), team2Source: link('l', 8) }),
    ];
  }
  return [
    { ...row('bye:4', 1, team(8)), isBye: true, winner: team(8) },
    row(1, 1, team(11), team(12)), row(2, 1, team(9), team(14)), row(3, 1, team(10), team(13)),
    row(4, 2, team(8)), row(5, 2), row(6, 2),
    row(7, 3, null, null, { placement: 8, bracketPlacement: 1, team1Source: link('w', 4), team2Source: link('w', 5) }),
    row(8, 3, null, null, { placement: 10, bracketPlacement: 3, team1Source: link('l', 4), team2Source: link('l', 5) }),
    row(9, 3, null, null, { placement: 12, bracketPlacement: 5, team1Source: oddRestSource ?? null, team2Source: link('w', 6) }),
  ];
}
function playLower(rows, winners, options = {}) {
  const scored = rows.map((row) => (row.round === 1 && !row.isBye
    ? { ...row, week: 15, team1Score: winners.includes(row.team1.seed) ? 150 : 90, team2Score: winners.includes(row.team2.seed) ? 150 : 90 }
    : row));
  const format = getFantasyPlayoffFormat({ settings: { playoff_teams: 7, playoff_week_start: 15, playoff_seed_type: 1, playoff_type: 1 } });
  const filled = fillDecidedBracketRounds(scored, {
    format, seedOf: (id) => Number(id.slice(1)), lastScoredWeek: 14, matchupsByWeek: {}, reseed: true, ...options,
  });
  return Object.fromEntries(filled.filter((row) => row.round > 1).map((row) => [row.id, [row.team1?.seed ?? null, row.team2?.seed ?? null]]));
}

test('a re-seeded consolation bracket fills round 2 once the NFL games are final', () => {
  const rows = reseedLowerBracket(8);
  const winners = [8, 14, 10, 11];
  assert.deepEqual(playLower(rows, winners)['5'], [null, null], 'week 15 is not final yet');
  const filled = playLower(rows, winners, { finalWeeks: new Set([15]) });
  assert.deepEqual([filled['5'], filled['6']], [[8, 14], [10, 11]], 'winners: best seed against worst');
  assert.deepEqual([filled['7'], filled['8']], [[9, 15], [12, 13]], 'losers play the placement games the same way');
  assert.deepEqual(filled['9'], [null, null], 'the final waits for round 2');
});

test('a stat correction changes a filled consolation round until Sleeper records it', () => {
  const rows = reseedLowerBracket(8);
  const corrected = playLower(rows, [15, 14, 10, 11], { finalWeeks: new Set([15]) });
  assert.deepEqual([corrected['5'], corrected['6']], [[10, 15], [11, 14]]);
  const snapshot = (w) => ({
    league: { settings: { playoff_teams: 7, playoff_week_start: 15, last_scored_leg: 15 } },
    winnersBracket: [],
    losersBracket: [{ r: 1, m: 1, t1: 1, t2: 2, w }, { r: 2, m: 2, t1: null, t2: null, w: null }],
  });
  assert.equal(hasUnrecordedPlayoffResults(snapshot(null)), true, 'keep checking the scored week');
  assert.equal(hasUnrecordedPlayoffResults(snapshot(1)), false, 'stop once Sleeper records it');
});

test('with an odd number of losers the best seed rests until the later placement game', () => {
  const winners = [12, 14, 13];
  for (const oddRestSource of [undefined, { matchupId: '1', outcome: 'l' }]) {
    const filled = playLower(reseedLowerBracket(7, { oddRestSource }), winners, { finalWeeks: new Set([15]) });
    assert.deepEqual([filled['4'], filled['5']], [[8, 14], [12, 13]]);
    assert.deepEqual(filled['6'], [10, 11]);
    assert.deepEqual(filled['9'], [9, null]);
  }
});

test('a partly recorded round never seats a team twice', () => {
  const rows = reseedLowerBracket(8).map((row) => (row.id === '7'
    ? { ...row, team1: fillTeam(12, 12), team2: fillTeam(13, 13), team1Seed: 12, team2Seed: 13 } : row));
  const filled = playLower(rows, [8, 14, 10, 11], { finalWeeks: new Set([15]) });
  assert.deepEqual([filled['7'], filled['8']], [[12, 13], [9, 15]]);
});

// Sleeper's championship bracket for each playoff size. Re-seed leagues get
// no links between rounds, except into the last one.
function sleeperBracket(size, reseed) {
  const game = (r, m, t1, t2, extra = {}) => ({ r, m, t1, t2, w: null, l: null, ...extra });
  const link = (t1, t2) => ({ t1_from: t1, t2_from: t2 });
  const feed = (t1, t2) => (reseed ? {} : link(t1, t2));
  const bye = (t2) => (reseed ? {} : { t2_from: t2 });
  const open = (r, m, extra) => game(r, m, null, null, extra);
  if (size === 4) return [game(1, 1, 1, 4), game(1, 2, 2, 3), open(2, 3, { p: 1, ...link({ w: 1 }, { w: 2 }) }), open(2, 4, { p: 3, ...link({ l: 1 }, { l: 2 }) })];
  if (size === 5) return [game(1, 1, 4, 5), game(2, 2, 1, null, bye({ w: 1 })), game(2, 3, 2, 3), open(3, 4, { p: 1, ...link({ w: 2 }, { w: 3 }) }), open(3, 5, { p: 3, ...link({ l: 2 }, { l: 3 }) })];
  if (size === 6) return [game(1, 1, 4, 5), game(1, 2, 3, 6), game(2, 3, 1, null, bye({ w: 1 })), game(2, 4, 2, null, bye({ w: 2 })), open(2, 5, { p: 5, ...feed({ l: 1 }, { l: 2 }) }), open(3, 6, { p: 1, ...link({ w: 3 }, { w: 4 }) }), open(3, 7, { p: 3, ...link({ l: 3 }, { l: 4 }) })];
  if (size === 7) return [game(1, 1, 4, 5), game(1, 2, 2, 7), game(1, 3, 3, 6), game(2, 4, 1, null, bye({ w: 1 })), open(2, 5, feed({ w: 2 }, { w: 3 })), open(2, 6, feed({ l: 2 }, { l: 3 })), open(3, 7, { p: 1, ...link({ w: 4 }, { w: 5 }) }), open(3, 8, { p: 3, ...link({ l: 4 }, { l: 5 }) }), open(3, 9, { p: 5, ...link({ l: 1 }, { w: 6 }) })];
  return [game(1, 1, 1, 8), game(1, 2, 4, 5), game(1, 3, 2, 7), game(1, 4, 3, 6), open(2, 5, feed({ w: 1 }, { w: 2 })), open(2, 6, feed({ w: 3 }, { w: 4 })), open(2, 7, feed({ l: 1 }, { l: 2 })), open(2, 8, feed({ l: 3 }, { l: 4 })), open(3, 9, { p: 1, ...link({ w: 5 }, { w: 6 }) }), open(3, 10, { p: 3, ...link({ l: 5 }, { l: 6 }) }), open(3, 11, { p: 5, ...link({ w: 7 }, { w: 8 }) }), open(3, 12, { p: 7, ...link({ l: 7 }, { l: 8 }) })];
}

test('every playoff size, round length, and seeding type shows and fills every game', () => {
  const random = rng(11);
  for (const size of [4, 5, 6, 7, 8]) for (const roundType of [0, 1, 2]) for (const seedType of [0, 1]) {
    const label = `${size} teams, round type ${roundType}, seed type ${seedType}`;
    const teams = Array.from({ length: 12 }, (_, index) => index + 1);
    const week = (score) => teams.map((id) => ({ roster_id: id, matchup_id: Math.min(id, 13 - id), points: score(id) }));
    const bracket = sleeperBracket(size, seedType === 1);
    const matchupsByWeek = {};
    // Team 1 always scores most in the regular season, so seeds equal ids.
    for (let entry = 1; entry <= 14; entry += 1) matchupsByWeek[entry] = week((id) => 200 - id);
    for (let entry = 15; entry <= 20; entry += 1) matchupsByWeek[entry] = week(() => Math.round((80 + random() * 80) * 100) / 100);
    const snapshot = {
      season: '2026',
      league: { total_rosters: 12, settings: { playoff_week_start: 15, playoff_teams: size, playoff_round_type: roundType, playoff_seed_type: seedType, last_scored_leg: 20 } },
      rosters: teams.map((id) => ({ roster_id: id, owner_id: `u${id}`, settings: {} })),
      users: teams.map((id) => ({ user_id: `u${id}`, display_name: `Team ${id}` })),
      matchupsByWeek,
      winnersBracket: bracket,
      losersBracket: [],
    };
    const picture = buildFantasyPlayoffPicture(snapshot, { currentWeek: 21 });
    const games = [...picture.championship, ...picture.championshipPlacement].filter((row) => !row.isBye);
    assert.deepEqual(games.map((row) => row.id).sort(), bracket.map((row) => String(row.m)).sort(), `${label}: every game shows once`);
    assert.ok(games.every((row) => row.team1 && row.team2 && row.winner), `${label}: every game fills`);
    for (const round of new Set(games.map((row) => row.round))) {
      const ids = games.filter((row) => row.round === round).flatMap((row) => [row.team1.id, row.team2.id]);
      assert.equal(new Set(ids).size, ids.length, `${label}: no team plays twice in round ${round}`);
    }
    const third = games.find((row) => row.placement === 3);
    const final = games.find((row) => row.placement === 1);
    const semis = games.filter((row) => row.round === final.round - 1 && picture.championship.some((entry) => entry.id === row.id));
    assert.deepEqual([third.team1.id, third.team2.id].sort(), semis.map((row) => row.loser.id).sort(), `${label}: semifinal losers play for third`);
  }
});
