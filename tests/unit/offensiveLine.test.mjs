import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLineGrades,
  compactLineWeek,
  gradeLetter,
  isOutStatus,
  lineStarters,
  lineStarterStatus,
} from '../../src/utils/teamSeason/offensiveLineModel.js';
import { createOffensiveLineService } from '../../server/offensiveLineHandlers.js';

const TEAMS = ['ARI', 'ATL', 'BAL', 'BUF', 'CAR', 'CHI', 'CIN', 'CLE'];

// Team 0 blocks best and team 7 worst. Opponents are 0v1, 2v3, ...
function teamRow(index, extra = {}) {
  const opponent = index ^ 1;
  return {
    player_id: `TEAM_${TEAMS[index]}`,
    team: TEAMS[index],
    opponent: TEAMS[opponent],
    player: { position: 'TEAM' },
    stats: { pass_att: 30, pass_sack: index, qb_hit: opponent, rush_att: 20, rush_yd: 100, rush_yac: 40 + index, rush_tkl_loss: index, ...extra },
  };
}
const lineman = (id, name, snaps, team = 'ARI', position = 'OT') => ({
  player_id: id, team, opponent: 'ATL', player: { first_name: name.split(' ')[0], last_name: name.split(' ').slice(1).join(' '), position }, stats: { off_snp: snaps, tm_off_snp: 60 },
});
const week = (linemen = [], rows = TEAMS.map((_, index) => teamRow(index))) => ({ week: 1, ...compactLineWeek([...rows, ...linemen]) });

test('the best blocking team ranks first in every stat and both grades', () => {
  const { metrics, grades } = buildLineGrades([week(), week(), week(), week()]);
  assert.equal(metrics.length, 4);
  for (const metric of metrics) assert.equal(metric.vals[0].id, 'ARI', metric.key);
  assert.deepEqual([grades.pass[0].id, grades.pass[0].letter, grades.pass.at(-1).id, grades.pass.at(-1).letter], ['ARI', 'A', 'CLE', 'F']);
  assert.deepEqual([grades.run[0].id, grades.run.at(-1).id], ['ARI', 'CLE']);
});

test('hits allowed come from the opponent’s defense', () => {
  const { metrics } = buildLineGrades([week(), week(), week(), week()]);
  const hits = metrics.find((metric) => metric.key === 'hitRate').vals.find((entry) => entry.id === 'CLE');
  assert.equal(hits.v, (100 * 7) / 37);
});

test('a game without contact charting is left out, not read as zero', () => {
  const uncharted = week([], TEAMS.map((_, index) => teamRow(index, index === 0 ? { rush_yac: undefined } : {})));
  const { metrics } = buildLineGrades([week(), week(), week(), uncharted]);
  const before = metrics.find((metric) => metric.key === 'beforeContact').vals.find((entry) => entry.id === 'ARI');
  assert.equal(before.v, 3);
});

test('no grades before four games', () => {
  assert.deepEqual(buildLineGrades([week(), week(), week()]), { metrics: [], grades: {} });
  assert.deepEqual(buildLineGrades([]), { metrics: [], grades: {} });
});

test('letters are centered on the league', () => {
  assert.deepEqual([1, 0.35, 0, -0.35, -1].map(gradeLetter), ['A', 'B', 'C', 'D', 'F']);
});

test('usual starters need regular full games for this team', () => {
  const weeks = Array.from({ length: 5 }, (_, index) => week([
    lineman('1', 'Every Down', 60),
    lineman('2', 'Part Timer', 20),
    ...(index < 2 ? [lineman('3', 'Two Starts', 60)] : []),
    lineman('4', 'Other Team', 60, 'ATL'),
    lineman('5', 'Tight End', 60, 'ARI', 'TE'),
  ]));
  assert.deepEqual(lineStarters(weeks, 'ARI'), { games: 5, starters: [{ id: '1', name: 'Every Down', starts: 5 }] });
});

