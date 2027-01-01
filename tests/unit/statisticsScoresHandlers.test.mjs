import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createStatisticsScoresRouter,
  fetchStatisticsScoresEspnWeek,
  fetchStatisticsScoresGameDetail,
  fetchStatisticsScoresGamePlays,
  fetchStatisticsScoresLatestPlay,
  fetchStatisticsScoresGames,
  fetchStatisticsScoresLiveWeek,
  fetchStatisticsScoresWeekExport,
  resetEspnScoreboardPause,
  getStatisticsScoresConfigStatus,
  validateStatisticsScoresLiveWeekQuery,
} from '../../server/statisticsScoresHandlers.js';
import { createLiveGameSnapshotStore } from '../../server/liveGameSnapshots.js';
import { createLivePlaysArchive } from '../../server/livePlaysArchive.js';

const TEST_BDL_ENV = Object.freeze({
  GRIDSHIFT_BDL_API_KEY: 'server-key',
  GRIDSHIFT_BDL_TIER: 'goat',
  GRIDSHIFT_BDL_EFFECTIVE_MAX_REQ_PER_MIN: '600',
});

test('selected-week live Scores rejects unbounded query shapes before provider work', () => {
  assert.deepEqual(
    validateStatisticsScoresLiveWeekQuery({ season: '2026', phase: 'regular', week: '4' }),
    { season: 2026, phase: 'regular', week: 4 },
  );
  assert.throws(
    () => validateStatisticsScoresLiveWeekQuery({ season: '2026,2027', phase: 'regular', week: '4' }),
    /Valid season, phase, and week/,
  );
  assert.deepEqual(
    validateStatisticsScoresLiveWeekQuery({ season: '2026', phase: 'postseason', week: '4' }),
    { season: 2026, phase: 'postseason', week: 4 },
  );
  assert.throws(
    () => validateStatisticsScoresLiveWeekQuery({ season: '2026', phase: 'postseason', week: '5' }),
    /Valid season, phase, and week/,
  );
  assert.throws(
    () => validateStatisticsScoresLiveWeekQuery({ season: '2026', phase: 'regular', week: '999' }),
    /Valid season, phase, and week/,
  );
});

test('each playoff round asks the live provider for postseason games only', async () => {
  const requests = [];
  for (const week of [1, 2, 3, 4]) {
    await fetchStatisticsScoresLiveWeek({
      season: 2191, phase: 'postseason', week, env: { ...TEST_BDL_ENV },
      fetcher: async (url) => {
        requests.push(new URL(url).searchParams);
        return { ok: true, status: 200, json: async () => ({ data: [] }) };
      },
    });
  }
  assert.deepEqual(requests.map((params) => params.getAll('weeks[]')), [['1'], ['2'], ['3'], ['4', '5']]);
  assert.ok(requests.every((params) => params.getAll('season_type[]').join() === '3'));
});

test('each playoff round reads the ESPN postseason, and the Super Bowl skips the Pro Bowl week', async () => {
  const matchup = (away, home) => ({ competitions: [{ competitors: [
    { homeAway: 'away', team: { abbreviation: away } }, { homeAway: 'home', team: { abbreviation: home } },
  ] }] });
  const run = async (season, byWeek) => {
    const weeks = [];
    const boards = [];
    for (const week of [1, 2, 3, 4]) {
      const result = await fetchStatisticsScoresEspnWeek({
        season, phase: 'postseason', week,
        fetcher: async (url) => {
          assert.equal(url.searchParams.get('seasontype'), '3');
          weeks.push(url.searchParams.get('week'));
          return { ok: true, status: 200, json: async () => ({ events: byWeek[url.searchParams.get('week')] ?? [] }) };
        },
      });
      boards.push(result.scoreboard.events[0]?.competitions[0].competitors[0].team.abbreviation);
    }
    return { weeks, boards };
  };
  const early = { 1: [matchup('BUF', 'JAX')], 2: [matchup('HOU', 'NE')], 3: [matchup('LAR', 'SEA')] };
  assert.deepEqual(await run(2188, { ...early, 4: [matchup('NFC', 'AFC')], 5: [matchup('SEA', 'NE')] }),
    { weeks: ['1', '2', '3', '4', '5'], boards: ['BUF', 'HOU', 'LAR', 'SEA'] });
  assert.deepEqual(await run(2189, { ...early, 4: [matchup('SEA', 'NE')] }),
    { weeks: ['1', '2', '3', '4'], boards: ['BUF', 'HOU', 'LAR', 'SEA'] });
});

