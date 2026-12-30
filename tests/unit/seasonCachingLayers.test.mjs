import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { createBalldontlieGateway } from '../../server/balldontlieGateway.js';
import { createFinishedGameDetailStore } from '../../server/finishedGameDetails.js';
import { sendCachedJson } from '../../server/httpCache.js';
import { createLiveGameSnapshotStore } from '../../server/liveGameSnapshots.js';
import { createLivePlaysArchive } from '../../server/livePlaysArchive.js';
import { createNflStatsStore } from '../../server/nflStatsStore.js';
import { createPlayerSeasonRouter, createPlayerSeasonService } from '../../server/playerSeasonHandlers.js';
import { createSeasonSyncWorker, isRegularSeasonActive } from '../../server/seasonSyncWorker.js';
import {
  computeScheduleAwareGamesTtlMs,
  fetchStatisticsScoresGames,
  fetchStatisticsScoresLiveWeek,
} from '../../server/statisticsScoresHandlers.js';
import { createTeamSeasonRouter, createTeamSeasonService } from '../../server/teamSeasonHandlers.js';

const GOAT_ENV = Object.freeze({
  GRIDSHIFT_BDL_API_KEY: 'test-goat-key',
  GRIDSHIFT_BDL_TIER: 'goat',
  GRIDSHIFT_BDL_EFFECTIVE_MAX_REQ_PER_MIN: '600',
});

function createMockReqRes({ query = {}, params = {}, path = '/', headers = {}, acceptGzip = false } = {}) {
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
    acceptsEncodings(encoding) {
      return acceptGzip && encoding === 'gzip' ? 'gzip' : false;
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
      captured.body = payload;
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

test('computeScheduleAwareGamesTtlMs distinguishes live, pregame, and idle Tue-Sat windows', () => {
  const nowMs = Date.parse('2026-10-07T16:00:00Z'); // Wednesday idle window
  assert.equal(
    computeScheduleAwareGamesTtlMs([{ id: 1, status: '05:12 - 2nd', date: '2026-10-07T15:00:00Z' }], nowMs),
    60_000,
  );
  assert.equal(
    computeScheduleAwareGamesTtlMs([{ id: 2, status: 'Scheduled', date: '2026-10-07T17:15:00Z' }], nowMs),
    5 * 60_000,
  );
  assert.equal(
    computeScheduleAwareGamesTtlMs([{ id: 3, status: 'Scheduled', date: '2026-10-11T17:00:00Z' }], nowMs),
    45 * 60_000,
  );
  assert.equal(
    computeScheduleAwareGamesTtlMs([{ id: 4, status: 'Final', date: '2026-10-04T17:00:00Z' }], nowMs),
    45 * 60_000,
  );
});

test('fetchStatisticsScoresGames and fetchStatisticsScoresLiveWeek persist SQLite weeks and short-circuit sealed seasons', async () => {
  const statsStore = createNflStatsStore({ databasePath: ':memory:' });
  const requests = [];
  const makeFetcher = () => async (url) => {
    requests.push(new URL(url).pathname + new URL(url).search);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: [
          {
            id: 701,
            season: 2024,
            week: 1,
            postseason: false,
            date: '2024-09-08T17:00:00Z',
            status: 'Final',
            home_team: { abbreviation: 'BUF', full_name: 'Buffalo Bills' },
            visitor_team: { abbreviation: 'ARI', full_name: 'Arizona Cardinals' },
            home_team_score: 34,
            visitor_team_score: 28,
          },
          {
            id: 702,
            season: 2024,
            week: 2,
            postseason: false,
            date: '2024-09-12T20:15:00Z',
            status: 'Final',
            home_team: { abbreviation: 'MIA', full_name: 'Miami Dolphins' },
            visitor_team: { abbreviation: 'BUF', full_name: 'Buffalo Bills' },
            home_team_score: 10,
            visitor_team_score: 31,
          },
        ],
        meta: { next_cursor: null },
      }),
    };
  };

  const gateway1 = createBalldontlieGateway({ env: GOAT_ENV, fetcher: makeFetcher() });
  const first = await fetchStatisticsScoresGames({ season: 2024, phase: 'regular', gateway: gateway1, env: GOAT_ENV, statsStore });
  assert.equal(first.games.length, 2);
  assert.equal(requests.length, 1);
  assert.equal(statsStore.getSeasonMeta(2024, 'regular')?.status, 'sealed');

  // Simulated restart with fresh gateway: reads directly from sealed SQLite with 0 upstream requests.
  const gateway2 = createBalldontlieGateway({
    env: GOAT_ENV,
    fetcher: async () => {
      throw new Error('Provider must not be called for sealed seasons');
    },
  });
  const second = await fetchStatisticsScoresGames({ season: 2024, phase: 'regular', gateway: gateway2, env: GOAT_ENV, statsStore });
  assert.equal(second.games.length, 2);
  assert.equal(second.cache.archived, true);

  const liveWeek = await fetchStatisticsScoresLiveWeek({
    season: 2024,
    phase: 'regular',
    week: 1,
    gateway: gateway2,
    env: GOAT_ENV,
    statsStore,
  });
  assert.equal(liveWeek.games.length, 1);
  assert.equal(liveWeek.games[0].id, 701);
  assert.equal(liveWeek.cache.archived, true);

  statsStore.close();
});