test('starters get roster status, and a traded starter makes room', () => {
  const starters = ['Al Pha', 'Bo Bravo', 'Vega Ioane', 'Traded Smith', 'Cy Cee', 'Di Dee', 'Extra Man'].map((name, id) => ({ id: String(id), name, starts: 10 }));
  const roster = [
    ['Al Pha Jr.', 'OT', 'Injured Reserve'], ['Bo Bravo', 'G', 'Questionable'], ['Olaivavega Ioane', 'G', null],
    ['Zed Smith', 'G', null], ['Cy Cee', 'C', 'Out'], ['Di Dee', 'OT', null], ['Extra Man', 'OT', null],
  ].map(([displayName, position, injuryStatus], id) => ({ id, displayName, position, injuryStatus }));
  const now = lineStarterStatus(starters, roster);
  assert.deepEqual(now.map((entry) => entry.name), ['Al Pha', 'Bo Bravo', 'Vega Ioane', 'Cy Cee', 'Di Dee']);
  assert.deepEqual(now.map((entry) => entry.out), [true, false, false, true, false]);
  const past = lineStarterStatus(starters, roster, { current: false });
  assert.equal(past.length, 5);
  assert.ok(past.some((entry) => entry.name === 'Traded Smith'));
  assert.ok(past.every((entry) => entry.status === null && !entry.out));
});

test('only statuses that rule a player out count as out', () => {
  for (const status of ['Out', 'Injured Reserve', 'IR', 'PUP', 'Suspended', 'Physically Unable to Perform']) assert.equal(isOutStatus(status), true, status);
  for (const status of ['Questionable', 'Doubtful', 'Active', '', null]) assert.equal(isOutStatus(status), false, String(status));
});

function fakeSleeper({ currentWeek = 6 } = {}) {
  const calls = [];
  const rows = [...TEAMS.map((_, index) => teamRow(index)), lineman('1', 'Every Down', 60)];
  const fetchImpl = async (url) => {
    calls.push(url);
    const body = url.includes('/state/') ? { season: '2026', season_type: 'regular', week: currentWeek } : rows;
    return { ok: true, json: async () => body };
  };
  return { calls, fetchImpl, weekCalls: () => calls.filter((url) => url.includes('/stats/')) };
}

test('the service needs no provider key and refetches only weeks still open to change', async () => {
  let clock = Date.parse('2026-10-15T12:00:00Z');
  const { fetchImpl, calls, weekCalls } = fakeSleeper();
  const service = createOffensiveLineService({ fetchImpl, now: () => clock });
  const payload = await service.line({ season: 2026, team: 'ari' });
  assert.equal(payload.team, 'ARI');
  assert.equal(payload.grades.pass[0].id, 'ARI');
  assert.equal(payload.starters[0].starts, 6);
  assert.equal(weekCalls().length, 6);
  assert.ok(calls.every((url) => new URL(url).hostname.startsWith('api.sleeper.')));
  assert.ok(weekCalls().every((url) => !url.includes('position')), 'the filtered feed drops linemen');

  await service.line({ season: 2026, team: 'BUF' });
  assert.equal(weekCalls().length, 6, 'another team reuses the same weeks');
  clock += 20 * 60_000;
  await service.line({ season: 2026, team: 'ARI' });
  assert.deepEqual(weekCalls().slice(6).map((url) => url.match(/2026\/(\d+)/)[1]), ['6']);
  clock += 7 * 60 * 60_000;
  await service.line({ season: 2026, team: 'ARI' });
  assert.deepEqual(weekCalls().slice(7).map((url) => url.match(/2026\/(\d+)/)[1]).sort(), ['5', '6']);
});

test('a failed refresh keeps the last good week, and a bad request is refused', async () => {
  let clock = Date.parse('2026-10-15T12:00:00Z');
  const { fetchImpl } = fakeSleeper();
  let down = false;
  const service = createOffensiveLineService({ fetchImpl: (url) => (down ? Promise.reject(new Error('down')) : fetchImpl(url)), now: () => clock });
  await service.line({ season: 2026, team: 'ARI' });
  down = true;
  clock += 24 * 60 * 60_000;
  assert.equal((await service.line({ season: 2026, team: 'ARI' })).games, 6);
  await assert.rejects(service.line({ season: 2019, team: 'ARI' }), { statusCode: 400 });
  await assert.rejects(service.line({ season: 2026, team: '../x' }), { statusCode: 400 });
});