test('playoff game detail reads postseason stats and plays', async () => {
  const types = {};
  const result = await fetchStatisticsScoresGameDetail({
    gameId: 990011, phase: 'postseason', env: { ...TEST_BDL_ENV },
    fetcher: async (url) => {
      const parsed = new URL(url);
      types[parsed.pathname] = parsed.searchParams.get('season_type');
      const data = parsed.pathname.endsWith('/990011') ? { id: 990011, status: 'Final' } : [];
      return { ok: true, status: 200, json: async () => ({ data }) };
    },
  });
  assert.equal(result.phase, 'postseason');
  assert.equal(types['/nfl/v1/stats'], '3');
  assert.equal(types['/nfl/v1/team_stats'], '3');
  assert.equal(types['/nfl/v1/plays'], '3');
});

test('Statistics Scores aggregates paginated BALLDONTLIE detail with the correct preseason filters', async () => {
  const requests = [];
  const result = await fetchStatisticsScoresGameDetail({
    gameId: 887766,
    phase: 'preseason',
    env: { ...TEST_BDL_ENV },
    fetcher: async (url, options) => {
      requests.push({ url: new URL(url), options });
      const requestUrl = new URL(url);
      const cursor = requestUrl.searchParams.get('cursor');
      if (requestUrl.pathname === '/nfl/v1/games/887766') {
        return { ok: true, status: 200, json: async () => ({ data: { id: 887766, status: 'Final' } }) };
      }
      if (requestUrl.pathname === '/nfl/v1/stats') {
        return {
          ok: true,
          status: 200,
          json: async () => cursor
            ? { data: [{ player: { id: 2 } }], meta: { next_cursor: null } }
            : { data: [{ player: { id: 1 } }], meta: { next_cursor: 12 } },
        };
      }
      if (requestUrl.pathname === '/nfl/v1/team_stats') {
        return { ok: true, status: 200, json: async () => ({ data: [{ team: { id: 10 } }, { team: { id: 20 } }], meta: null }) };
      }
      if (requestUrl.pathname === '/nfl/v1/plays') {
        return {
          ok: true,
          status: 200,
          json: async () => cursor
            ? { data: [{ id: 'p2', scoring_play: true }], meta: { next_cursor: null } }
            : { data: [{ id: 'p1', scoring_play: false }], meta: { next_cursor: 34 } },
        };
      }
      throw new Error(`Unexpected request: ${requestUrl}`);
    },
  });

  assert.equal(result.game.id, 887766);
  assert.deepEqual(result.playerStats.map((row) => row.player.id), [1, 2]);
  assert.equal(result.teamStats.length, 2);
  assert.deepEqual(result.plays.map((play) => play.id), ['p1', 'p2']);
  assert.deepEqual(result.scoringPlays.map((play) => play.id), ['p2']);
  assert.deepEqual(result.coverage, {
    game: true,
    teamStats: true,
    playerStats: true,
    plays: true,
    scoring: true,
  });
  assert.equal(result.phase, 'preseason');
  assert.equal(result.seasonType, 1);
  assert.equal(result.cache.hit, false);
  assert.equal(requests.length, 6);
  requests.forEach(({ options }) => assert.equal(options.headers.Authorization, 'server-key'));
  requests
    .filter(({ url }) => url.pathname !== '/nfl/v1/games/887766')
    .forEach(({ url }) => assert.equal(url.searchParams.get('season_type'), '1'));
  requests
    .filter(({ url }) => url.pathname === '/nfl/v1/stats' || url.pathname === '/nfl/v1/team_stats')
    .forEach(({ url }) => assert.deepEqual(url.searchParams.getAll('game_ids[]'), ['887766']));
  requests
    .filter(({ url }) => url.pathname === '/nfl/v1/plays')
    .forEach(({ url }) => assert.equal(url.searchParams.get('game_id'), '887766'));
});

test('Statistics Scores detail treats provider empty arrays as valid partial coverage', async () => {
  const result = await fetchStatisticsScoresGameDetail({
    gameId: 887767,
    phase: 'regular',
    env: { ...TEST_BDL_ENV },
    fetcher: async (url) => ({
      ok: true,
      status: 200,
      json: async () => new URL(url).pathname.includes('/games/')
        ? { data: { id: 887767, status: 'Scheduled' } }
        : { data: [], meta: null },
    }),
  });

  assert.equal(result.game.id, 887767);
  assert.deepEqual(result.teamStats, []);
  assert.deepEqual(result.playerStats, []);
  assert.deepEqual(result.plays, []);
  assert.deepEqual(result.scoringPlays, []);
  assert.deepEqual(result.coverage, {
    game: true,
    teamStats: false,
    playerStats: false,
    plays: false,
    scoring: false,
  });
});

