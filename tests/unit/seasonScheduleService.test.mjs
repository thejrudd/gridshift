import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEspnCoreScheduleLoader } from '../../server/espnCoreSchedule.js';
import { createSeasonScheduleService } from '../../server/seasonScheduleService.js';
import { createScheduleFingerprint } from '../../src/utils/predictionSnapshot.js';
import { normalizeSeasonSchedule } from '../../src/utils/seasonSchedule.js';
import { getMatchupLiveCadence } from '../../src/utils/liveRefreshCadence.js';
import { buildSlateAxis } from '../../src/utils/matchupSlateAxis.js';

const original = '2026-11-29T18:00:00Z';
const flex = '2026-11-30T01:20:00Z';
const base = {
  season: 2026,
  weeks: { 12: [
    { id: '2026-W12-LV-CLE', espnEventId: '123', awayTeam: 'LV', homeTeam: 'CLE', kickoff: original, network: 'FOX' },
  ] },
};
const event = (date, names = ['NBC'], timeValid = true) => ({
  id: '123',
  date,
  status: { type: { state: 'post', completed: true } },
  competitions: [{
    timeValid,
    broadcasts: [{ names }],
    competitors: [
      { homeAway: 'away', team: { abbreviation: 'LV' }, score: '10' },
      { homeAway: 'home', team: { abbreviation: 'CLE' }, score: '20' },
    ],
  }],
});

function readSnapshot(service) {
  let headers;
  return service.send({ get: () => undefined }, {
    set(value) { headers = value; },
    type: () => ({ send: (body) => ({ headers, schedule: normalizeSeasonSchedule(JSON.parse(body)) }) }),
  });
}

test('the server refresh persists and serves a flex independently of requests', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gridshift-schedule-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let requests = 0;
  let answer = [event(flex)];
  const options = {
    base, directory,
    now: () => Date.parse('2026-11-18T15:00:00Z'),
    loadWeek: async ({ season, week }) => {
      requests += 1;
      assert.equal(season, 2026);
      assert.equal(week, 12);
      if (!answer) throw new Error('ESPN is unavailable');
      return { scoreboard: { events: answer } };
    },
    loadFallbackGames: async () => { throw new Error('ESPN is unavailable'); },
    logger: { warn() {} },
  };
  const service = createSeasonScheduleService(options);
  const initial = readSnapshot(service);
  assert.equal(requests, 0, 'client reads never start an upstream refresh');
  const first = service.refresh();
  assert.equal(service.refresh(), first, 'only one refresh can write to the store at once');
  await first;

  const saved = readSnapshot(service);
  assert.equal(requests, 1);
  assert.notEqual(saved.headers.ETag, initial.headers.ETag);
  assert.equal(saved.schedule.games[0].kickoff, flex);
  assert.equal(saved.schedule.games[0].network, 'NBC');
  assert.equal(saved.schedule.games[0].completed, false);
  assert.equal(saved.schedule.games[0].awayScore, null);
  assert.equal(createScheduleFingerprint(initial.schedule), createScheduleFingerprint(saved.schedule));
  const persisted = JSON.parse(await readFile(join(directory, 'nfl-schedule-2026.json'), 'utf8'));
  assert.equal(persisted.weeks[11].games[0].kickoff, flex);

  const restarted = createSeasonScheduleService(options);
  const published = (snapshot) => ({ etag: snapshot.headers.ETag, schedule: snapshot.schedule });
  assert.deepEqual(published(readSnapshot(restarted)), published(saved));
  answer = null;
  await restarted.refresh();
  assert.deepEqual(published(readSnapshot(restarted)), published(saved));
  answer = [event('2026-11-29T00:00:00Z', [], false)];
  await restarted.refresh();
  assert.deepEqual(published(readSnapshot(restarted)), published(saved));
});

