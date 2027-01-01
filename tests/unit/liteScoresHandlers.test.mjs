import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { createLiteScoresRouter } from '../../server/liteScoresHandlers.js';
import { readScoreboard } from '../../public/lite/espn.js';
import { fetchStatisticsScoresEspnWeek } from '../../server/statisticsScoresHandlers.js';

const scoreboard = {
  week: { number: 6 },
  events: [
    { id: '1', status: { type: { state: 'in', shortDetail: '4:20 - 3rd' } } },
    { id: '2', status: { type: { state: 'post', completed: true, shortDetail: 'Final' } } },
    { id: '3', status: { type: { state: 'pre', shortDetail: 'Sun 4:25 PM ET' } } },
  ].map((event) => ({
    ...event,
    competitions: [{
      competitors: [
        { homeAway: 'away', score: '0', team: { abbreviation: 'BUF' } },
        { homeAway: 'home', score: '14', team: { abbreviation: 'NE' } },
      ],
      broadcasts: [{ names: ['CBS'] }],
      situation: { shortDownDistanceText: '2nd & 5' },
    }],
  })),
};
const expectedGames = [
  { home: 'NE', away: 'BUF', homeScore: 14, awayScore: 0, state: 'live', status: '4:20 - 3rd', detail: '2nd & 5' },
  { home: 'NE', away: 'BUF', homeScore: 14, awayScore: 0, state: 'final', status: 'Final', detail: 'CBS' },
  { home: 'NE', away: 'BUF', homeScore: null, awayScore: null, state: 'upcoming', status: 'Sun 4:25 PM ET', detail: 'CBS' },
];

async function start(t, fetchCurrent) {
  const app = express();
  app.use('/api/lite/scores', createLiteScoresRouter({ fetchCurrent }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}/api/lite/scores`;
}

test('Lite scores use the current NFL week and return compact scores', async (t) => {
  let calls = 0;
  const url = await start(t, () => fetchStatisticsScoresEspnWeek({
    current: true,
    fetcher: async (upstream) => {
      assert.equal(upstream.search, '');
      calls++;
      return Response.json(scoreboard);
    },
  }));
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const data = await response.json();
  assert.equal(data.week, 6);
  assert.deepEqual(data.games, expectedGames);
  assert.equal(new Date(data.updatedAt).toISOString(), data.updatedAt);
  assert.deepEqual(await (await fetch(url)).json(), data);
  assert.equal(calls, 1);
});

test('Lite scores return an error when provider data is unavailable', async (t) => {
  const url = await start(t, async () => { throw new Error('upstream'); });
  const response = await fetch(url);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, 'scores_unavailable');
});

test('the Lite browser backup reads a scoreboard exactly as the server does', async (t) => {
  const type = (name, state, shortDetail, completed = false) => ({ ...scoreboard.events[0], id: name, status: { type: { name, state, shortDetail, completed } } });
  const board = { ...scoreboard, events: [
    ...scoreboard.events,
    type('STATUS_HALFTIME', 'in', 'Halftime'),
    type('STATUS_DELAYED', 'pre', 'Delayed'),
    type('STATUS_POSTPONED', 'post', 'Postponed', false),
    { id: 'empty', competitions: [] },
  ] };
  const url = await start(t, async () => ({ scoreboard: board, cache: { fetchedAt: new Date().toISOString() } }));
  const server = await (await fetch(url)).json();
  const browser = readScoreboard(board);
  assert.deepEqual([browser.week, browser.games], [server.week, server.games]);
});
