import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { createLiteLeagueRouter } from '../../server/liteLeagueHandlers.js';

const league = {
  name: 'Sunday League',
  sport: 'nfl',
  season: '2025',
  roster_positions: ['QB', 'RB', 'BN'],
  settings: { last_scored_leg: 5, playoff_week_start: 15, playoff_teams: 6 },
};

const fixtures = {
  '/league/123': league,
  '/league/124': null,
  '/state/nfl': { league_season: '2025', leg: 7 },
  '/league/123/users': [
    { user_id: 'owner1', display_name: 'Owner 1', metadata: { team_name: 'Sunday Stars' } },
    { user_id: 'owner2', display_name: 'Owner 2' },
  ],
  '/league/123/rosters': [
    { roster_id: 1, owner_id: 'owner1', starters: ['0', '82'], players: ['82', '83'], reserve: ['83'], taxi: ['84'], settings: { wins: 3, losses: 2, fpts: 520, fpts_decimal: 10 } },
    { roster_id: 2, owner_id: 'owner2', settings: { wins: 4, losses: 1, fpts: 430, fpts_decimal: 2 } },
    { roster_id: 3 },
  ],
  '/league/123/matchups/7': [
    { roster_id: 1, matchup_id: 1, points: 20, custom_points: 21, starters: ['81', '0'], players: ['81', '82'], starters_points: [20], players_points: { 82: 2 } },
    { roster_id: 2, matchup_id: 1, points: 12 },
    { roster_id: 3, matchup_id: 2 },
  ],
  '/players/nfl': {
    81: { full_name: 'Pat One', position: 'QB', team: 'DET', largeField: 'Do not send' },
    82: { full_name: 'Pat Two', position: 'RB', team: 'BUF' },
    83: { full_name: 'Pat Three', position: 'WR', team: 'NYG' },
    84: { first_name: 'Pat', last_name: 'Four', position: 'TE' },
  },
};

async function setup(t, { overrides = {} } = {}) {
  const calls = [];
  const app = express();
  app.use('/api/lite/leagues', createLiteLeagueRouter({
    fetchImpl: async (url) => {
      const path = new URL(url).pathname.replace('/v1', '');
      calls.push(path);
      const value = { ...fixtures, ...overrides }[path];
      return value === undefined ? new Response(null, { status: 502 }) : Response.json(value);
    },
  }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return {
    calls,
    get: (suffix = '123') => fetch(`http://127.0.0.1:${server.address().port}/api/lite/leagues/${suffix}`),
  };
}

test('Lite matchups use the current league week and return compact weekly scores', async (t) => {
  const { get, calls } = await setup(t);
  const [response, second] = await Promise.all([get(), get('123?view=matchups')]);
  assert.equal(response.status, 200);
  assert.equal(second.status, 200);
  const { name, week, teams } = await response.json();
  await second.json();
  assert.equal(new Set(calls).size, calls.length);
  assert.equal(name, league.name);
  assert.equal(week, 7);
  assert.deepEqual(teams[0], {
    id: '1', name: 'Sunday Stars', score: 21, opponentId: '2',
  });
  assert.ok(!calls.includes('/players/nfl'));
  assert.equal(teams[1].opponentId, '1');
  assert.deepEqual(teams[2], { id: '3', name: 'Roster 3', score: null, opponentId: null });
});

test('Lite standings skip player data and rosters use current lineup slots', async (t) => {
  const { get, calls } = await setup(t);
  const standings = await (await get('123?view=standings&week=5')).json();
  assert.equal(standings.week, 5);
  assert.deepEqual(standings.teams.slice(0, 2), [
    { id: '2', name: 'Owner 2', wins: 4, losses: 1, ties: 0, pointsFor: 430.02 },
    { id: '1', name: 'Sunday Stars', wins: 3, losses: 2, ties: 0, pointsFor: 520.1 },
  ]);
  assert.ok(!calls.includes('/state/nfl'));
  assert.ok(!calls.includes('/players/nfl'));
  const rosters = await (await get('123?view=rosters')).json();
  assert.deepEqual(rosters.teams[0].players.map(({ name, slot, points }) => [name, slot, points]), [
    ['Pat Two', 'RB', undefined],
    ['Pat Three', 'IR', undefined],
    ['Pat Four', 'TAXI', undefined],
  ]);
  assert.ok(!calls.some((path) => path.includes('/matchups/')));
});

test('Lite keeps the league on its last week during the NFL playoffs and the offseason', async (t) => {
  const states = [
    ...[1, 2, 3, 4].map((week) => ({ season: '2025', season_type: 'post', leg: week, week })),
    ...[0, 1].map((week) => ({ season: '2025', season_type: 'off', leg: week, week })),
  ];
  const settings = { ...league.settings, last_scored_leg: 17 };
  for (const state of states) {
    for (const ended of [{ ...settings, leg: 17 }, settings]) {
      const { get, calls } = await setup(t, {
        overrides: {
          '/state/nfl': state,
          '/league/123': { ...league, settings: ended },
          '/league/123/matchups/1': [],
          '/league/123/matchups/17': fixtures['/league/123/matchups/7'],
        },
      });
      assert.equal((await (await get()).json()).week, 17, `${state.season_type} week ${state.week}`);
      assert.ok(!calls.includes('/league/123/matchups/1'));
    }
  }
});

test('Lite rejects invalid inputs, reports missing leagues, and uses the league week when state fails', async (t) => {
  const { get, calls } = await setup(t, { overrides: { '/state/nfl': undefined } });
  assert.equal((await get('hello')).status, 400);
  assert.equal((await get('123?view=unknown')).status, 400);
  assert.equal((await get('123?week=0')).status, 400);
  assert.equal((await get('123?week=5&week=6')).status, 400);
  assert.deepEqual(calls, []);
  assert.equal((await get('124')).status, 404);
  assert.equal((await get('123?week=18')).status, 400);
  assert.equal((await get('123?week=3')).status, 502);
  assert.equal((await (await get('123?view=standings')).json()).week, 6);
});