test('teamSeasonHandlers derives archived weekly team stats with 0 BDL calls and works without a BDL key', async () => {
  const archive = createLivePlaysArchive({ databasePath: ':memory:' });
  const statsStore = createNflStatsStore({ databasePath: ':memory:' });
  const nowMs = Date.parse('2026-10-20T18:00:00Z');

  statsStore.putWeek({
    season: 2026,
    phase: 'regular',
    week: 1,
    status: 'final',
    gameEndedAt: Date.parse('2026-09-13T21:00:00Z'),
    verified: true,
    games: [
      {
        id: 801,
        season: 2026,
        week: 1,
        postseason: false,
        date: '2026-09-13T17:00:00Z',
        status: 'Final',
        home_team: { abbreviation: 'BUF', full_name: 'Buffalo Bills' },
        visitor_team: { abbreviation: 'NYJ', full_name: 'New York Jets' },
        home_team_score: 28,
        visitor_team_score: 14,
      },
    ],
  });

  const archivedGame801 = { id: 801, season: 2026, week: 1, status: 'Final', date: '2026-09-13T17:00:00Z' };
  archive.put('scores-detail:2:801', {
    data: archivedGame801,
    game: archivedGame801,
    teamStats: [
      { team: { abbreviation: 'BUF' }, total_yards: 410, passing_yards: 290, rushing_yards: 120 },
      { team: { abbreviation: 'NYJ' }, total_yards: 265, passing_yards: 180, rushing_yards: 85 },
    ],
    playerStats: [],
  }, { gameEndedAt: Date.parse('2026-09-13T21:00:00Z'), verified: true });

  // No-key gateway must still succeed using archived team stats and SQLite weeks.
  const noKeyGateway = createBalldontlieGateway({
    env: {},
    fetcher: async () => {
      throw new Error('No upstream fetch should run without an API key');
    },
  });
  const snapshotStore = createLiveGameSnapshotStore({ gateway: noKeyGateway, archive, env: {}, now: () => nowMs });
  const service = createTeamSeasonService({
    gateway: noKeyGateway,
    snapshotStore,
    archive,
    statsStore,
    env: {},
    now: () => nowMs,
  });

  const rows = await service.leagueTeamStats(2026, [
    {
      id: 801,
      season: 2026,
      week: 1,
      postseason: false,
      date: '2026-09-13T17:00:00Z',
      status: 'Final',
    },
  ]);
  assert.equal(rows.length, 2);
  assert.ok(statsStore.getWeekTeamStats(2026, 1)?.rows?.length === 2);

  statsStore.close();
  archive.close();
});

