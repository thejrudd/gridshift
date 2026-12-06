import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import {
  isWithinTimeWindow,
  msUntilWindowStart,
  parseBackfillArgs,
  runHistoryBackfill,
} from '../../server/backfillHistoryCli.js';
import { createBalldontlieGateway } from '../../server/balldontlieGateway.js';
import { createHistoryRouter, createHistoryService } from '../../server/historyHandlers.js';
import { createLivePlaysArchive } from '../../server/livePlaysArchive.js';
import { createNflStatsStore } from '../../server/nflStatsStore.js';

const GOAT_ENV = Object.freeze({
  GRIDSHIFT_BDL_API_KEY: 'test-goat-key',
  GRIDSHIFT_BDL_TIER: 'goat',
  GRIDSHIFT_BDL_EFFECTIVE_MAX_REQ_PER_MIN: '600',
});

function createMockReqRes({ query = {}, params = {}, path = '/', headers = {} } = {}) {
  const normalizedHeaders = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const captured = { statusCode: 200, headers: {}, body: null, ended: false };
  const req = {
    query,
    params,
    path,
    headers: normalizedHeaders,
    ip: '127.0.0.1',
    get(name) {
      return this.headers[String(name).toLowerCase()];
    },
    acceptsEncodings() {
      return false;
    },
  };
  const res = {
    status(code) {
      captured.statusCode = code;
      return this;
    },
    set(key, value) {
      if (key && typeof key === 'object') {
        for (const [k, v] of Object.entries(key)) {
          captured.headers[k.toLowerCase()] = v;
        }
      } else {
        captured.headers[String(key).toLowerCase()] = value;
      }
      return this;
    },
    json(payload) {
      captured.body = payload;
      return this;
    },
    send(payload) {
      captured.body = Buffer.isBuffer(payload) ? JSON.parse(payload.toString('utf8')) : payload;
      return this;
    },
    end() {
      captured.ended = true;
      return this;
    },
  };
  return { req, res, captured };
}

function getRouteHandler(router, path) {
  const layer = router.stack.find((entry) => entry.route?.path === path);
  assert.ok(layer, `Expected route ${path}`);
  const handlers = layer.route.stack.map((item) => item.handle);
  return async (req, res) => {
    let idx = 0;
    const next = async (err) => {
      if (err) throw err;
      const fn = handlers[idx];
      idx += 1;
      if (fn) await fn(req, res, next);
    };
    await next();
  };
}

test('backfillHistoryCli enforces 02:00-06:00 America/Chicago across CST and CDT and parses CLI args', () => {
  // Winter (CST = UTC-6): 08:30Z = 02:30 CST (inside), 07:30Z = 01:30 CST (30m before 02:00).
  assert.equal(isWithinTimeWindow(Date.parse('2025-01-15T08:30:00Z')), true);
  assert.equal(isWithinTimeWindow(Date.parse('2025-01-15T07:30:00Z')), false);
  assert.equal(msUntilWindowStart(Date.parse('2025-01-15T07:30:00Z')), 30 * 60_000);

  // Summer (CDT = UTC-5): 07:30Z = 02:30 CDT (inside), 11:30Z = 06:30 CDT (outside).
  assert.equal(isWithinTimeWindow(Date.parse('2025-07-15T07:30:00Z')), true);
  assert.equal(isWithinTimeWindow(Date.parse('2025-07-15T11:30:00Z')), false);

  const parsed = parseBackfillArgs(['--from=2002', '--to=2025', '--no-wait', '--rpm=20', '--window=02:00-06:00']);
  assert.equal(parsed.from, 2002);
  assert.equal(parsed.to, 2025);
  assert.equal(parsed.noWait, true);
  assert.equal(parsed.rpm, 20);
  assert.equal(parsed.start, '02:00');
  assert.equal(parsed.end, '06:00');
});

