import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createServiceApiAuthMiddleware,
  extractServiceApiKey,
  parseServiceApiKeys,
  verifyServiceApiKey,
} from '../../server/serviceApiAuth.js';
import { calculateScoringPayload } from '../../server/v1Scoring.js';

function createMockRes() {
  const headers = {};
  const res = {
    statusCode: 200,
    headers,
    body: null,
    status(code) {
      res.statusCode = code;
      return res;
    },
    set(name, value) {
      headers[String(name).toLowerCase()] = value;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

describe('serviceApiAuth', () => {
  it('parses, trims, and deduplicates comma-separated API keys', () => {
    assert.deepEqual(parseServiceApiKeys(' key-a , key-b, key-a , , '), ['key-a', 'key-b']);
    assert.deepEqual(parseServiceApiKeys(['alpha', ' beta ', 'alpha', '']), ['alpha', 'beta']);
    assert.deepEqual(parseServiceApiKeys(''), []);
    assert.deepEqual(parseServiceApiKeys(undefined), []);
  });

  it('extracts API keys from Bearer Authorization or X-GridShift-Api-Key headers', () => {
    assert.equal(
      extractServiceApiKey({ headers: { authorization: 'Bearer secret-token-1' } }),
      'secret-token-1',
    );
    assert.equal(
      extractServiceApiKey({ headers: { authorization: 'bearer   secret-token-2  ' } }),
      'secret-token-2',
    );
    assert.equal(
      extractServiceApiKey({ headers: { 'x-gridshift-api-key': 'header-key-1' } }),
      'header-key-1',
    );
    assert.equal(
      extractServiceApiKey({
        headers: {
          authorization: 'Bearer bearer-wins',
          'x-gridshift-api-key': 'header-fallback',
        },
      }),
      'bearer-wins',
    );
    assert.equal(extractServiceApiKey({ headers: {} }), null);
    assert.equal(extractServiceApiKey({ headers: { authorization: 'Basic abc123' } }), null);
  });

  it('verifies candidate keys in constant time against configured keys', () => {
    const keys = ['key-primary-123', 'key-secondary-456'];
    assert.equal(verifyServiceApiKey('key-primary-123', keys), true);
    assert.equal(verifyServiceApiKey('key-secondary-456', keys), true);
    assert.equal(verifyServiceApiKey('key-wrong', keys), false);
    assert.equal(verifyServiceApiKey('', keys), false);
    assert.equal(verifyServiceApiKey(null, keys), false);
    assert.equal(verifyServiceApiKey('key-primary-123', []), false);
  });

  it('returns 503 when GRIDSHIFT_SERVICE_API_KEYS is unconfigured', () => {
    const middleware = createServiceApiAuthMiddleware({ env: {} });
    const res = createMockRes();
    let nextCalled = false;

    middleware({ headers: { authorization: 'Bearer anything' } }, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 503);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.body.ok, false);
    assert.equal(res.body.version, 'v1');
    assert.equal(res.body.error.code, 'service_unavailable');
  });

  it('returns 401 for missing or invalid keys and calls next() for valid Bearer or header keys', () => {
    const middleware = createServiceApiAuthMiddleware({
      env: { GRIDSHIFT_SERVICE_API_KEYS: 'valid-key-1,valid-key-2' },
    });

    const missingRes = createMockRes();
    let called = false;
    middleware({ headers: {} }, missingRes, () => { called = true; });
    assert.equal(called, false);
    assert.equal(missingRes.statusCode, 401);
    assert.equal(missingRes.headers['cache-control'], 'no-store');
    assert.equal(missingRes.body.error.code, 'unauthorized');

    const invalidRes = createMockRes();
    middleware({ headers: { 'x-gridshift-api-key': 'wrong-key' } }, invalidRes, () => { called = true; });
    assert.equal(called, false);
    assert.equal(invalidRes.statusCode, 401);
    assert.equal(invalidRes.body.error.code, 'unauthorized');

    const bearerRes = createMockRes();
    let bearerNext = false;
    middleware({ headers: { authorization: 'Bearer valid-key-1' } }, bearerRes, () => { bearerNext = true; });
    assert.equal(bearerNext, true);

    const headerRes = createMockRes();
    let headerNext = false;
    middleware({ headers: { 'x-gridshift-api-key': 'valid-key-2' } }, headerRes, () => { headerNext = true; });
    assert.equal(headerNext, true);
  });
});

describe('calculateScoringPayload', () => {
  it('calculates single-player weekly fantasy points with position-aware scoring', () => {
    const teResult = calculateScoringPayload({
      position: 'TE',
      stats: { rec: 6, rec_yd: 80, rec_td: 1 },
      scoringSettings: { rec: 1, rec_yd: 0.1, rec_td: 6, bonus_rec_te: 0.5 },
    });
    assert.equal(teResult.mode, 'weekly');
    assert.equal(teResult.position, 'TE');
    // 6*1 + 80*0.1 + 1*6 + 6*0.5 = 23
    assert.equal(teResult.points, 23);

    const wrResult = calculateScoringPayload({
      position: 'WR',
      stats: { rec: 6, rec_yd: 80, rec_td: 1 },
      scoringSettings: { rec: 1, rec_yd: 0.1, rec_td: 6, bonus_rec_te: 0.5 },
    });
    // TE premium does not apply to WR: 6 + 8 + 6 = 20
    assert.equal(wrResult.points, 20);
  });

  it('supports totals mode via calcPointsFromTotals', () => {
    const result = calculateScoringPayload({
      mode: 'totals',
      position: 'QB',
      stats: { pass_yd: 4200, pass_td: 35, pass_int: 10 },
      scoringSettings: { pass_yd: 0.04, pass_td: 4, pass_int: -2 },
    });
    assert.equal(result.mode, 'totals');
    // 4200*0.04 (168) + 35*4 (140) + 10*-2 (-20) = 288
    assert.equal(result.points, 288);
  });

  it('calculates batch players array with shared and per-player scoring settings', () => {
    const batch = calculateScoringPayload({
      scoringSettings: { rec: 0.5, rec_yd: 0.1, rec_td: 6, rush_yd: 0.1, rush_td: 6, bonus_rec_te: 0.5 },
      players: [
        {
          id: 'p1',
          playerId: '4046',
          position: 'RB',
          stats: { rush_yd: 110, rush_td: 1, rec: 4, rec_yd: 30 },
        },
        {
          id: 'p2',
          position: 'TE',
          stats: { rec: 4, rec_yd: 40 },
        },
        {
          id: 'p3',
          position: 'WR',
          stats: { rec: 4, rec_yd: 40 },
          scoringSettings: { rec: 1.0, rec_yd: 0.1 },
        },
      ],
    });

    assert.equal(batch.mode, 'weekly');
    assert.equal(batch.results.length, 3);
    // RB: 11 + 6 + 2 + 3 = 22
    assert.deepEqual(batch.results[0], { id: 'p1', playerId: '4046', position: 'RB', points: 22 });
    // TE: 4*0.5 (2) + 40*0.1 (4) + 4*0.5 (2) = 8
    assert.deepEqual(batch.results[1], { id: 'p2', position: 'TE', points: 8 });
    // WR override (full PPR): 4*1 + 4 = 8
    assert.deepEqual(batch.results[2], { id: 'p3', position: 'WR', points: 8 });
  });

  it('rejects malformed payloads with 400 statusCode', () => {
    assert.throws(
      () => calculateScoringPayload(null),
      (err) => err.statusCode === 400 && err.code === 'invalid_request',
    );
    assert.throws(
      () => calculateScoringPayload({}),
      (err) => err.statusCode === 400,
    );
    assert.throws(
      () => calculateScoringPayload({ stats: { rec: 1 }, mode: 'invalid' }),
      (err) => err.statusCode === 400,
    );
    assert.throws(
      () => calculateScoringPayload({ players: [{ position: 'WR' }] }),
      (err) => err.statusCode === 400,
    );
  });
});
