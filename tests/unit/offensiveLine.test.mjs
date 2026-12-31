import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import express from 'express';
import {
  buildLineGrades,
  buildLineMatchup,
  buildLineWeeks,
  compactLineWeek,
  gradeLetter,
  isOutStatus,
  lineGameRate,
  lineStarters,
  lineStarterStatus,
  lineStartersTitle,
} from '../../src/utils/teamSeason/offensiveLineModel.js';
import { createOffensiveLineRouter, createOffensiveLineService } from '../../server/offensiveLineHandlers.js';
import { fetchRoster } from '../../src/utils/playerApi.js';
import { separateMarkers } from '../../src/components/companion/drilldown/drilldownChartUtils.js';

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

test('the Heatmap table keeps every game, and its average is a season rate', () => {
  const uncharted = week(TEAMS.map((_, index) => teamRow(index, { rush_yac: undefined })));
  const { ARI } = buildLineWeeks([week(), uncharted, week([teamRow(0, { pass_att: 0, pass_sack: 0 })])]);
  assert.deepEqual(Object.keys(ARI), ['1', '2', '3']);
  assert.equal(ARI[2].before, null);
  assert.equal(lineGameRate([ARI[2]], 'ol_before_contact'), null);
  assert.equal(lineGameRate(Object.values(ARI), 'ol_before_contact'), (ARI[1].before + ARI[3].before) / (ARI[1].rushAtt + ARI[3].rushAtt));
  assert.equal(lineGameRate([], 'ol_qb_hit'), null);
  const even = { hits: 2, dropbacks: 10 };
  assert.equal(lineGameRate([even, { hits: 6, dropbacks: 40 }, { hits: null, dropbacks: 50 }], 'ol_qb_hit'), 16);
});

test('a front is graded on the lines it faced, and 1st is the hardest to block', () => {
  const { metrics, grades } = buildLineGrades([week(), week(), week(), week()], { defense: true });
  // The team that faced CLE, the worst line, ranks first. ATL faced ARI, the best line.
  assert.deepEqual([grades.pass[0].id, grades.pass[0].letter, grades.pass.at(-1).id, grades.pass.at(-1).letter], [TEAMS[6], 'A', 'ATL', 'F']);
  assert.equal(grades.run[0].id, TEAMS[6]);
  const sacks = metrics.find((metric) => metric.key === 'sackRate').vals[0];
  assert.deepEqual([sacks.id, sacks.v, sacks.r], [TEAMS[6], (100 * 7) / 37, 1]);
});

test('a line matchup pairs a line with the front it faces, and needs both grades', () => {
  const weeks = [week(), week(), week(), week()];
  const data = { ...buildLineGrades(weeks), front: buildLineGrades(weeks, { defense: true }) };
  const matchup = buildLineMatchup(data, { team: 'ARI', opponent: TEAMS[6], group: 'pass' });
  assert.deepEqual([matchup.line, matchup.front], [{ letter: 'A', rank: 1, count: 8 }, { letter: 'A', rank: 1, count: 8 }]);
  assert.deepEqual(matchup.metrics.map(({ key }) => key), ['sackRate', 'hitRate']);
  assert.deepEqual([matchup.metrics[0].line.value, matchup.metrics[0].front.value], [0, (100 * 7) / 37]);
  assert.deepEqual(buildLineMatchup(data, { team: 'ARI', opponent: 'ATL', group: 'run' }).metrics.map(({ key }) => key), ['beforeContact', 'stuffRate']);
  assert.equal(buildLineMatchup(data, { team: 'ARI', opponent: 'SEA', group: 'pass' }), null);
  assert.equal(buildLineMatchup({ metrics: [], grades: {}, front: { metrics: [], grades: {} } }, { team: 'ARI', opponent: 'ATL', group: 'pass' }), null);
  assert.equal(buildLineMatchup(null, { team: null, opponent: null, group: 'pass' }), null);
});