test('Statistics Scores week export keeps scoreboard coverage when detail is bounded', async () => {
  const requests = [];
  const result = await fetchStatisticsScoresWeekExport({
    season: 2190,
    phase: 'regular',
    week: 4,
    detail: 'box_score',
    env: { ...TEST_BDL_ENV },
    fetcher: async (url, options) => {
      const requestUrl = new URL(url);
      requests.push({ requestUrl, options });
      if (requestUrl.pathname === '/nfl/v1/games') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [{
              id: 21904,
              week: 4,
              status: 'Final',
              date: '2190-09-30T17:00:00.000Z',
              visitor_team: { abbreviation: 'BUF', full_name: 'Buffalo Bills' },
              home_team: { abbreviation: 'NYJ', full_name: 'New York Jets' },
              visitor_team_score: 21,
              home_team_score: 17,
            }],
            meta: null,
          }),
        };
      }
      if (requestUrl.pathname === '/nfl/v1/games/21904') {
        return { ok: true, status: 200, json: async () => ({ data: { id: 21904, status: 'Final' } }) };
      }
      if (requestUrl.pathname === '/nfl/v1/stats') {
        return { ok: true, status: 200, json: async () => ({ data: [{ id: 'player-stat' }], meta: null }) };
      }
      if (requestUrl.pathname === '/nfl/v1/team_stats') {
        return { ok: true, status: 200, json: async () => ({ data: [{ id: 'team-stat' }], meta: null }) };
      }
      throw new Error(`Unexpected request: ${requestUrl}`);
    },
  });

  assert.equal(result.provider, 'balldontlie');
  assert.equal(result.games.length, 1);
  assert.equal(result.details.length, 1);
  assert.deepEqual(result.coverage, {
    scoreboard: 'complete',
    boxScores: 'complete',
    playByPlay: 'not_requested',
  });
  assert.equal(requests.some(({ requestUrl }) => requestUrl.pathname === '/nfl/v1/plays'), false);
});

test('Statistics Scores coalesces and caches the complete BALLDONTLIE detail request', async () => {
  let requestCount = 0;
  let releaseGame;
  const gameGate = new Promise((resolve) => { releaseGame = resolve; });
  const options = {
    gameId: 887768,
    env: { ...TEST_BDL_ENV },
    fetcher: async (url) => {
      requestCount += 1;
      if (new URL(url).pathname.includes('/games/')) await gameGate;
      return {
        ok: true,
        status: 200,
        json: async () => new URL(url).pathname.includes('/games/')
          ? { data: { id: 887768 } }
          : { data: [], meta: null },
      };
    },
  };

  const firstRequest = fetchStatisticsScoresGameDetail(options);
  const sharedRequest = fetchStatisticsScoresGameDetail(options);
  releaseGame();
  const [first, shared] = await Promise.all([firstRequest, sharedRequest]);
  const cached = await fetchStatisticsScoresGameDetail(options);

  assert.equal(requestCount, 4);
  assert.deepEqual(shared.game, first.game);
  assert.equal(first.cache.hit, false);
  assert.equal(first.cache.coalesced, false);
  assert.equal(shared.cache.coalesced, true);
  assert.equal(cached.cache.hit, true);
});

test('Statistics Scores fetches paginated BALLDONTLIE game detail without a Fantasy Live session', async () => {
  const requests = [];
  const result = await fetchStatisticsScoresGamePlays({
    gameId: 987654,
    env: { ...TEST_BDL_ENV },
    fetcher: async (url, options) => {
      requests.push({ url: String(url), options });
      const cursor = new URL(url).searchParams.get('cursor');
      return {
        ok: true,
        status: 200,
        json: async () => cursor
          ? { data: [{ id: 2 }], meta: { next_cursor: null } }
          : { data: [{ id: 1 }], meta: { next_cursor: 42 } },
      };
    },
  });

  assert.deepEqual(result.data.map((play) => play.id), [1, 2]);
  assert.equal(requests.length, 2);
  assert.equal(new URL(requests[0].url).pathname, '/nfl/v1/plays');
  assert.equal(new URL(requests[0].url).searchParams.get('game_id'), '987654');
  assert.equal(requests[0].options.headers.Authorization, 'server-key');
  assert.equal(new URL(requests[1].url).searchParams.get('cursor'), '42');
});

test('Statistics Scores latest-play endpoint selects the final chronological row', async () => {
  const requests = [];
  const result = await fetchStatisticsScoresLatestPlay({
    gameId: 987655,
    phase: 'regular',
    env: { ...TEST_BDL_ENV },
    fetcher: async (url, options) => {
      requests.push({ url: String(url), options });
      const cursor = new URL(url).searchParams.get('cursor');
      return {
        ok: true,
        status: 200,
        json: async () => cursor
          ? { data: [{ id: 'opening-play', clock_display: '00:13', period: 1 }], meta: { next_cursor: null } }
          : { data: [{ id: 'latest-play', text: 'PENALTY on HOU', clock_display: '00:05', period: 1 }], meta: { next_cursor: 42 } },
      };
    },
  });

  assert.equal(result.play.id, 'latest-play');
  assert.equal(result.playsCount, 2);
  assert.equal(result.phase, 'regular');
  assert.equal(result.seasonType, 2);
  assert.equal(requests.length, 2);
  assert.equal(new URL(requests[0].url).searchParams.get('game_id'), '987655');
  assert.equal(new URL(requests[0].url).searchParams.get('season_type'), '2');
  assert.equal(requests[0].options.headers.Authorization, 'server-key');
  assert.equal(new URL(requests[1].url).searchParams.get('cursor'), '42');
});

