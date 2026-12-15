import assert from 'node:assert/strict';
import test from 'node:test';

import { buildScoringModelOptions } from '../../src/utils/scoringModelOptions.js';

test('Scoring offers newer and older linked models independently of the results year', () => {
  const options = buildScoringModelOptions({
    resultSeason: '2025',
    activeLeague: { league_id: 'league-2025', name: 'GridShift', season: '2025' },
    linkedLeagueHistory: [
      { season: '2024', league: { league_id: 'league-2024', name: 'GridShift', season: '2024' } },
      { season: '2026', league: { league_id: 'league-2026', name: 'GridShift', season: '2026' } },
      { season: '2025', league: { league_id: 'league-2025', name: 'GridShift', season: '2025' } },
    ],
  });

  assert.deepEqual(options.map((option) => option.season), ['2026', '2025', '2024']);
  assert.equal(options.find((option) => option.season === '2026')?.leagueId, 'league-2026');
  assert.equal(options.find((option) => option.isResultSeason)?.season, '2025');
});

test('Scoring adds the results year from the active league when history lacks it', () => {
  const options = buildScoringModelOptions({
    resultSeason: '2025',
    activeLeague: { league_id: 'league-2025', name: 'GridShift', season: '2025' },
    linkedLeagueHistory: [
      { season: '2024', league: { league_id: 'league-2024', name: 'GridShift', season: '2024' } },
    ],
  });

  assert.deepEqual(options.map((option) => option.season), ['2025', '2024']);
  const resultOption = options.find((option) => option.isResultSeason);
  assert.equal(resultOption?.leagueId, 'league-2025');
  assert.equal(resultOption?.league?.league_id, 'league-2025');
});
