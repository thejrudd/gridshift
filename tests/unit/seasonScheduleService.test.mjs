import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  assert.deepEqual(readSnapshot(restarted), saved);
  answer = null;
  await restarted.refresh();
  assert.deepEqual(readSnapshot(restarted), saved);
  answer = [event('2026-11-29T00:00:00Z', [], false)];
  await restarted.refresh();
  assert.deepEqual(readSnapshot(restarted), saved);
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
