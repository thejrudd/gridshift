import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { reconcileFantasyScore } from '../../src/utils/fantasyScoreDiagnostics.js';
import { normalizeScoringProfile } from '../../src/utils/scoringEngine.js';

const bakerWeekOneStats = {
  week: 1,
  pass_cmp: 17,
  pass_inc: 15,
  pass_yd: 167,
  pass_td: 3,
  pass_sack: 1,
  rush_att: 5,
  rush_yd: 39,
  gp: 1,
};

const scoringProfile = normalizeScoringProfile({
  pass_cmp: 0.5,
  pass_inc: -0.5,
  pass_yd: 0.2,
  pass_td: 4,
  bonus_pass_td_40p: 3,
  pass_int: -3,
  rush_att: 0.1,
  rush_yd: 0.5,
  pass_sack: -2,
});

describe('fantasy score diagnostics', () => {
  it('identifies likely missing scoring items from an expected total', () => {
    const result = reconcileFantasyScore({
      players: {
        '4881': { full_name: 'Baker Mayfield', position: 'QB' },
      },
      weeklyStats: {
        '4881': [bakerWeekOneStats],
      },
      scoringSettings: scoringProfile,
      player: 'Baker Mayfield',
      week: 1,
      expected: 67.4,
    });

    assert.equal(result.ok, true);
    assert.equal(result.status, 'mismatch');
    assert.equal(result.gridshiftTotal, 64.4);
    assert.equal(result.delta, 3);
    assert.equal(result.missingCandidates[0].scoringKey, 'bonus_pass_td_40p');
    assert.equal(result.missingCandidates[0].unitsNeeded, 1);
  });

  it('confirms the score once the missing bonus stat is present', () => {
    const result = reconcileFantasyScore({
      players: {
        '4881': { full_name: 'Baker Mayfield', position: 'QB' },
      },
      weeklyStats: {
        '4881': [{ ...bakerWeekOneStats, pass_td_40p: 1 }],
      },
      scoringSettings: scoringProfile,
      playerId: '4881',
      week: 1,
      expected: 67.4,
    });

    assert.equal(result.ok, true);
    assert.equal(result.status, 'match');
    assert.equal(result.gridshiftTotal, 67.4);
    assert.deepEqual(result.missingCandidates, []);
  });
});
