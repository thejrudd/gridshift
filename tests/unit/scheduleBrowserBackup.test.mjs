import test from 'node:test';
import assert from 'node:assert/strict';
import { createScheduleBrowserBackup, SCHEDULE_BACKUP_INTERVAL_MS } from '../../src/utils/scheduleBrowserBackup.js';
import { normalizeSeasonSchedule } from '../../src/utils/seasonSchedule.js';

const base = { ...normalizeSeasonSchedule({
  season: 2026,
  weeks: { 1: [
    { espnEventId: '9', awayTeam: 'NE', homeTeam: 'SEA', kickoff: '2026-09-10T00:20:00.000Z', network: 'NBC', broadcasts: [{ name: 'NBC', logo: 'nbc.png', darkLogo: 'nbc-dark.png' }] },
  ], 17: [
    { espnEventId: '1', awayTeam: 'BAL', homeTeam: 'CIN', kickoff: '2027-01-01T01:15:00.000Z', network: 'Prime Video' },
    { espnEventId: '2', awayTeam: 'DEN', homeTeam: 'NE' },
  ] },
}), publishedByServer: true };
const scoreboard = { events: [{
  id: '2',
  date: '2027-01-04T01:20Z',
  status: { type: { state: 'post', completed: true } },
  competitions: [{
    timeValid: true,
    broadcasts: [{ names: ['NBC'] }],
    competitors: [
      { homeAway: 'away', team: { abbreviation: 'DEN' }, score: '1' },
      { homeAway: 'home', team: { abbreviation: 'NE' }, score: '2' },
    ],
  }],
}] };

test('the browser fills in kickoff times, not scores, and asks once per interval', async () => {
  let time = Date.parse('2027-01-01T17:00:00Z');
  let fail = false;
  const asked = [];
  const apply = createScheduleBrowserBackup({
    now: () => time,
    loadWeek: async ({ season, week }) => {
      asked.push(`${season}:${week}`);
      return fail
        ? { scoreboard: null, answeredAt: null, checkedAt: time }
        : { scoreboard, answeredAt: time, checkedAt: time };
    },
  });
  const first = await apply(base);
  const game = first.weeks[16].games[1];
  assert.deepEqual([game.kickoff, game.network, game.completed, game.awayScore], ['2027-01-04T01:20Z', 'NBC', false, null]);
  assert.deepEqual(game.broadcasts, [{ name: 'NBC', logo: 'nbc.png', darkLogo: 'nbc-dark.png' }], 'an updated game keeps its broadcaster logo');
  assert.equal(first.publishedByServer, true);
  assert.equal(await apply(base), first, 'an unchanged check keeps the same schedule');
  assert.deepEqual(asked, ['2026:17']);

  fail = true;
  time += SCHEDULE_BACKUP_INTERVAL_MS;
  assert.equal((await apply(base)).weeks[16].games[1].kickoff, '2027-01-04T01:20Z', 'a failed check keeps the last answer');
  assert.equal((await apply(base)).weeks[16].games[1].network, 'NBC');
  assert.equal(asked.length, 2, 'a failed check also waits for the next interval');

  time += 4 * SCHEDULE_BACKUP_INTERVAL_MS;
  assert.equal(await apply(base), base, 'an answer older than two hours is dropped');
});

test('the interval runs from the stored answer, so a reload does not extend it', async () => {
  let time = Date.parse('2027-01-01T17:00:00Z');
  const storedAt = time - 29 * 60_000;
  let asked = 0;
  const apply = createScheduleBrowserBackup({
    now: () => time,
    loadWeek: async () => {
      asked += 1;
      return { scoreboard, answeredAt: storedAt, checkedAt: storedAt };
    },
  });
  await apply(base);
  time += 60_000;
  await apply(base);
  assert.equal(asked, 2);
});