test('close rank markers move apart in order and stay on the track', () => {
  const options = { gap: 50, min: 25, max: 275 };
  assert.deepEqual(separateMarkers([60, 200], options), [60, 200]);
  assert.deepEqual(separateMarkers([110, 100], options), [130, 80]);
  assert.deepEqual(separateMarkers([25, 25], options), [25, 75]);
  assert.deepEqual(separateMarkers([275, 270], options), [275, 225]);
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
  assert.deepEqual(lineStarters(weeks, 'ARI'), { games: 5, starters: [{ id: '1', name: 'Every Down', starts: 5, through: 5 }] });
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

test('a starter hurt early counts on the games before the injury, but only while he is out', () => {
  const played = { 1: 12, 2: 12, 3: 12, 4: 12, 5: 3, 6: 9, 7: 2 }; // 5 hurt early, 6 his replacement, 7 too few games
  const from = { 6: 3 };
  const name = (id) => `Man ${'ABCDEFG'[id - 1]}son`;
  const weeks = Array.from({ length: 12 }, (_, index) => week(Object.entries(played)
    .filter(([id, count]) => index >= (from[id] ?? 0) && index < (from[id] ?? 0) + count)
    .map(([id]) => lineman(id, name(id), 60))));
  const { games, starters } = lineStarters(weeks, 'ARI');
  assert.deepEqual(starters.filter((entry) => entry.early), [{ id: '5', name: 'Man Eson', starts: 3, through: 3, early: true }]);
  assert.ok(!starters.some((entry) => entry.id === '7'));
  const roster = (status) => Object.keys(played).map((id) => ({ displayName: name(id), position: 'OT', injuryStatus: id === '5' ? status : null }));
  const ids = (list, options) => lineStarterStatus(starters, list, { games, ...options }).map((entry) => entry.id);
  assert.deepEqual(ids(roster('Injured Reserve')), ['1', '2', '3', '4', '5']);
  assert.deepEqual(ids(roster(null)), ['1', '2', '3', '4', '6']);
  assert.deepEqual(ids([]), ['1', '2', '3', '4', '6']);
  assert.deepEqual(ids(roster('Injured Reserve'), { current: false }), ['1', '2', '3', '4', '6']);
});

test('only statuses that rule a player out count as out', () => {
  for (const status of ['Out', 'Injured Reserve', 'IR', 'PUP', 'Suspended', 'Physically Unable to Perform']) assert.equal(isOutStatus(status), true, status);
  for (const status of ['Questionable', 'Doubtful', 'Active', '', null]) assert.equal(isOutStatus(status), false, String(status));
});

test('the out count needs a roster', () => {
  const starters = [{ id: '1', name: 'Al Pha', starts: 9 }, { id: '2', name: 'Bo Bravo', starts: 9 }];
  const roster = [{ displayName: 'Al Pha', position: 'OT', injuryStatus: 'Out' }, { displayName: 'Bo Bravo', position: 'G' }];
  assert.equal(lineStartersTitle(lineStarterStatus(starters, roster)), '1 of 2 usual starters out');
  assert.equal(lineStartersTitle(lineStarterStatus(starters, [])), 'Usual starters');
  assert.equal(lineStartersTitle(lineStarterStatus(starters, roster, { current: false }), { current: false }), 'Usual starters');
});

test('a player in ESPN’s injured group counts as out without an injury entry', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const athlete = (id, status) => ({ id, displayName: id, position: { abbreviation: 'G' }, injuries: status ? [{ status }] : [] });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ athletes: [
    { position: 'offense', items: [athlete('healthy')] },
    { position: 'injuredReserveOrOut', items: [athlete('unlisted'), athlete('returning', 'Questionable')] },
    { position: 'suspended', items: [athlete('banned')] },
  ] }) });
  const statuses = Object.fromEntries((await fetchRoster('ari')).map((player) => [player.id, player.injuryStatus]));
  assert.deepEqual(statuses, { healthy: null, unlisted: 'Out', returning: 'Questionable', banned: 'Suspended' });
});

const LEAGUE = [...TEAMS, 'DAL', 'DEN', 'DET', 'GB', 'HOU', 'IND', 'JAX', 'KC', 'LAC', 'LAR', 'LV', 'MIA', 'MIN', 'NE', 'NO', 'NYG', 'NYJ', 'PHI', 'PIT', 'SEA', 'SF', 'TB', 'TEN', 'WAS'];
const leagueRows = () => [
  ...LEAGUE.map((team, index) => ({
    ...teamRow(index % 8), player_id: `TEAM_${team}`, team, opponent: LEAGUE[index ^ 1],
  })),
  lineman('1', 'Every Down', 60),
];