test('startup and the next 15-minute tick publish schedule changes without browser traffic', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gridshift-schedule-timer-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['setInterval'] });
  let calls = 0;
  const service = createSeasonScheduleService({
    base, directory, now: () => Date.parse('2026-11-18T15:00:00Z'),
    loadWeek: async () => ({ scoreboard: { events: [event(++calls === 1 ? original : flex)] } }),
  });
  const stop = service.start();
  t.after(stop);
  assert.equal(calls, 1);
  await service.refresh();
  t.mock.timers.tick(15 * 60_000 - 1);
  assert.equal(calls, 1);
  t.mock.timers.tick(1);
  assert.equal(calls, 2);
  await service.refresh();
  assert.equal(readSnapshot(service).schedule.games[0].kickoff, flex);
});

test('the published kickoff moves the live axis and cadence without rewriting provider game state', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gridshift-schedule-live-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const service = createSeasonScheduleService({
    base, directory, now: () => Date.parse('2026-11-29T17:00:00Z'),
    loadWeek: async () => ({ scoreboard: { events: [event(flex)] } }),
  });
  await service.refresh();
  const providerGame = {
    id: 42, week: 12, season: 2026, season_type: 2, date: original, status: 'Scheduled',
    visitor_team: { abbreviation: 'LVR' }, home_team: { abbreviation: 'CLE' },
    home_team_score: 0, visitor_team_score: 0,
  };
  const preseason = { ...providerGame, season_type: 1 };
  const postseason = { ...providerGame, postseason: true };
  const historical = { ...providerGame, season: 2025 };
  const [live, pre, post, past] = service.applyKickoffs([providerGame, preseason, postseason, historical]);
  assert.deepEqual(live, { ...providerGame, date: flex });
  assert.equal(providerGame.date, original);
  assert.equal(pre, preseason);
  assert.equal(post, postseason);
  assert.equal(past, historical);
  assert.equal(buildSlateAxis([live]).windowByGameId.get('42').startMs, Date.parse(flex));
  const cadenceOptions = { teams: new Set(['LV']), fastMs: 5000, now: Date.parse('2026-11-29T17:55:00Z') };
  assert.notEqual(
    getMatchupLiveCadence({ ...cadenceOptions, games: [providerGame] }),
    getMatchupLiveCadence({ ...cadenceOptions, games: [live] }),
  );
});

const refused = async () => { throw new Error('ESPN scoreboard returned 403.'); };
const MINUTE = 60_000;

/** ESPN's core API: one event with team ids, and its broadcasters apart. */
function coreRequest(games, urls = []) {
  return async (url) => {
    urls.push(url);
    const id = url.match(/events\/(\d+)/)[1];
    const game = games[id];
    if (!game) return { ok: false, status: 500, json: async () => ({}) };
    const body = url.includes('/broadcasts')
      ? { items: [
        { market: { type: 'National' }, media: { shortName: game.network } },
        { market: { type: 'Home' }, media: { shortName: 'Local TV' } },
      ] }
      : { id, date: game.date, timeValid: game.timeValid ?? true, competitions: [{
        timeValid: game.timeValid ?? true,
        competitors: [{ id: game.home, homeAway: 'home' }, { id: game.away, homeAway: 'away' }],
      }] };
    return { ok: true, status: 200, json: async () => body };
  };
}

const week17 = {
  season: 2026,
  weeks: { 17: [
    { espnEventId: '1', awayTeam: 'BAL', homeTeam: 'CIN', kickoff: '2026-12-28T01:15:00.000Z', network: 'Prime Video' },
    { espnEventId: '2', awayTeam: 'WSH', homeTeam: 'JAX' },
    { espnEventId: '3', awayTeam: 'PHI', homeTeam: 'SF', kickoff: '2027-01-04T01:20:00.000Z', network: 'NBC' },
    { espnEventId: '4', awayTeam: 'DEN', homeTeam: 'NE' },
  ] },
};