test('runHistoryBackfill pauses cleanly outside the window and resumes checkpoints across runs', async () => {
  const statsStore = createNflStatsStore({ databasePath: ':memory:' });
  const archive = createLivePlaysArchive({ databasePath: ':memory:' });
  let clockMs = Date.parse('2026-06-15T16:00:00Z'); // 11:00 CDT (outside 02:00-06:00)

  const requests = [];
  const gateway = createBalldontlieGateway({
    env: GOAT_ENV,
    fetcher: async (url) => {
      const u = new URL(url);
      requests.push(u.pathname);
      if (u.pathname === '/nfl/v1/games') {
        const s = Number(u.searchParams.get('seasons[]'));
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              { id: s * 10 + 1, season: s, week: 1, postseason: false, status: 'Final', date: `${s}-09-10T17:00:00Z` },
              { id: s * 10 + 2, season: s, week: 2, postseason: false, status: 'Final', date: `${s}-09-17T17:00:00Z` },
            ],
            meta: { next_cursor: null },
          }),
        };
      }
      if (u.pathname === '/nfl/v1/standings') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [{ team: { abbreviation: 'BUF', full_name: 'Buffalo Bills', conference: 'AFC', division: 'East' }, wins: 11, losses: 6, points_for: 450, points_against: 310 }],
            meta: { next_cursor: null },
          }),
        };
      }
      if (u.pathname === '/nfl/v1/season_stats') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: u.searchParams.get('postseason') === 'false'
              ? [{ player: { id: 17, first_name: 'Josh', last_name: 'Allen', position_abbreviation: 'QB' }, team: { abbreviation: 'BUF' }, games_played: 17, passing_yards: 4300 }]
              : [],
            meta: { next_cursor: null },
          }),
        };
      }
      if (u.pathname === '/nfl/v1/team_stats') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: [{ game: { id: 20231, week: 1 }, team: { abbreviation: 'BUF' }, total_yards: 400 }], meta: { next_cursor: null } }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ data: [], meta: null }) };
    },
  });

  // 1. Outside window + --no-wait pauses immediately with 0 requests.
  const paused = await runHistoryBackfill({
    args: { from: 2023, to: 2023, noWait: true },
    gateway,
    archive,
    statsStore,
    now: () => clockMs,
    sleep: async () => {},
    log: () => {},
  });
  assert.equal(paused.status, 'paused');
  assert.equal(requests.length, 0);

  // 2. Seed partial PBP resume cursor past first game so only game #2 warms inside window.
  clockMs = Date.parse('2026-06-15T08:00:00Z'); // 03:00 CDT (inside window)
  statsStore.setBackfillProgress('season-pbp:2023', { status: 'in_progress', cursor: '20231' });
  const warmed = [];
  let snapshotsBuilt = 0;

  const completed = await runHistoryBackfill({
    args: { from: 2023, to: 2023, pbpFrom: 2022, rpm: 600 },
    gateway,
    archive,
    statsStore,
    gameDetails: {
      async get({ gameId }) {
        warmed.push(gameId);
      },
    },
    teamSeasonService: {
      async buildAndStoreTeamSnapshots() {
        snapshotsBuilt += 1;
        return 32;
      },
    },
    now: () => clockMs,
    sleep: async () => {},
    log: () => {},
  });
  assert.equal(completed.status, 'completed');
  assert.equal(completed.seasonsProcessed, 1);
  assert.deepEqual(warmed, [20232]);
  assert.equal(completed.snapshotsBuilt, 32);
  assert.equal(snapshotsBuilt, 1);
  assert.equal(statsStore.getBackfillProgress('season-pbp:2023')?.status, 'done');

  // 3. Re-running completed season hits all done checkpoints and makes 0 requests.
  const reqBeforeRerun = requests.length;
  const rerun = await runHistoryBackfill({
    args: { from: 2023, to: 2023, rpm: 600 },
    gateway,
    archive,
    statsStore,
    now: () => clockMs,
    sleep: async () => {},
    log: () => {},
  });
  assert.equal(rerun.status, 'completed');
  assert.equal(requests.length, reqBeforeRerun);

  statsStore.close();
  archive.close();
});