test('Statistics Scores shares a short server cache for ESPN live week snapshots', async () => {
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url: String(url), options });
    return { ok: true, status: 200, json: async () => ({ events: [{ id: 'live-event' }] }) };
  };

  const first = await fetchStatisticsScoresEspnWeek({
    season: 2191,
    phase: 'preseason',
    week: 2,
    fetcher,
  });
  const second = await fetchStatisticsScoresEspnWeek({
    season: 2191,
    phase: 'preseason',
    week: 2,
    fetcher,
  });

  assert.equal(requests.length, 1);
  const url = new URL(requests[0].url);
  assert.equal(url.searchParams.get('dates'), '2191');
  assert.equal(url.searchParams.get('seasontype'), '1');
  assert.equal(url.searchParams.get('week'), '2');
  assert.equal(requests[0].options.cache, 'no-store');
  assert.equal(first.cache.hit, false);
  assert.equal(second.cache.hit, true);
  assert.equal(second.scoreboard.events[0].id, 'live-event');
});

test('Statistics Scores keeps ESPN week cache entries distinct by phase and week', async () => {
  const requestUrls = [];
  const fetcher = async (url) => {
    requestUrls.push(String(url));
    return { ok: true, status: 200, json: async () => ({ events: [] }) };
  };

  await fetchStatisticsScoresEspnWeek({ season: 2192, phase: 'preseason', week: 1, fetcher });
  await fetchStatisticsScoresEspnWeek({ season: 2192, phase: 'regular', week: 1, fetcher });
  await fetchStatisticsScoresEspnWeek({ season: 2192, phase: 'regular', week: 2, fetcher });

  assert.equal(requestUrls.length, 3);
  assert.deepEqual(requestUrls.map((value) => {
    const url = new URL(value);
    return [url.searchParams.get('seasontype'), url.searchParams.get('week')];
  }), [['1', '1'], ['2', '1'], ['2', '2']]);
});

test('Statistics Scores selects BALLDONTLIE from the configured key without league gating', () => {
  const status = getStatisticsScoresConfigStatus({
    ...TEST_BDL_ENV,
    GRIDSHIFT_LIVE_ALLOWED_LEAGUE_IDS: '',
  });

  assert.equal(status.provider, 'balldontlie');
  assert.equal(status.apiKeyReady, true);
  assert.equal(status.available, true);
  assert.equal(status.overrideApplied, false);
  assert.equal(status.selectionReason, 'configured-key');
  assert.match(status.message, /Fantasy Live league enablement does not control/);
});

test('Statistics Scores exposes exactly three developer source overrides outside production', () => {
  const env = { ...TEST_BDL_ENV, NODE_ENV: 'test' };

  assert.deepEqual(
    ['fixture', 'espn', 'balldontlie'].map((source) => {
      const status = getStatisticsScoresConfigStatus(env, { source });
      return [status.provider, status.overrideAllowed, status.overrideApplied, status.requestedSource, status.available];
    }),
    [
      ['fixture', true, true, 'fixture', true],
      ['espn', true, true, 'espn', true],
      ['balldontlie', true, true, 'balldontlie', true],
    ],
  );

  const invalid = getStatisticsScoresConfigStatus(env, { source: 'synthetic' });
  assert.equal(invalid.provider, 'balldontlie');
  assert.equal(invalid.overrideApplied, false);
  assert.equal(invalid.requestedSource, null);
});

test('Statistics Scores ignores developer overrides in production', () => {
  const withoutKey = getStatisticsScoresConfigStatus(
    { NODE_ENV: 'production', GRIDSHIFT_BDL_API_KEY: '' },
    { source: 'fixture' },
  );
  const withKey = getStatisticsScoresConfigStatus(
    { ...TEST_BDL_ENV, NODE_ENV: 'production' },
    { source: 'espn' },
  );

  assert.equal(withoutKey.provider, 'espn');
  assert.equal(withoutKey.overrideAllowed, false);
  assert.equal(withoutKey.overrideApplied, false);
  assert.equal(withoutKey.requestedSource, null);
  assert.equal(withKey.provider, 'balldontlie');
  assert.equal(withKey.overrideApplied, false);

  const staging = getStatisticsScoresConfigStatus(
    { NODE_ENV: 'staging', GRIDSHIFT_BDL_API_KEY: '' },
    { source: 'fixture' },
  );
  assert.equal(staging.provider, 'espn');
  assert.equal(staging.overrideAllowed, false);
});

