import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getStatisticsScoresEspnWeek,
  getStatisticsScoresGameDetail,
  getStatisticsScoresGamePlays,
  getStatisticsScoresGames,
  getStatisticsScoresLiveWeek,
  resetBrowserEspnPause,
  getStatisticsScoresPreseason,
  getStatisticsScoresStatus,
  getStatisticsScoresWeekExport,
} from '../../src/api/statisticsScoresApi.js';

async function captureRequest(run) {
  const originalFetch = globalThis.fetch;
  let request = null;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), options };
    const phase = new URL(String(url), 'http://gridshift.test').searchParams.get('phase');
    return { ok: true, json: async () => ({ ok: true, ...(phase ? { phase } : {}) }) };
  };
  try {
    await run();
    return request;
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('Statistics Scores browser API serializes only source names and season values', async () => {
  const status = await captureRequest(() => getStatisticsScoresStatus({ source: 'fixture' }));
  const games = await captureRequest(() => getStatisticsScoresGames({
    season: 2026,
    phase: 'preseason',
    source: 'balldontlie',
  }));
  const preseason = await captureRequest(() => getStatisticsScoresPreseason({ season: 2026, source: 'espn' }));

  assert.equal(status.url, '/api/statistics/scores/status?source=fixture');
  assert.equal(games.url, '/api/statistics/scores/games?season=2026&source=balldontlie&phase=preseason');
  assert.equal(preseason.url, '/api/statistics/scores/preseason?season=2026&source=espn');
  assert.deepEqual(status.options.headers, { Accept: 'application/json' });
  assert.equal(JSON.stringify([status, games, preseason]).includes('server-key'), false);
});

test('Statistics Scores browser API requests BALLDONTLIE detail through the Scores boundary', async () => {
  const [detail, plays] = await Promise.all([
    captureRequest(() => getStatisticsScoresGameDetail(1393548, { phase: 'preseason' })),
    captureRequest(() => getStatisticsScoresGamePlays(1393548)),
  ]);

  assert.equal(detail.url, '/api/statistics/scores/game/1393548/detail?phase=preseason');
  assert.equal(plays.url, '/api/statistics/scores/game/1393548/plays');
  assert.deepEqual(detail.options.headers, { Accept: 'application/json' });
  assert.equal(JSON.stringify([detail, plays]).includes('server-key'), false);
});

test('Statistics Scores browser API requests the bounded week export without provider secrets', async () => {
  const request = await captureRequest(() => getStatisticsScoresWeekExport({
    season: 2026,
    phase: 'regular',
    week: 4,
    detail: 'full_play_by_play',
  }));

  assert.equal(request.url, '/api/statistics/scores/week-export?season=2026&week=4&detail=full_play_by_play&phase=regular');
  assert.deepEqual(request.options.headers, { Accept: 'application/json' });
  assert.equal(request.url.includes('source='), false);
});

test('Statistics Scores status keeps its existing URL when no override is supplied', async () => {
  const request = await captureRequest(() => getStatisticsScoresStatus());
  assert.equal(request.url, '/api/statistics/scores/status');
});

test('Statistics Scores browser API does not serialize unsupported source names', async () => {
  const request = await captureRequest(() => getStatisticsScoresStatus({ source: 'synthetic' }));
  assert.equal(request.url, '/api/statistics/scores/status');
});

test('Statistics Scores browser API does not serialize unsupported phase names', async () => {
  const request = await captureRequest(() => getStatisticsScoresGames({
    season: 2026,
    phase: 'synthetic',
    source: 'balldontlie',
  }));
  assert.equal(request.url, '/api/statistics/scores/games?season=2026&source=balldontlie');
});

test('Statistics Scores reports a stale local sidecar instead of rendering the wrong phase', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ ok: true, phase: 'regular', games: [] }),
  });
  try {
    await assert.rejects(
      getStatisticsScoresGames({ season: 2026, phase: 'preseason', source: 'balldontlie' }),
      /Restart npm run dev/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

async function withFetch(handler, run, { keepPause = false } = {}) {
  if (!keepPause) resetBrowserEspnPause();
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url, options) => {
    urls.push(String(url));
    return handler(String(url), options);
  };
  try {
    return { result: await run(), urls };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const SERVER_BLOCKED = () => ({
  ok: false,
  status: 502,
  json: async () => ({ ok: false, provider: 'espn', error: 'ESPN scoreboard returned 403.' }),
});

const BROWSER_BLOCKED = () => { throw new TypeError('Failed to fetch'); };
const isServer = (url) => url.startsWith('/api/');

test('ESPN week asks ESPN from the browser and leaves the server alone', async () => {
  const scoreboard = { events: [{ id: '401' }] };
  const { result, urls } = await withFetch(
    () => ({ ok: true, json: async () => scoreboard }),
    () => getStatisticsScoresEspnWeek({ season: 2026, phase: 'regular', week: 14 }),
  );

  assert.deepEqual(urls, ['https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?seasontype=2&week=14&dates=2026']);
  assert.deepEqual(result.scoreboard, scoreboard);
  assert.deepEqual([result.phase, result.week, result.source], ['regular', 14, 'browser']);
  assert.ok(Number.isFinite(Date.parse(result.cache.fetchedAt)));
});

test('ESPN week uses the server when the browser is blocked or gets an unknown answer', async () => {
  const scoreboard = { events: [{ id: '402' }] };
  for (const browser of [BROWSER_BLOCKED, () => ({ ok: true, json: async () => ({}) })]) {
    const { result, urls } = await withFetch(
      (url) => (isServer(url) ? { ok: true, json: async () => ({ ok: true, phase: 'regular', scoreboard }) } : browser()),
      () => getStatisticsScoresEspnWeek({ season: 2026, phase: 'regular', week: 14 }),
    );
    assert.equal(urls[1], '/api/statistics/scores/espn-week?season=2026&week=14&phase=regular');
    assert.deepEqual(result.scoreboard, scoreboard);
  }
});

test('ESPN week uses the server when the browser request hangs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { result } = await withFetch(
    (url, { signal } = {}) => (isServer(url)
      ? { ok: true, json: async () => ({ ok: true, phase: 'regular', scoreboard: { events: [] } }) }
      : new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))))),
    () => {
      const pending = getStatisticsScoresEspnWeek({ season: 2026, phase: 'regular', week: 14 });
      t.mock.timers.tick(6_000);
      return pending;
    },
  );
  assert.deepEqual(result.scoreboard, { events: [] });
});

