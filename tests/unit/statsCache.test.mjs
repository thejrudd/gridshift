import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATS_CACHE_SCHEMA_VERSION,
  isCompletedStatsEntry,
} from '../../src/utils/statsCache.js';

test('isCompletedStatsEntry keeps valid Sleeper players DB across patch releases', () => {
  const entry = {
    ts: Date.now(),
    schemaVersion: STATS_CACHE_SCHEMA_VERSION,
    players: { '4046': { full_name: 'Patrick Mahomes' } },
  };
  assert.equal(isCompletedStatsEntry('sleeper:players:nfl', entry), true);
  assert.equal(isCompletedStatsEntry('sleeper:players:nfl', { ...entry, players: null }), false);
  assert.equal(isCompletedStatsEntry('sleeper:players:nfl', { ...entry, schemaVersion: STATS_CACHE_SCHEMA_VERSION - 1 }), false);
});

test('isCompletedStatsEntry keeps season packages only when every recorded week is final', () => {
  const completedSeason = {
    ts: Date.now(),
    schemaVersion: STATS_CACHE_SCHEMA_VERSION,
    season: '2025',
    weeks: {
      1: { fetchedAt: 1000, final: true },
      2: { fetchedAt: 2000, final: true },
    },
  };
  const liveSeason = {
    ts: Date.now(),
    schemaVersion: STATS_CACHE_SCHEMA_VERSION,
    season: '2026',
    weeks: {
      1: { fetchedAt: 1000, final: true },
      2: { fetchedAt: 2000, final: false },
    },
  };
  const emptySeason = {
    ts: Date.now(),
    schemaVersion: STATS_CACHE_SCHEMA_VERSION,
    season: '2026',
    weeks: {},
  };

  assert.equal(isCompletedStatsEntry('sleeper:2025', completedSeason), true);
  assert.equal(isCompletedStatsEntry('sleeper:2026', liveSeason), false);
  assert.equal(isCompletedStatsEntry('sleeper:2026', emptySeason), false);
  assert.equal(isCompletedStatsEntry('sleeper:2025', { ...completedSeason, schemaVersion: 1 }), false);
});
