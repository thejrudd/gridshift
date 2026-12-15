import test from 'node:test';
import assert from 'node:assert/strict';
import { alignPlayoffMatchupRows } from '../../src/utils/fantasyPlayoffMatchups.js';
import { buildFantasyMatchupGroups, findMatchupGroupIndexByRosterId } from '../../src/utils/fantasyMatchups.js';

// A 16-team league: 7 playoff teams from Week 15, re-seeded, consolation bracket.
// Sleeper's Week 15 rows keep schedule-style matchup ids that disagree with the
// bracket: roster 1 (4th seed) is paired with roster 16, but the bracket pairs it
// with roster 15.
const league = {
  total_rosters: 16,
  settings: {
    playoff_week_start: 15,
    playoff_teams: 7,
    playoff_round_type: 0,
    playoff_seed_type: 1,
    playoff_type: 1,
    last_scored_leg: 14,
  },
};

const sleeperWeek15Pairs = [[14, 15], [5, 9], [4, 12], [6, 13], [2, 10], [1, 16], [7, 11], [3, 8]];
const week15Rows = sleeperWeek15Pairs.flatMap(([left, right], index) => [left, right].map((rosterId) => ({
  roster_id: rosterId,
  matchup_id: index + 1,
  points: 0,
  starters: [],
  players: [],
})));

const winnersBracket = [
  { m: 1, r: 1, l: null, w: null, t1: 1, t2: 15 },
  { m: 2, r: 1, l: null, w: null, t1: 3, t2: 16 },
  { m: 3, r: 1, l: null, w: null, t1: 9, t2: 8 },
  { m: 4, r: 2, l: null, w: null, t1: 6, t2: null },
  { m: 5, r: 2, l: null, w: null, t1: null, t2: null },
  { m: 6, r: 2, l: null, w: null, t1: null, t2: null },
  { m: 7, p: 1, r: 3, l: null, w: null, t1: null, t2: null, t1_from: { w: 4 }, t2_from: { w: 5 } },
];
const losersBracket = [
  { m: 1, r: 1, l: null, w: null, t1: 2, t2: 7 },
  { m: 2, r: 1, l: null, w: null, t1: 14, t2: 10 },
  { m: 3, r: 1, l: null, w: null, t1: 11, t2: 4 },
  { m: 4, r: 1, l: null, w: null, t1: 13, t2: 12 },
  { m: 5, r: 2, l: null, w: null, t1: null, t2: null },
];

function opponentOf(rows, rosterId) {
  const groups = buildFantasyMatchupGroups(rows, [], () => '', rosterId);
  const group = groups[findMatchupGroupIndexByRosterId(groups, rosterId)];
  return group?.sides?.[1]?.rosterId ?? null;
}

test('playoff week rows pair teams by the bracket, not Sleeper schedule ids', () => {
  assert.equal(opponentOf(week15Rows, 1), '16', 'Sleeper rows alone pair the 4th seed with the wrong team');
  const aligned = alignPlayoffMatchupRows(week15Rows, { league, week: 15, winnersBracket, losersBracket });
  assert.equal(opponentOf(aligned, 1), '15');
  assert.equal(opponentOf(aligned, 3), '16');
  assert.equal(opponentOf(aligned, 9), '8');
  assert.equal(opponentOf(aligned, 2), '7');
  assert.equal(opponentOf(aligned, 11), '4');
});

test('teams with no bracket game that week have no matchup id', () => {
  const aligned = alignPlayoffMatchupRows(week15Rows, { league, week: 15, winnersBracket, losersBracket });
  const byRoster = new Map(aligned.map((row) => [row.roster_id, row]));
  assert.equal(byRoster.get(6).matchup_id, null, 'first-round bye');
  assert.equal(byRoster.get(5).matchup_id, null, 'in neither bracket');
  assert.notEqual(byRoster.get(1).matchup_id, byRoster.get(2).matchup_id, 'winners and losers games keep separate ids');
});

test('a set round marks byes and eliminated teams as not pending', () => {
  const aligned = alignPlayoffMatchupRows(week15Rows, { league, week: 15, winnersBracket, losersBracket });
  assert.ok(aligned.every((row) => row.playoffOpponentPending !== true));
});

test('an undecided later round marks bracket teams as pending, not as byes', () => {
  const aligned = alignPlayoffMatchupRows(week15Rows, { league, week: 16, winnersBracket, losersBracket });
  const byRoster = new Map(aligned.map((row) => [row.roster_id, row]));
  assert.ok(aligned.every((row) => row.matchup_id == null));
  assert.equal(byRoster.get(6).playoffOpponentPending, true, 'bye seed waits for its round-2 opponent');
  assert.equal(byRoster.get(1).playoffOpponentPending, true, 'round-1 team is still alive');
  assert.equal(byRoster.get(2).playoffOpponentPending, true, 'consolation team plays on');
  assert.equal(byRoster.get(5).playoffOpponentPending, undefined, 'team in neither bracket has no game');
});

test('regular-season weeks and unpublished brackets keep Sleeper rows', () => {
  assert.equal(alignPlayoffMatchupRows(week15Rows, { league, week: 14, winnersBracket, losersBracket }), week15Rows);
  assert.equal(alignPlayoffMatchupRows(week15Rows, { league, week: 15, winnersBracket: [], losersBracket: [] }), week15Rows);
  assert.equal(alignPlayoffMatchupRows(week15Rows, { league: { settings: {} }, week: 15, winnersBracket, losersBracket }), week15Rows);
});

test('a two-week round keeps the same pairing for both weeks', () => {
  const twoWeekLeague = { ...league, settings: { ...league.settings, playoff_round_type: 2 } };
  const aligned = alignPlayoffMatchupRows(week15Rows, { league: twoWeekLeague, week: 16, winnersBracket, losersBracket });
  assert.equal(opponentOf(aligned, 1), '15');
});