test('sendCachedJson gunzips precompressed snapshots for non-gzip clients and router honors ETag/304', async () => {
  const compressed = gzipSync(Buffer.from('{"ok":true,"sample":42}', 'utf8'));
  const plainCtx = createMockReqRes({ acceptGzip: false });
  sendCachedJson(plainCtx.req, plainCtx.res, { gzipBody: compressed, cacheControl: 'public, max-age=60' });
  assert.equal(plainCtx.captured.headers['content-encoding'], undefined);
  assert.equal(Buffer.from(plainCtx.captured.body).toString('utf8'), '{"ok":true,"sample":42}');

  const gzipCtx = createMockReqRes({ acceptGzip: true });
  sendCachedJson(gzipCtx.req, gzipCtx.res, { gzipBody: compressed, cacheControl: 'public, max-age=60' });
  assert.equal(gzipCtx.captured.headers['content-encoding'], 'gzip');
  assert.equal(Buffer.compare(gzipCtx.captured.body, compressed), 0);

  const archive = createLivePlaysArchive({ databasePath: ':memory:' });
  const statsStore = createNflStatsStore({ databasePath: ':memory:' });
  const nowMs = Date.parse('2026-10-20T18:00:00Z');
  const game = {
    id: 901,
    season: 2024,
    week: 1,
    postseason: false,
    date: '2024-09-08T17:00:00Z',
    status: 'Final',
    home_team: { abbreviation: 'BUF', full_name: 'Buffalo Bills' },
    visitor_team: { abbreviation: 'ARI', full_name: 'Arizona Cardinals' },
    home_team_score: 34,
    visitor_team_score: 28,
  };
  statsStore.putWeek({ season: 2024, phase: 'regular', week: 1, status: 'final', verified: true, games: [game] });
  statsStore.putSeasonMeta({ season: 2024, phase: 'regular', status: 'sealed', currentWeek: 1 });
  statsStore.putWeekTeamStats({
    season: 2024,
    week: 1,
    gameCount: 1,
    verified: true,
    rows: [
      { team: { abbreviation: 'BUF' }, total_yards: 390, passing_yards: 260, rushing_yards: 130, net_passing_yards: 250 },
      { team: { abbreviation: 'ARI' }, total_yards: 300, passing_yards: 190, rushing_yards: 110, net_passing_yards: 180 },
    ],
  });
  archive.put('scores-detail:2:901', {
    data: game,
    game,
    teamStats: [
      { team: { abbreviation: 'BUF' }, total_yards: 390, passing_yards: 260, rushing_yards: 130 },
      { team: { abbreviation: 'ARI' }, total_yards: 300, passing_yards: 190, rushing_yards: 110 },
    ],
    playerStats: [
      {
        player: { id: 17, first_name: 'Josh', last_name: 'Allen', position_abbreviation: 'QB' },
        team: { abbreviation: 'BUF' },
        passing_yards: 260,
        passing_touchdowns: 2,
      },
    ],
  }, { gameEndedAt: Date.parse('2024-09-08T21:00:00Z'), verified: true });
  archive.put('901:2', {
    data: [{ id: 'p1', period: 1, clock_display: '10:00', text: 'Touchdown BUF', wallclock: '2024-09-08T17:10:00Z' }],
    meta: { next_cursor: null },
  }, { gameEndedAt: Date.parse('2024-09-08T21:00:00Z'), verified: true });

  const gateway = createBalldontlieGateway({ env: GOAT_ENV, fetcher: async () => ({ ok: true, status: 200, json: async () => ({ data: [], meta: null }) }) });
  const snapshotStore = createLiveGameSnapshotStore({ gateway, archive, env: GOAT_ENV, now: () => nowMs });
  const gameDetails = createFinishedGameDetailStore({ gateway, snapshotStore, archive, env: GOAT_ENV, now: () => nowMs });
  const teamService = createTeamSeasonService({ gateway, snapshotStore, archive, statsStore, env: GOAT_ENV, now: () => nowMs, gameDetails });

  const storedCount = await teamService.buildAndStoreTeamSnapshots({ season: 2024, games: [game] });
  assert.equal(storedCount, 2);
  const storedSnap = statsStore.getSnapshot('team-season', '2024:BUF');
  assert.equal(storedSnap.verified, true);

  const router = createTeamSeasonRouter({ service: teamService, now: () => nowMs });
  const seasonHandler = getRouteHandler(router, '/season');

  const hitPlain = createMockReqRes({ query: { season: '2024', team: 'BUF' }, acceptGzip: false });
  await seasonHandler(hitPlain.req, hitPlain.res);
  assert.equal(hitPlain.captured.statusCode, 200);
  assert.match(hitPlain.captured.headers['cache-control'], /^public, max-age=86400, s-maxage=2592000/);
  assert.equal(hitPlain.captured.headers['content-encoding'], undefined);
  const decoded = JSON.parse(Buffer.from(hitPlain.captured.body).toString('utf8'));
  assert.equal(decoded.team, 'BUF');

  const etag = hitPlain.captured.headers.etag;
  const hit304 = createMockReqRes({ query: { season: '2024', team: 'BUF' }, headers: { 'If-None-Match': etag } });
  await seasonHandler(hit304.req, hit304.res);
  assert.equal(hit304.captured.statusCode, 304);

  // Also check Sleeper persistence + gzipped player-season snapshot storage.
  const sleeperCalls = [];
  const sleeperFetch = async (url) => {
    sleeperCalls.push(url);
    if (url.includes('/v1/state/nfl')) {
      return { ok: true, json: async () => ({ season: '2025', week: 1, season_type: 'regular' }) };
    }
    const weekMatch = /\/stats\/nfl\/2024\/(\d+)/.exec(url);
    const week = weekMatch ? Number(weekMatch[1]) : 1;
    return {
      ok: true,
      json: async () => week === 1 ? [{ player_id: '4984', player: { first_name: 'Josh', last_name: 'Allen', position: 'QB', team: 'BUF' }, team: 'BUF', stats: { pts_ppr: 28.4, pass_yd: 260 } }] : [],
    };
  };
  const playerService = createPlayerSeasonService({
    fetchImpl: sleeperFetch,
    gateway,
    snapshotStore,
    archive,
    statsStore,
    env: GOAT_ENV,
    now: () => nowMs,
    gameDetails,
  });
  const playerRouter = createPlayerSeasonRouter({ service: playerService, now: () => nowMs });
  const playerHandler = getRouteHandler(playerRouter, '/season');
  const pHit = createMockReqRes({ query: { season: '2024', team: 'BUF', name: 'Josh Allen', position: 'QB', sleeperId: '4984' } });
  await playerHandler(pHit.req, pHit.res);
  assert.equal(pHit.captured.statusCode, 200);
  assert.ok(statsStore.getSleeperWeek(2024, 1));
  assert.ok(statsStore.getSnapshot('player-season', '2024:BUF:4984:QB'));

  statsStore.close();
  archive.close();
});