test('Statistics Scores fails closed when the server runtime is unset', () => {
  const status = getStatisticsScoresConfigStatus(
    { ...TEST_BDL_ENV },
    { source: 'fixture' },
  );

  assert.equal(status.provider, 'balldontlie');
  assert.equal(status.overrideAllowed, false);
  assert.equal(status.overrideApplied, false);
  assert.equal(status.requestedSource, null);
});

test('Statistics Scores falls back when the configured profile cannot provide games', () => {
  const status = getStatisticsScoresConfigStatus({
    GRIDSHIFT_BDL_API_KEY: 'server-key',
    GRIDSHIFT_BDL_TIER: 'unknown',
  });

  assert.equal(status.provider, 'espn');
  assert.equal(status.available, true);
  assert.equal(status.selectionReason, 'unsupported-capability');
  assert.match(status.message, /cannot provide Scores games/);
});

test('fixture and ESPN developer sources never call the paid upstream API', async () => {
  let requestCount = 0;
  const fetcher = async () => {
    requestCount += 1;
    return { ok: true, json: async () => ({ data: [] }) };
  };
  const env = { NODE_ENV: 'test', GRIDSHIFT_BDL_API_KEY: 'server-key' };

  const fixture = await fetchStatisticsScoresGames({ season: 2026, source: 'fixture', env, fetcher });
  const espn = await fetchStatisticsScoresGames({ season: 2026, source: 'espn', env, fetcher });

  assert.equal(fixture.provider, 'fixture');
  assert.deepEqual(fixture.games, []);
  assert.equal(espn.provider, 'espn');
  assert.deepEqual(espn.games, []);
  assert.equal(requestCount, 0);
});

test('an explicit local BALLDONTLIE source reports a missing server key', async () => {
  const status = getStatisticsScoresConfigStatus(
    { NODE_ENV: 'test', GRIDSHIFT_BDL_API_KEY: '' },
    { source: 'balldontlie' },
  );

  assert.equal(status.provider, 'balldontlie');
  assert.equal(status.available, false);
  assert.equal(status.selectionReason, 'developer-override-missing-key');
  await assert.rejects(
    fetchStatisticsScoresGames({
      season: 2026,
      source: 'balldontlie',
      env: { NODE_ENV: 'test', GRIDSHIFT_BDL_API_KEY: '' },
    }),
    /server-side BALLDONTLIE API key/,
  );
});

test('an explicit local BALLDONTLIE source surfaces upstream failure without fallback', async () => {
  await assert.rejects(
    fetchStatisticsScoresGames({
      season: 2097,
      source: 'balldontlie',
      env: { ...TEST_BDL_ENV, NODE_ENV: 'test' },
      fetcher: async () => ({
        ok: false,
        status: 503,
        json: async () => ({ error: 'Upstream unavailable' }),
      }),
    }),
    /Upstream unavailable/,
  );
});

test('automatic and overridden BALLDONTLIE responses keep distinct status metadata', async () => {
  let requestCount = 0;
  const options = {
    season: 2096,
    env: { ...TEST_BDL_ENV, NODE_ENV: 'test' },
    fetcher: async () => {
      requestCount += 1;
      return { ok: true, json: async () => ({ data: [], meta: null }) };
    },
  };

  const automatic = await fetchStatisticsScoresGames(options);
  const overridden = await fetchStatisticsScoresGames({ ...options, source: 'balldontlie' });

  assert.equal(automatic.overrideApplied, false);
  assert.equal(automatic.selectionReason, 'configured-key');
  assert.equal(overridden.overrideApplied, true);
  assert.equal(overridden.selectionReason, 'developer-override');
  assert.equal(requestCount, 1);
});

test('Statistics Scores keeps ESPN as the deliberate no-key fallback', async () => {
  let requestCount = 0;
  const result = await fetchStatisticsScoresGames({
    season: 2026,
    env: { GRIDSHIFT_BDL_API_KEY: '   ' },
    fetcher: async () => {
      requestCount += 1;
      return { ok: true, json: async () => ({ data: [] }) };
    },
  });

  assert.equal(result.provider, 'espn');
  assert.equal(result.selectionReason, 'no-api-key');
  assert.deepEqual(result.games, []);
  assert.equal(requestCount, 0);
});

