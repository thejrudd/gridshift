import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDefensiveMatchup, describeAllowedRank, getDefensivePool, getDefensiveScoringGroupId, groupDefensiveRows,
} from '../../src/utils/defensiveScoringMatchup.js';
import { buildFantasyScoringBreakdown } from '../../src/utils/fantasyBreakdownRows.js';
import { calcPoints, importLeagueScoring, STAT_TO_SCORING_KEY } from '../../src/utils/scoringEngine.js';

const RETURNS = importLeagueScoring({ def_kr_yd: 0.1, def_pr_yd: 0.1, def_st_td: 6 });
const game = (opp, home) => ({ opp, home, completed: true, status: 'final' });
const league = (lines) => {
  // A-B, C-D then A-C, B-D: every defense plays twice.
  const scheduleMap = {
    1: { A: game('B', true), B: game('A', false), C: game('D', true), D: game('C', false) },
    2: { A: game('C', true), C: game('A', false), B: game('D', true), D: game('B', false) },
  };
  // A schedule week counts only with a full slate; the filler teams have no stats.
  Object.values(scheduleMap).forEach((games) => {
    for (let index = 0; index < 14; index += 1) {
      games[`X${index}`] = game(`Y${index}`, true);
      games[`Y${index}`] = game(`X${index}`, false);
    }
  });
  const players = {};
  const weeklyStats = {};
  Object.entries(lines).forEach(([team, weeks]) => {
    players[team] = { position: 'DEF', team };
    weeklyStats[team] = weeks.map((line, index) => ({ week: index + 1, team, gp: 1, ...line }));
  });
  return { scheduleMap, players, weeklyStats };
};
const weeksFor = (id, { players, weeklyStats, scheduleMap }, scoring) => weeklyStats[id].map(entry => ({
  week: entry.week,
  opponent: scheduleMap[entry.week][players[id].team].opp,
  points: calcPoints(entry, scoring, players[id].position),
  rows: buildFantasyScoringBreakdown(entry, scoring, players[id].position).rows,
}));

test('only team defenses and IDP players have a defensive pool', () => {
  assert.deepEqual(['DEF', 'DE', 'LB', 'CB', 'WR', 'K', null].map(getDefensivePool), ['DEF', 'DL', 'LB', 'DB', null, null, null]);
  assert.equal(buildDefensiveMatchup({ position: 'WR' }), null);
});

test('every team defense and IDP scoring rule has a named group', () => {
  const keys = [...new Set(Object.values(STAT_TO_SCORING_KEY))];
  const unnamed = (pool, pattern) => keys.filter(key => pattern.test(key) && getDefensiveScoringGroupId(key, pool) === 'other');
  assert.deepEqual(unnamed('DEF', /^(def_|sack|int$|int_ret_yd|safe|tkl|qb_hit|pts_allow|yds_allow|blk_kick|fum_rec$|bonus_def_)/), []);
  assert.deepEqual(unnamed('DB', /^(idp_|bonus_sack|bonus_tkl|bonus_def_)/), []);
  assert.equal(getDefensiveScoringGroupId('def_st_fum_rec', 'DEF'), 'special');
  assert.equal(getDefensiveScoringGroupId('idp_tkl_loss', 'LB'), 'line');
  assert.equal(getDefensiveScoringGroupId('rec_yd', 'DB'), 'other');
});

test('groups add up to the total, and unexplained points stay visible', () => {
  const rows = [
    { key: 'idp_sack', label: 'Sack', statVal: 1, pts: 4 },
    { key: 'bonus_sack_2p', label: '2+ Sack Bonus', statVal: 1, pts: 2 },
    { key: 'scoring_adjustment', label: 'Scoring Adjustment', statVal: null, pts: 0.01 },
  ];
  const [line, other] = groupDefensiveRows(rows, 'DL', 7.5);
  assert.equal(line.pts, 6);
  assert.deepEqual(line.rows.map(row => row.count), [1, null]);
  assert.equal(other.pts, 1.5);
  assert.equal(groupDefensiveRows(rows, 'DL', 6.01).length, 1);
});