test('seasonSyncWorker runs only during active regular season, checks RPM headroom, warms games sequentially, and builds snapshots', async () => {
  const kickoffs = [
    { id: 1, season: 2026, week: 1, postseason: false, kickoff: '2026-09-10T20:20:00Z', status: 'Final' },
    { id: 2, season: 2026, week: 18, postseason: false, kickoff: '2027-01-03T18:00:00Z', status: 'Scheduled' },
  ];
  assert.equal(
    isRegularSeasonActive({ seasonSchedule: { games: kickoffs }, nowMs: Date.parse('2026-05-01T12:00:00Z') }),
    false,
  );
  assert.equal(
    isRegularSeasonActive({ seasonSchedule: { games: kickoffs }, nowMs: Date.parse('2026-10-15T12:00:00Z') }),
    true,
  );
  assert.equal(
    isRegularSeasonActive({ seasonSchedule: { games: kickoffs }, nowMs: Date.parse('2027-01-15T12:00:00Z') }),
    false,
  );

  const archive = createLivePlaysArchive({ databasePath: ':memory:' });
  const statsStore = createNflStatsStore({ databasePath: ':memory:' });
  const inSeasonMs = Date.parse('2026-10-15T12:00:00Z');
  const offseasonMs = Date.parse('2026-05-01T12:00:00Z');

  statsStore.putWeek({
    season: 2026,
    phase: 'regular',
    week: 1,
    status: 'final',
    games: [
      {
        id: 1001,
        season: 2026,
        week: 1,
        postseason: false,
        date: '2026-09-10T20:20:00Z',
        status: 'Final',
        home_team: { abbreviation: 'BUF', full_name: 'Buffalo Bills' },
        visitor_team: { abbreviation: 'KC', full_name: 'Kansas City Chiefs' },
        home_team_score: 27,
        visitor_team_score: 24,
      },
      {
        id: 1002,
        season: 2026,
        week: 6,
        postseason: false,
        date: '2026-10-18T17:00:00Z',
        status: 'Scheduled',
        home_team: { abbreviation: 'LAR', full_name: 'Los Angeles Rams' },
        visitor_team: { abbreviation: 'SF', full_name: 'San Francisco 49ers' },
      },
    ],
  });

  const warmedIds = [];
  let rebuiltCalls = 0;
  const gateway = createBalldontlieGateway({
    env: GOAT_ENV,
    fetcher: async () => ({ ok: true, status: 200, json: async () => ({ data: [], meta: null }) }),
  });

  const offWorker = createSeasonSyncWorker({
    config: { enabled: true, intervalMs: 60_000, initialDelayMs: 0, maxGamesPerTick: 2, gameDelayMs: 0, minRemainingRpm: 20 },
    gateway,
    archive,
    statsStore,
    seasonSchedule: { season: 2026, games: kickoffs },
    now: () => offseasonMs,
    sleep: async () => {},
  });
  assert.equal((await offWorker.tick()).skipped, 'outside-regular-season');

  const lowHeadroomGateway = {
    supports: () => true,
    getStatus: () => ({ rateLimit: { cooldownActive: false, remainingRequests: 5 } }),
  };
  const pausedWorker = createSeasonSyncWorker({
    config: { enabled: true, intervalMs: 60_000, initialDelayMs: 0, maxGamesPerTick: 2, gameDelayMs: 0, minRemainingRpm: 20 },
    gateway: lowHeadroomGateway,
    archive,
    statsStore,
    seasonSchedule: { season: 2026, games: kickoffs },
    now: () => inSeasonMs,
  });
  assert.equal((await pausedWorker.tick()).skipped, 'rate-limit-headroom');

  const worker = createSeasonSyncWorker({
    config: { enabled: true, intervalMs: 60_000, initialDelayMs: 0, maxGamesPerTick: 1, gameDelayMs: 0, minRemainingRpm: 20 },
    gateway,
    archive,
    statsStore,
    gameDetails: {
      async get({ gameId }) {
        warmedIds.push(gameId);
      },
    },
    teamSeasonService: {
      async leagueTeamStats() {
        return [{ team: { abbreviation: 'BUF' } }];
      },
      async buildAndStoreTeamSnapshots() {
        rebuiltCalls += 1;
        return 2;
      },
    },
    playerSeasonService: {
      async warmCompletedWeeks() {
        return 1;
      },
    },
    seasonSchedule: { season: 2026, games: kickoffs },
    env: GOAT_ENV,
    now: () => inSeasonMs,
    sleep: async () => {},
  });

  const res = await worker.tick();
  assert.equal(res.warmed, 1);
  assert.equal(res.snapshots, 2);
  assert.deepEqual(warmedIds, [1001]);
  assert.equal(rebuiltCalls, 1);

  statsStore.close();
  archive.close();
});