test('Statistics Scores fetches the configured BDL season without a Fantasy Live session', async () => {
  const requests = [];
  const result = await fetchStatisticsScoresGames({
    season: 2098,
    env: { ...TEST_BDL_ENV },
    fetcher: async (url, options) => {
      requests.push({ url: String(url), options });
      const cursor = new URL(url).searchParams.get('cursor');
      return {
        ok: true,
        json: async () => cursor
          ? { data: [{ id: 2 }], meta: { per_page: 100 } }
          : { data: [{ id: 1 }], meta: { next_cursor: 42, per_page: 100 } },
      };
    },
  });

  assert.equal(result.provider, 'balldontlie');
  assert.deepEqual(result.games.map((game) => game.id), [1, 2]);
  assert.equal(requests.length, 2);
  assert.match(requests[0].url, /seasons%5B%5D=2098/);
  assert.deepEqual(new URL(requests[0].url).searchParams.getAll('season_type[]'), ['2', '3']);
  assert.deepEqual(new URL(requests[0].url).searchParams.getAll('season_type[]').includes('1'), false);
  assert.equal(requests[0].options.headers.Authorization, 'server-key');
  assert.equal(new URL(requests[1].url).searchParams.get('cursor'), '42');
});

test('Statistics Scores requests only BALLDONTLIE preseason rows for the preseason phase', async () => {
  const requests = [];
  const result = await fetchStatisticsScoresGames({
    season: 2099,
    phase: 'preseason',
    source: 'balldontlie',
    env: { ...TEST_BDL_ENV, NODE_ENV: 'test' },
    fetcher: async (url) => {
      requests.push(String(url));
      return {
        ok: true,
        json: async () => ({ data: [{ id: 11, week: 1 }], meta: null }),
      };
    },
  });

  const params = new URL(requests[0]).searchParams;
  assert.equal(result.phase, 'preseason');
  assert.deepEqual(result.games.map((game) => game.id), [11]);
  assert.deepEqual(params.getAll('season_type[]'), ['1']);
});

test('Statistics Scores separates BALLDONTLIE cache entries by phase', async () => {
  const seasonTypes = [];
  const options = {
    season: 2100,
    source: 'balldontlie',
    env: { ...TEST_BDL_ENV, NODE_ENV: 'test' },
    fetcher: async (url) => {
      const type = new URL(url).searchParams.getAll('season_type[]');
      seasonTypes.push(type);
      return { ok: true, json: async () => ({ data: [{ id: type[0] }], meta: null }) };
    },
  };

  const preseason = await fetchStatisticsScoresGames({ ...options, phase: 'preseason' });
  const regular = await fetchStatisticsScoresGames({ ...options, phase: 'regular' });

  assert.deepEqual(seasonTypes, [['1'], ['2', '3']]);
  assert.deepEqual(preseason.games.map((game) => game.id), ['1']);
  assert.deepEqual(regular.games.map((game) => game.id), ['2']);
});

test('selected-week live Scores requests only one narrow BALLDONTLIE week snapshot', async () => {
  const requests = [];
  const result = await fetchStatisticsScoresLiveWeek({
    season: 2120,
    phase: 'regular',
    week: 7,
    env: { ...TEST_BDL_ENV },
    fetcher: async (url) => {
      requests.push(String(url));
      return { ok: true, status: 200, json: async () => ({ data: [{ id: 17 }], meta: null }) };
    },
  });

  assert.equal(result.provider, 'balldontlie');
  assert.deepEqual(result.games.map((game) => game.id), [17]);
  assert.equal(result.cadence.scoresLiveMs, 5_000);
  assert.equal(result.freshness.stale, false);
  assert.equal(result.cache.coalesced, false);
  assert.equal(requests.length, 1);
  const params = new URL(requests[0]).searchParams;
  assert.deepEqual(params.getAll('seasons[]'), ['2120']);
  assert.deepEqual(params.getAll('weeks[]'), ['7']);
  assert.deepEqual(params.getAll('season_type[]'), ['2']);
  assert.equal(params.has('cursor'), false);
});

test('selected-week live Scores carries the canonical latest play in the same response', async () => {
  const requests = [];
  const result = await fetchStatisticsScoresLiveWeek({
    season: 2123,
    phase: 'regular',
    week: 8,
    env: { ...TEST_BDL_ENV },
    fetcher: async (url) => {
      const parsed = new URL(url);
      requests.push(parsed);
      if (parsed.pathname === '/nfl/v1/plays') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [{ id: 'snap-1', period: 2, clock_display: '08:41', text: 'Pass complete.' }],
            meta: { next_cursor: null },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [{ id: 1701, status_state: 'in_progress', status: '8:45 - 2nd' }],
          meta: null,
        }),
      };
    },
  });

  assert.equal(requests.length, 2);
  assert.equal(result.liveGameSnapshots.length, 1);
  assert.equal(result.liveGameSnapshots[0].gameId, '1701');
  assert.equal(result.liveGameSnapshots[0].latestPlay.id, 'snap-1');
  assert.equal(result.liveGameSnapshots[0].freshness.refreshAfterMs, 8_000);
  assert.equal(requests[1].searchParams.get('game_id'), '1701');
  assert.equal(requests[1].searchParams.get('season_type'), '2');
});