test('kickoff times still update when the scoreboard refuses the server', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gridshift-schedule-refused-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let time = Date.parse('2027-01-01T17:00:00Z');
  const urls = [];
  const service = createSeasonScheduleService({
    base: week17, directory, now: () => time, loadWeek: refused, logger: { warn() {} },
    loadFallbackGames: createEspnCoreScheduleLoader({ request: coreRequest({
      2: { away: '28', home: '30', date: '2027-01-02T21:30Z', network: 'NBC' },
      3: { away: '21', home: '25', date: '2027-01-03T21:25Z', network: 'Fox' },
      4: { away: '7', home: '17', date: '2027-01-10T05:00Z', timeValid: false },
    }, urls) }),
  });
  await service.refresh();
  const { schedule, headers } = readSnapshot(service);
  const [, wsh, phi, den] = schedule.weeks[16].games;
  assert.deepEqual([wsh.kickoff, wsh.network], ['2027-01-02T21:30Z', 'NBC']);
  assert.deepEqual([phi.kickoff, phi.network], ['2027-01-03T21:25Z', 'Fox']);
  assert.equal(den.kickoff, null, 'a placeholder date stays TBD');
  assert.equal(headers['X-GridShift-Schedule-State'], 'current');
  assert.ok(!urls.some((url) => url.includes('/events/1')), 'a game played days ago is not requested');
  assert.equal(urls.length, 5, 'a game with no set time needs no broadcaster request');

  time += 15 * MINUTE;
  await service.refresh();
  assert.equal(urls.length, 5, 'the per-game source runs at most once an hour');
  time += 45 * MINUTE;
  await service.refresh();
  assert.equal(urls.length, 10);
});

test('the server reports a stale schedule until every game is confirmed, and retries only the rest', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gridshift-schedule-stale-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let time = Date.parse('2027-01-01T17:00:00Z');
  let games = {};
  let urls = [];
  const service = createSeasonScheduleService({
    base: week17, directory, now: () => time, loadWeek: refused, logger: { warn() {} },
    loadFallbackGames: createEspnCoreScheduleLoader({ request: (url) => coreRequest(games, urls)(url) }),
  });
  const state = () => readSnapshot(service).headers['X-GridShift-Schedule-State'];
  assert.equal(state(), 'stale', 'a start confirms nothing');
  games = {
    2: { away: '28', home: '30', date: '2027-01-02T21:30Z', network: 'NBC' },
    3: { away: '21', home: '25', date: '2027-01-03T21:25Z', network: 'Fox' },
  };
  await service.refresh();
  assert.equal(readSnapshot(service).schedule.weeks[16].games[1].network, 'NBC');
  assert.equal(state(), 'stale');

  games[4] = { away: '7', home: '17', date: '2027-01-04T01:20Z', network: 'NBC' };
  urls = [];
  time += 15 * MINUTE;
  await service.refresh();
  assert.equal(state(), 'current');
  assert.ok(urls.length === 2 && urls.every((url) => url.includes('/events/4')));

  games = {};
  time += 121 * MINUTE;
  await service.refresh();
  assert.equal(state(), 'stale');
});

test('a failed broadcaster request keeps the kickoff time', async () => {
  const request = coreRequest({ 3: { away: '21', home: '25', date: '2027-01-03T21:25Z', network: 'Fox' } });
  const answer = await createEspnCoreScheduleLoader({
    request: (url) => (url.includes('/broadcasts') ? { ok: false, status: 500 } : request(url)),
  })([{ espnEventId: '3' }]);
  assert.equal(answer.scoreboard.events[0].date, '2027-01-03T21:25Z');
  assert.deepEqual(answer.confirmedIds, []);
});

test('times are published when the disk cannot save them, and saved later', async (t) => {
  const parent = await mkdtemp(join(tmpdir(), 'gridshift-schedule-disk-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const directory = join(parent, 'data');
  await writeFile(directory, 'not a folder');
  const service = createSeasonScheduleService({
    base, directory, now: () => Date.parse('2026-11-18T15:00:00Z'), logger: { warn() {} },
    loadWeek: async () => ({ scoreboard: { events: [event(flex)] } }),
  });
  await service.refresh();
  assert.equal(readSnapshot(service).schedule.games[0].kickoff, flex);
  await rm(directory);
  await service.refresh();
  const persisted = JSON.parse(await readFile(join(directory, 'nfl-schedule-2026.json'), 'utf8'));
  assert.equal(persisted.weeks[11].games[0].kickoff, flex);
});