test('a special-teams-only league shows and ranks only what it scores', () => {
  const data = league({
    A: [{ def_kr_yd: 100, def_pr_yd: 10, sack: 5 }, { def_kr_yd: 60, def_pr_yd: 10 }],
    B: [{ def_kr_yd: 20, def_pr_yd: 10 }, { def_kr_yd: 40, def_pr_yd: 10 }],
    C: [{ def_kr_yd: 30, def_pr_yd: 10, def_st_td: 1 }, { def_kr_yd: 50, def_pr_yd: 10 }],
    D: [{ def_kr_yd: 10, def_pr_yd: 10 }, { def_kr_yd: 70, def_pr_yd: 10 }],
  });
  const model = buildDefensiveMatchup({ position: 'DEF', oppTeam: 'B', playerWeeks: weeksFor('A', data, RETURNS), scoringSettings: RETURNS, currentWeek: 3, ...data });
  assert.deepEqual(model.groups.map(group => group.id), ['kickReturns', 'puntReturns', 'special']);
  // B allowed 100 and 70 kick return yards, the most in the league.
  assert.equal(model.groups[0].rank, 4);
  assert.equal(model.groups[0].average, 8);
  assert.equal(model.groups[2].rare, true);
  assert.equal(model.groups[2].rank, null);
  // Points allowed per game: A 4.5, C 4.5, D 7.5, B 9.5. Equal averages share a rank.
  assert.deepEqual(['A', 'C', 'D', 'B'].map(team => model.ranks.get(team)), [1, 1, 3, 4]);
  // A faced B (generous, 11 points) and C (stingy, 7 points).
  assert.deepEqual(model.tiers.map(tier => [tier.id, tier.games, tier.ppg]), [['strong', 1, 7], ['middle', 0, null], ['weak', 1, 11]]);
});

test('the tier chart is left out when most weeks score nothing', () => {
  const touchdownOnly = importLeagueScoring({ def_st_td: 6 });
  const data = league({ A: [{ def_st_td: 1 }, { sack: 1 }], B: [{ sack: 1 }, { sack: 1 }], C: [{ sack: 1 }, { sack: 1 }], D: [{ sack: 1 }, { sack: 1 }] });
  const model = buildDefensiveMatchup({ position: 'DEF', oppTeam: 'B', playerWeeks: weeksFor('A', data, touchdownOnly), scoringSettings: touchdownOnly, currentWeek: 3, ...data });
  assert.equal(model.tiers, null);
  assert.equal(model.rare, true);
});

test('missing season data gives no ranks instead of failing', () => {
  const model = buildDefensiveMatchup({ position: 'LB', weeklyStats: null, players: null, scheduleMap: null, scoringSettings: RETURNS });
  assert.equal(model.teamCount, 0);
  assert.deepEqual(model.groups, []);
});

test('ranks read from the nearer end', () => {
  assert.deepEqual([1, 2, 11, 16, 17, 30, 32].map(rank => describeAllowedRank(rank, 32)), ['fewest', '2nd fewest', '11th fewest', '16th fewest', '16th most', '3rd most', 'most']);
  assert.equal(describeAllowedRank(null, 32), null);
});

test('a game still being played does not count toward opponent ranks', () => {
  const line = { def_kr_yd: 50 };
  const data = league({ A: [line, line], B: [line, line], C: [line, line], D: [line, line] });
  ['B', 'D'].forEach((team) => { data.scheduleMap[2][team] = { ...data.scheduleMap[2][team], completed: false, status: 'in_game' }; });
  data.weeklyStats.B[1].def_kr_yd = 5;
  const model = buildDefensiveMatchup({ position: 'DEF', oppTeam: 'D', playerWeeks: weeksFor('A', data, RETURNS), scoringSettings: RETURNS, currentWeek: 2, ...data });
  assert.deepEqual([...model.ranks.values()], [1, 1, 1, 1]);
});

test('no two groups of one position share a color', () => {
  const rows = pool => (pool === 'DEF' ? ['sack', 'int', 'pts_allow_0', 'yds_allow', 'tkl', 'def_3_and_out', 'def_kr_yd', 'def_pr_yd', 'def_st_td'] : ['idp_tkl', 'idp_sack', 'idp_pd', 'idp_int', 'kr_yd', 'pr_yd', 'st_td', 'rec_yd'])
    .map(key => ({ key, label: key, statVal: 1, pts: 1 }));
  ['DEF', 'DB'].forEach((pool) => {
    const colors = groupDefensiveRows(rows(pool), pool).map(group => group.color);
    assert.equal(new Set(colors).size, colors.length, pool);
  });
});