test('selected-week live Scores falls back to ESPN when the paid live lane is unavailable', async () => {
  const requests = [];
  const result = await fetchStatisticsScoresLiveWeek({
    season: 2121,
    phase: 'preseason',
    week: 2,
    env: { GRIDSHIFT_BDL_API_KEY: '' },
    fetcher: async (url) => {
      requests.push(String(url));
      return { ok: true, status: 200, json: async () => ({ events: [{ id: 'espn-1' }] }) };
    },
  });

  assert.equal(result.provider, 'espn');
  assert.equal(result.fallbackReason, 'no-balldontlie-key');
  assert.equal(result.scoreboard.events[0].id, 'espn-1');
  assert.equal(result.cache.stale, false);
  assert.equal(result.freshness.providerFetchedAt, result.cache.fetchedAt);
  assert.equal(requests.length, 1);
  assert.match(requests[0], /site\.api\.espn\.com/);
});

test('selected-week live Scores leaves ESPN to a browser that asks for it', async () => {
  for (const [env, reason] of [[{ GRIDSHIFT_BDL_API_KEY: '' }, 'no-balldontlie-key'], [{ ...TEST_BDL_ENV }, 'balldontlie-unavailable']]) {
    const hosts = [];
    const result = await fetchStatisticsScoresLiveWeek({
      season: 2124,
      phase: 'postseason',
      week: 1,
      browserEspn: true,
      env,
      fetcher: async (url) => {
        hosts.push(new URL(url).hostname);
        return { ok: false, status: 503, json: async () => ({}) };
      },
    });
    assert.deepEqual([result.provider, result.scoreboard, result.fallbackReason], ['espn', null, reason]);
    assert.equal(hosts.includes('site.api.espn.com'), false);
  }
});

test('selected-week live Scores falls back to ESPN after a BALLDONTLIE outage', async () => {
  const requests = [];
  const result = await fetchStatisticsScoresLiveWeek({
    season: 2122,
    phase: 'regular',
    week: 3,
    env: { ...TEST_BDL_ENV },
    fetcher: async (url) => {
      const parsed = new URL(url);
      requests.push(parsed.hostname);
      if (parsed.hostname === 'api.balldontlie.io') {
        return { ok: false, status: 503, json: async () => ({ error: 'upstream down' }) };
      }
      return { ok: true, status: 200, json: async () => ({ events: [] }) };
    },
  });

  assert.equal(result.provider, 'espn');
  assert.equal(result.fallbackReason, 'balldontlie-unavailable');
  assert.deepEqual(requests, ['api.balldontlie.io', 'site.api.espn.com']);
});

test('Statistics Scores detail serves archived plays without breaking request accounting', async () => {
  const archive = createLivePlaysArchive({ databasePath: ':memory:', config: { maxBytes: 1024 * 1024 } });
  archive.put('887769:2', { data: [{ id: 'p1', period: 1, clock_display: '10:00', text: 'Archived snap.' }] }, {
    gameEndedAt: Date.parse('2026-10-01T00:00:00.000Z'),
    verified: true,
  });
  const fetcher = async (url) => {
    const requestUrl = new URL(url);
    if (requestUrl.pathname === '/nfl/v1/games/887769') {
      return { ok: true, status: 200, json: async () => ({ data: { id: 887769, status: 'Final' } }) };
    }
    return { ok: true, status: 200, json: async () => ({ data: [], meta: { next_cursor: null } }) };
  };
  const env = { ...TEST_BDL_ENV };
  const { createBalldontlieGateway } = await import('../../server/balldontlieGateway.js');
  const gateway = createBalldontlieGateway({ env, fetcher });
  const snapshotStore = createLiveGameSnapshotStore({ gateway, archive });

  const result = await fetchStatisticsScoresGameDetail({ gameId: 887769, phase: 'regular', gateway, snapshotStore });

  assert.equal(result.plays.length, 1);
  assert.equal(Number.isFinite(result.accounting.pageCount), true);
  assert.equal(Number.isFinite(result.accounting.upstreamRequests), true);
});