test('ESPN week reports the server error when both sources fail', async () => {
  await assert.rejects(
    withFetch(
      (url) => (isServer(url) ? SERVER_BLOCKED() : BROWSER_BLOCKED()),
      () => getStatisticsScoresEspnWeek({ season: 2026, phase: 'regular', week: 14 }),
    ),
    /ESPN scoreboard returned 403\./,
  );
});

test('ESPN week does not fall back after the caller aborts', async () => {
  const controller = new AbortController();
  controller.abort();
  const { urls } = await withFetch(
    () => { throw new DOMException('Aborted', 'AbortError'); },
    () => getStatisticsScoresEspnWeek({ season: 2026, phase: 'regular', week: 14, signal: controller.signal })
      .catch(() => null),
  );
  assert.equal(urls.length, 1);
});

test('live week keeps the live provider games and never asks ESPN', async () => {
  const { result, urls } = await withFetch(
    () => ({ ok: true, json: async () => ({ ok: true, provider: 'balldontlie', phase: 'regular', games: [{ id: 1 }] }) }),
    () => getStatisticsScoresLiveWeek({ season: 2026, phase: 'regular', week: 14 }),
  );
  assert.equal(urls.length, 1);
  assert.equal(result.provider, 'balldontlie');
});

test('live week without the live provider asks ESPN from the browser at ESPN pace', async () => {
  const answers = [
    () => ({ ok: true, json: async () => ({
      ok: true, provider: 'espn', phase: 'regular', scoreboard: null,
      cadence: { scoresLiveMs: 1_000 }, fallbackReason: 'balldontlie-rate-limited',
    }) }),
    () => ({ ok: false, json: async () => null }),
  ];
  for (const [index, server] of answers.entries()) {
    const { result, urls } = await withFetch(
      (url) => (isServer(url) ? server() : { ok: true, json: async () => ({ events: [{ id: '401', status: { type: { state: ['in', 'pre'][index] } } }] }) }),
      () => getStatisticsScoresLiveWeek({ season: 2026, phase: 'regular', week: 14 }),
    );
    assert.equal(urls.filter(isServer).length, 1);
    assert.equal(result.provider, 'espn');
    assert.equal(result.scoreboard.events[0].id, '401');
    assert.equal(result.freshness.refreshAfterMs, [8_000, 30_000][index]);
    assert.equal(result.fallbackReason, ['balldontlie-rate-limited', 'balldontlie-unavailable'][index]);
  }
});

test('live week asks ESPN when the live provider hangs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { result } = await withFetch(
    (url, { signal } = {}) => (isServer(url)
      ? new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))))
      : { ok: true, json: async () => ({ events: [{ id: '401' }] }) }),
    () => {
      const pending = getStatisticsScoresLiveWeek({ season: 2026, phase: 'postseason', week: 1 });
      t.mock.timers.tick(6_000);
      return pending;
    },
  );
  assert.equal(result.scoreboard.events[0].id, '401');
});

test('a browser that ESPN refuses stops asking it for a while', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01T18:00Z') });
  const serverUp = () => ({ ok: true, json: async () => ({ ok: true, phase: 'regular', scoreboard: { events: [] } }) });
  const browserAsks = async (browser, server = serverUp, keepPause = true) => {
    const { urls } = await withFetch(
      (url) => (isServer(url) ? server() : browser()),
      () => getStatisticsScoresEspnWeek({ season: 2026, phase: 'regular', week: 14 }).catch(() => null),
      { keepPause },
    );
    return urls.filter((url) => !isServer(url)).length;
  };
  const refused = (status) => () => ({ ok: false, status });

  for (const [browser, server, pauseMs] of [
    [refused(403), SERVER_BLOCKED, 15 * 60_000],
    [refused(429), SERVER_BLOCKED, 60_000],
    [BROWSER_BLOCKED, serverUp, 5 * 60_000],
  ]) {
    assert.equal(await browserAsks(browser, server, false), 1);
    t.mock.timers.tick(pauseMs - 1);
    assert.equal(await browserAsks(browser, server), 0);
    t.mock.timers.tick(1);
    assert.equal(await browserAsks(browser, server), 1);
  }

  // An odd answer for one week leaves the other weeks alone.
  const odd = () => ({ ok: true, json: async () => ({}) });
  assert.equal(await browserAsks(odd, serverUp, false), 1);
  assert.equal(await browserAsks(odd), 1);

  // With no server answer either, a lost connection must not stop the next try.
  assert.equal(await browserAsks(BROWSER_BLOCKED, SERVER_BLOCKED, false), 1);
  assert.equal(await browserAsks(BROWSER_BLOCKED, SERVER_BLOCKED), 1);
});