test('stored playoff rounds: a finished round looks for the next one, and the Super Bowl reads either feed week', async () => {
  const statsStore = createNflStatsStore({ databasePath: ':memory:' });
  const env = { GRIDSHIFT_BDL_API_KEY: 'key', GRIDSHIFT_BDL_TIER: 'goat', GRIDSHIFT_BDL_EFFECTIVE_MAX_REQ_PER_MIN: '600' };
  const makeGame = (id, week, postseason, date, status = 'Final') => ({
    id, season: 2026, week, postseason, date, status,
    home_team: { abbreviation: 'NE' }, visitor_team: { abbreviation: 'SEA' }, home_team_score: 13, visitor_team_score: 29,
  });
  const store = (phase, week, games, verified) => statsStore.putWeek({
    season: 2026, phase, week, games, status: verified ? 'sealed' : 'active', gameEndedAt: Date.parse(games[0].date), verified,
  });
  // A canceled game never goes final and must not hold back the playoffs.
  store('regular', 17, [makeGame(17, 17, false, '2027-01-03T18:00:00Z', 'Canceled')], false);
  store('regular', 18, [makeGame(18, 18, false, '2027-01-10T18:00:00Z')], true);
  store('postseason', 1, [makeGame(101, 1, true, '2027-01-16T18:00:00Z')], true);

  const nowMs = Date.now() + 60 * 60_000;
  const requests = [];
  const result = await fetchStatisticsScoresGames({
    season: 2026, phase: 'regular', env, statsStore, now: () => Math.max(nowMs, Date.parse('2027-01-20T18:00:00Z')),
    fetcher: async (url) => {
      const params = new URL(url).searchParams;
      requests.push(params.getAll('season_type[]').join());
      const data = params.getAll('season_type[]').join() === '3'
        ? [makeGame(101, 1, true, '2027-01-16T18:00:00Z'), makeGame(102, 2, true, '2027-01-23T18:00:00Z', 'Scheduled')]
        : [];
      return { ok: true, status: 200, json: async () => ({ data }) };
    },
  });
  assert.ok(requests.includes('3'));
  assert.deepEqual(result.games.filter((game) => game.postseason).map((game) => game.id), [101, 102]);

  store('postseason', 5, [makeGame(105, 5, true, '2027-02-14T23:30:00Z')], true);
  const superBowl = await fetchStatisticsScoresLiveWeek({
    season: 2026, phase: 'postseason', week: 4, env, statsStore,
    fetcher: async () => { throw new Error('the stored round must answer'); },
  });
  assert.deepEqual(superBowl.games.map((game) => game.id), [105]);
});