test('Statistics Scores detail without plays requests only the game and its box score', async () => {
  const paths = [];
  const result = await fetchStatisticsScoresGameDetail({
    gameId: 887768,
    phase: 'regular',
    includePlays: false,
    env: { ...TEST_BDL_ENV },
    fetcher: async (url) => {
      paths.push(new URL(url).pathname);
      return {
        ok: true,
        status: 200,
        json: async () => new URL(url).pathname.includes('/games/')
          ? { data: { id: 887768, status: 'Final' } }
          : { data: [], meta: null },
      };
    },
  });

  assert.equal(result.game.id, 887768);
  assert.deepEqual(result.plays, []);
  assert.ok(paths.every((path) => !path.includes('/plays')), `no play-by-play request: ${paths.join(', ')}`);
});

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
      captured.body = Buffer.isBuffer(payload) ? JSON.parse(payload.toString('utf8')) : payload;
      return this;
    },
    end() {
      captured.ended = true;
      return this;
    },
    once() {
      return this;
    },
  };
  return { req, res, captured };
}

test('statistics scores router emits public Cache-Control + ETag + 304 on public routes and keeps /status no-store', async () => {
  const fetcher = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === '/nfl/v1/games') {
      const weekParam = parsed.searchParams.get('weeks[]');
      const week = weekParam ? Number(weekParam) : 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              id: 500 + week,
              season: 2024,
              week,
              postseason: false,
              date: '2024-09-08T17:00:00Z',
              status: 'Final',
              home_team: { abbreviation: 'BUF', full_name: 'Buffalo Bills' },
              visitor_team: { abbreviation: 'ARI', full_name: 'Arizona Cardinals' },
              home_team_score: 34,
              visitor_team_score: 28,
            },
          ],
          meta: { next_cursor: null },
        }),
      };
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const router = createStatisticsScoresRouter({ env: { ...TEST_BDL_ENV }, fetcher });

  const statusHandler = getRouteHandler(router, '/status');
  const statusCtx = createMockReqRes({ path: '/status' });
  await statusHandler(statusCtx.req, statusCtx.res);
  assert.equal(statusCtx.captured.statusCode, 200);
  assert.equal(statusCtx.captured.headers['cache-control'], 'no-store');
  assert.equal(statusCtx.captured.body.ok, true);

  const gamesHandler = getRouteHandler(router, '/games');
  const gamesCtx = createMockReqRes({ path: '/games', query: { season: '2024' } });
  await gamesHandler(gamesCtx.req, gamesCtx.res);
  assert.equal(gamesCtx.captured.statusCode, 200);
  assert.match(gamesCtx.captured.headers['cache-control'], /^public, max-age=86400, s-maxage=2592000/);
  const gamesEtag = gamesCtx.captured.headers.etag;
  assert.ok(gamesEtag);

  const games304Ctx = createMockReqRes({
    path: '/games',
    query: { season: '2024' },
    headers: { 'If-None-Match': gamesEtag },
  });
  await gamesHandler(games304Ctx.req, games304Ctx.res);
  assert.equal(games304Ctx.captured.statusCode, 304);
  assert.equal(games304Ctx.captured.ended, true);

  const liveWeekHandler = getRouteHandler(router, '/live-week');
  const liveWeekCtx = createMockReqRes({
    path: '/live-week',
    query: { season: '2024', phase: 'regular', week: '1' },
  });
  await liveWeekHandler(liveWeekCtx.req, liveWeekCtx.res);
  assert.equal(liveWeekCtx.captured.statusCode, 200);
  assert.match(liveWeekCtx.captured.headers['cache-control'], /^public, max-age=3600, s-maxage=86400/);
  const liveWeekEtag = liveWeekCtx.captured.headers.etag;
  assert.ok(liveWeekEtag);

  const liveWeek304Ctx = createMockReqRes({
    path: '/live-week',
    query: { season: '2024', phase: 'regular', week: '1' },
    headers: { 'If-None-Match': liveWeekEtag },
  });
  await liveWeekHandler(liveWeek304Ctx.req, liveWeek304Ctx.res);
  assert.equal(liveWeek304Ctx.captured.statusCode, 304);
});

test('a refused scoreboard gets no more requests until the pause ends', async (t) => {
  t.after(resetEspnScoreboardPause);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2191-01-01T00:00:00Z') });
  let requests = 0;
  let status = 403;
  const load = (week) => fetchStatisticsScoresEspnWeek({
    season: 2192, phase: 'regular', week,
    fetcher: async () => {
      requests += 1;
      return { ok: status === 200, status, json: async () => ({ events: [] }) };
    },
  });
  await assert.rejects(load(1), { statusCode: 403 });
  await assert.rejects(load(2), { statusCode: 403 });
  assert.equal(requests, 1);
  status = 200;
  t.mock.timers.tick(15 * 60_000);
  assert.deepEqual((await load(2)).scoreboard.events, []);
  assert.equal(requests, 2);

  status = 429;
  await assert.rejects(load(3), { statusCode: 429 });
  await assert.rejects(load(4), { statusCode: 429 });
  assert.equal(requests, 3);
  status = 200;
  t.mock.timers.tick(60_000);
  await load(4);
  assert.equal(requests, 4, 'a rate limit pauses for one minute only');
});