// `rowsFor(week)` can stand in for a source gap; `down(url)` for an outage.
function fakeSleeper({ currentWeek = 6 } = {}) {
  const source = { currentWeek, rowsFor: () => leagueRows(), down: () => false };
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (source.down(url)) throw new Error('down');
    const body = url.includes('/state/')
      ? { season: '2026', season_type: 'regular', week: source.currentWeek }
      : source.rowsFor(Number(url.match(/\/(\d+)\?/)[1]));
    return { ok: true, json: async () => body };
  };
  const weekCalls = () => calls.filter((url) => url.includes('/stats/'));
  return { source, calls, fetchImpl, weekCalls, weeksSince: (count) => weekCalls().slice(count).map((url) => Number(url.match(/\/(\d+)\?/)[1])).sort((a, b) => a - b) };
}

function fakeStore() {
  const rows = new Map();
  return {
    rows,
    getSnapshot: (kind, key) => rows.get(key) ?? null,
    putSnapshot: (kind, key, { version, payload, verified }) => {
      rows.set(key, { version, verified, createdAt: Date.parse('2026-10-15T12:00:00Z'), bodyGz: gzipSync(JSON.stringify(payload)) });
    },
  };
}

test('the service needs no provider key and refetches only weeks still open to change', async () => {
  let clock = Date.parse('2026-10-15T12:00:00Z');
  const { fetchImpl, calls, weekCalls } = fakeSleeper();
  const service = createOffensiveLineService({ fetchImpl, now: () => clock });
  const payload = await service.line({ season: 2026, team: 'ari' });
  assert.equal(payload.team, 'ARI');
  assert.equal(payload.grades.pass[0].id, 'ARI');
  assert.equal(payload.starters[0].starts, 6);
  assert.equal(payload.front.grades.run.length, 32);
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

test('while Sleeper is down, stored weeks answer and the retry waits a minute', async () => {
  let clock = Date.parse('2026-10-15T12:00:00Z');
  const { fetchImpl } = fakeSleeper();
  let down = false;
  let failed = 0;
  const service = createOffensiveLineService({
    fetchImpl: (url) => { if (!down) return fetchImpl(url); failed += 1; return Promise.reject(new Error('down')); },
    now: () => clock,
  });
  await service.line({ season: 2026, team: 'ARI' });
  down = true;
  clock += 24 * 60 * 60_000;
  await service.line({ season: 2026, team: 'ARI' });
  const first = failed;
  assert.ok(first > 0);
  clock += 30_000;
  assert.equal((await service.line({ season: 2026, team: 'BUF' })).games, 6);
  assert.equal(failed, first, 'a second request does not wait on Sleeper again');
  clock += 31_000;
  await service.line({ season: 2026, team: 'ARI' });
  assert.ok(failed > first, 'it retries after a minute');
});

test('an empty or partial answer never replaces a better week', async () => {
  let clock = Date.parse('2026-10-15T12:00:00Z');
  const { source, fetchImpl } = fakeSleeper();
  const statsStore = fakeStore();
  const service = createOffensiveLineService({ fetchImpl, statsStore, now: () => clock });
  await service.line({ season: 2026, team: 'ARI' });
  for (const rows of [[], leagueRows().slice(0, 4)]) {
    source.rowsFor = () => rows;
    clock += 24 * 60 * 60_000;
    const payload = await service.line({ season: 2026, team: 'ARI' });
    assert.equal(payload.games, 6);
    assert.equal(payload.complete, true);
  }
  source.currentWeek = 8; // week 6 is settled now, but its last answer was partial
  clock += 24 * 60 * 60_000;
  await service.line({ season: 2026, team: 'ARI' });
  assert.equal(statsStore.rows.get('2026:6').verified, false);
});

test('a played week with a gap is not final and is retried on a timer, not on every request', async () => {
  for (const gap of [[], leagueRows().slice(0, 6), leagueRows().filter((row) => row.team !== 'WAS')]) {
    let clock = Date.parse('2026-10-15T12:00:00Z');
    const { source, fetchImpl, weekCalls, weeksSince } = fakeSleeper();
    const statsStore = fakeStore();
    source.rowsFor = (number) => (number === 2 ? gap : leagueRows());
    const service = createOffensiveLineService({ fetchImpl, statsStore, now: () => clock });
    assert.equal((await service.line({ season: 2026, team: 'ARI' })).complete, false);
    assert.notEqual(statsStore.rows.get('2026:2')?.verified, true);
    assert.equal(statsStore.rows.get('2026:1').verified, true);
    const count = weekCalls().length;
    await service.line({ season: 2026, team: 'ARI' });
    assert.equal(weekCalls().length, count);
    source.rowsFor = () => leagueRows();
    clock += 16 * 60_000;
    assert.equal((await service.line({ season: 2026, team: 'ARI' })).complete, true);
    assert.deepEqual(weeksSince(count), [2, 6]);
    assert.equal(statsStore.rows.get('2026:2').verified, true);
  }
});

test('the cancelled 2022 Bills–Bengals game is not a game played', async () => {
  const { source, fetchImpl } = fakeSleeper();
  const opponents = { BUF: 'CIN', CIN: 'BUF', BAL: 'CLE', CLE: 'BAL' };
  source.rowsFor = () => leagueRows().map((row) => ({ ...row, opponent: opponents[row.team] ?? row.opponent }));
  const service = createOffensiveLineService({ fetchImpl, now: () => Date.parse('2026-10-15T12:00:00Z') });
  const payload = await service.line({ season: 2022, team: 'BUF' });
  assert.equal(payload.games, 17);
  assert.equal(payload.complete, true);
  assert.equal((await service.line({ season: 2022, team: 'ARI' })).games, 18);
});

test('a cold server with stored weeks answers while Sleeper is down', async () => {
  const now = () => Date.parse('2026-10-15T12:00:00Z');
  const { source, fetchImpl } = fakeSleeper();
  const statsStore = fakeStore();
  await createOffensiveLineService({ fetchImpl, statsStore, now }).line({ season: 2026, team: 'ARI' });
  source.down = () => true;
  const payload = await createOffensiveLineService({ fetchImpl, statsStore, now }).line({ season: 2026, team: 'ARI' });
  assert.equal(payload.games, 6);
  assert.equal(payload.complete, false);
  await assert.rejects(createOffensiveLineService({ fetchImpl, statsStore: fakeStore(), now }).line({ season: 2026, team: 'ARI' }));
});

test('the route caches a past season for long only when every week is whole', async (t) => {
  const { source, fetchImpl } = fakeSleeper();
  const now = () => Date.parse('2026-10-15T12:00:00Z');
  const app = express();
  app.use('/a', createOffensiveLineRouter({ fetchImpl, now }));
  app.use('/b', createOffensiveLineRouter({ fetchImpl, now }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const get = (path) => fetch(`http://127.0.0.1:${server.address().port}${path}`);
  const whole = await get('/a/offensive-line?season=2024&team=ARI');
  assert.equal(whole.status, 200);
  assert.match(whole.headers.get('cache-control'), /s-maxage=2592000/);
  source.rowsFor = (number) => (number === 3 ? [] : leagueRows());
  const gap = await get('/b/offensive-line?season=2024&team=ARI');
  assert.equal(gap.headers.get('cache-control'), 'public, max-age=30, s-maxage=30');
  assert.equal((await gap.json()).complete, false);
  const weeks = await (await get('/a/offensive-line/weeks?season=2024')).json();
  assert.equal(weeks.ok, true);
  assert.equal(Object.keys(weeks.teams).length, 32);
  assert.equal(Object.keys(weeks.teams.ARI).length, 18);
  assert.equal((await get('/a/offensive-line/weeks?season=2019')).status, 400);
  const refused = await get('/a/offensive-line?season=2024');
  assert.equal(refused.status, 400);
  assert.equal(refused.headers.get('cache-control'), 'no-store');
});