test('historyHandlers router serves historical search with 0 BDL calls, caches profiles and gamelogs, and hides provider names on no-key errors', async () => {
  const statsStore = createNflStatsStore({ databasePath: ':memory:' });
  const nowMs = Date.parse('2026-10-15T12:00:00Z');

  statsStore.putTeamSeasonStats(2007, [
    { team: { abbreviation: 'NE', full_name: 'New England Patriots', conference: 'AFC', division: 'East' }, wins: 16, losses: 0, points_for: 589, points_against: 274 },
    { team: { abbreviation: 'NYG', full_name: 'New York Giants', conference: 'NFC', division: 'East' }, wins: 10, losses: 6, points_for: 373, points_against: 351 },
  ]);
  statsStore.putPlayerSeasonStats(2007, [
    {
      player: { id: 12, first_name: 'Tom', last_name: 'Brady', position_abbreviation: 'QB', jersey_number: '12' },
      team: { abbreviation: 'NE' },
      games_played: 16,
      passing_yards: 4806,
      passing_touchdowns: 50,
    },
    {
      player: { id: 10, first_name: 'Eli', last_name: 'Manning', position_abbreviation: 'QB', jersey_number: '10' },
      team: { abbreviation: 'NYG' },
      games_played: 16,
      passing_yards: 3336,
      passing_touchdowns: 23,
    },
  ]);

  let upstreamCalls = 0;
  const gateway = createBalldontlieGateway({
    env: GOAT_ENV,
    fetcher: async (url) => {
      upstreamCalls += 1;
      const u = new URL(url);
      if (u.pathname === '/nfl/v1/stats') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [{ game: { id: 55, week: 1 }, passing_yards: 297, passing_touchdowns: 3 }],
            meta: { next_cursor: null },
          }),
        };
      }
      throw new Error(`Unexpected path ${u.pathname}`);
    },
  });

  const service = createHistoryService({ gateway, statsStore, env: GOAT_ENV, now: () => nowMs });
  const router = createHistoryRouter({ service, now: () => nowMs });

  const seasonsHandler = getRouteHandler(router, '/seasons');
  const seasonsCtx = createMockReqRes({ path: '/seasons' });
  await seasonsHandler(seasonsCtx.req, seasonsCtx.res);
  assert.equal(seasonsCtx.captured.statusCode, 200);
  assert.equal(seasonsCtx.captured.body.minSeason, 2002);
  assert.equal(seasonsCtx.captured.body.pbpMinSeason, 2022);

  // /search runs strictly against SQLite (0 BDL calls).
  const callsBeforeSearch = upstreamCalls;
  const searchHandler = getRouteHandler(router, '/search');

  const retiredSearch = createMockReqRes({ query: { q: 'Tom Brady' } });
  await searchHandler(retiredSearch.req, retiredSearch.res);
  assert.equal(retiredSearch.captured.body.players[0].id, 'bdl-12');
  assert.equal(retiredSearch.captured.body.answer.kind, 'playerStat');

  const leadersSearch = createMockReqRes({ query: { q: '', season: '2007', stats: 'pass_yd', teams: 'NYG' } });
  await searchHandler(leadersSearch.req, leadersSearch.res);
  assert.equal(leadersSearch.captured.body.answer.kind, 'leaders');
  assert.equal(leadersSearch.captured.body.answer.rows[0].rank, 2);

  const standingsSearch = createMockReqRes({ query: { q: '', season: '2007', divisions: 'AFC East' } });
  await searchHandler(standingsSearch.req, standingsSearch.res);
  assert.equal(standingsSearch.captured.body.answer.kind, 'standings');
  assert.equal(standingsSearch.captured.body.answer.rows[0].teamId, 'NE');
  assert.equal(upstreamCalls, callsBeforeSearch);

  const standingsHandler = getRouteHandler(router, '/standings');
  const standingsCtx = createMockReqRes({ query: { season: '2007' } });
  await standingsHandler(standingsCtx.req, standingsCtx.res);
  assert.equal(standingsCtx.captured.body.source, 'archive');
  assert.match(standingsCtx.captured.headers['cache-control'], /^public, max-age=86400, s-maxage=2592000/);

  const playerHandler = getRouteHandler(router, '/player/:bdlPlayerId');
  const playerCtx = createMockReqRes({ params: { bdlPlayerId: 'bdl-12' } });
  await playerHandler(playerCtx.req, playerCtx.res);
  assert.equal(playerCtx.captured.body.bdlPlayerId, 12);
  assert.equal(playerCtx.captured.body.career.passYd, 4806);

  // First gamelog hit fetches once and caches a gzipped snapshot; second hit serves 304/0 upstream calls.
  const gamelogHandler = getRouteHandler(router, '/player/:bdlPlayerId/gamelog');
  const gamelogCtx1 = createMockReqRes({ params: { bdlPlayerId: '12' }, query: { season: '2007' } });
  await gamelogHandler(gamelogCtx1.req, gamelogCtx1.res);
  assert.equal(gamelogCtx1.captured.body.games.length, 1);
  const gamelogEtag = gamelogCtx1.captured.headers.etag;
  assert.ok(gamelogEtag);

  const gamelogCtx2 = createMockReqRes({
    params: { bdlPlayerId: '12' },
    query: { season: '2007' },
    headers: { 'If-None-Match': gamelogEtag },
  });
  await gamelogHandler(gamelogCtx2.req, gamelogCtx2.res);
  assert.equal(gamelogCtx2.captured.statusCode, 304);
  assert.equal(upstreamCalls, callsBeforeSearch + 1);

  // No-key mode must never leak provider names ("BALLDONTLIE" / "BDL").
  const emptyStore = createNflStatsStore({ databasePath: ':memory:' });
  const noKeyRouter = createHistoryRouter({
    gateway: createBalldontlieGateway({ env: {}, fetcher: async () => { throw new Error('must not fetch'); } }),
    statsStore: emptyStore,
    env: {},
    now: () => nowMs,
  });
  const noKeyStandings = getRouteHandler(noKeyRouter, '/standings');
  const noKeyCtx1 = createMockReqRes({ query: { season: '2005' } });
  await noKeyStandings(noKeyCtx1.req, noKeyCtx1.res);
  assert.equal(noKeyCtx1.captured.statusCode, 404);
  assert.doesNotMatch(noKeyCtx1.captured.body.error, /balldontlie|bdl/i);

  const noKeyGamelog = getRouteHandler(noKeyRouter, '/player/:bdlPlayerId/gamelog');
  const noKeyCtx2 = createMockReqRes({ params: { bdlPlayerId: '12' }, query: { season: '2005' } });
  await noKeyGamelog(noKeyCtx2.req, noKeyCtx2.res);
  assert.equal(noKeyCtx2.captured.statusCode, 503);
  assert.doesNotMatch(noKeyCtx2.captured.body.error, /balldontlie|bdl/i);

  emptyStore.close();
  statsStore.close();
});

test('live standings read division and conference records sent as text', async () => {
  const gateway = {
    supports: () => true,
    request: async () => ({
      payload: {
        data: [{
          team: { abbreviation: 'NE', full_name: 'New England Patriots', conference: 'AFC', division: 'EAST' },
          wins: 14,
          losses: 2,
          points_for: 518,
          points_against: 313,
          division_record: '5-1',
          conference_record: '10-2',
        }],
      },
      freshness: { stale: false },
    }),
  };
  const service = createHistoryService({ gateway, statsStore: null, env: GOAT_ENV, now: () => Date.parse('2026-12-06T12:00:00Z') });
  const payload = await service.standings({ season: '2010' });
  assert.equal(payload.source, 'live');
  const ne = payload.teams[0];
  assert.equal(ne.division, 'AFC East');
  assert.equal(ne.divisionRecord, '5-1');
  assert.equal(ne.conferenceRecord, '10-2');
});
