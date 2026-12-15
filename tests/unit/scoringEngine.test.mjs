import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  calcPoints,
  calcPointsFromTotals,
  DEFAULT_SCORING,
  importLeagueScoring,
  normalizeScoringProfile,
} from '../../src/utils/scoringEngine.js';

describe('scoring engine profiles', () => {
  it('keeps flat Sleeper-style scoring unchanged', () => {
    const scoring = { ...DEFAULT_SCORING, pass_td: 4, pass_yd: 0.04, rec: 1 };
    const points = calcPoints({ pass_yd: 250, pass_td: 2, rec: 5 }, scoring, 'QB');
    assert.equal(points, 23);
  });

  it('applies field-goal yard bonuses and scores IDP stats for whoever records them', () => {
    assert.equal(calcPoints({ fgm_yds_over_30: 22 }, {
      ...DEFAULT_SCORING,
      fgm_yds_over_30: 0.1,
    }, 'K'), 2.2);
    // Sleeper pays IDP stats to whoever records them: a receiver's tackle
    // after an interception earns the league's tackle points (verified against
    // Sleeper's awarded totals across 38 leagues).
    assert.equal(calcPoints({ idp_tkl: 4, idp_tkl_ast: 2 }, {
      ...DEFAULT_SCORING,
      idp_tkl: 1,
      idp_tkl_ast: 0.5,
    }, 'WR'), 5);
    assert.equal(calcPoints({ idp_tkl: 4, idp_tkl_ast: 2 }, {
      ...DEFAULT_SCORING,
      idp_tkl: 1,
      idp_tkl_ast: 0.5,
    }, 'LB'), 5);
  });

  it('applies position overrides by player position', () => {
    const profile = normalizeScoringProfile({
      settings: { ...DEFAULT_SCORING, rush_yd: 0.1 },
      positionOverrides: { QB: { rush_yd: 0.05 }, RB: { rush_yd: 0.2 } },
    });

    assert.equal(profile.provider, 'sleeper');
    assert.equal(calcPoints({ rush_yd: 10 }, profile, 'QB'), 0.5);
    assert.equal(calcPoints({ rush_yd: 10 }, profile, 'RB'), 2);
    assert.equal(calcPoints({ rush_yd: 10 }, profile, 'WR'), 1);
  });

  it('uses applied fantasy totals before recalculating raw stats', () => {
    const profile = normalizeScoringProfile({ ...DEFAULT_SCORING, rush_yd: 0.1 });

    assert.equal(calcPoints({ rush_yd: 999, _fantasyPoints: 7.25 }, profile, 'RB'), 7.25);
    assert.equal(calcPointsFromTotals({ rush_yd: 1000, _fantasyPoints: 101.4 }, profile, 'RB'), 101.4);
  });

  it('ignores team result settings that Sleeper leagues never carry', () => {
    assert.deepEqual(importLeagueScoring({ team_win: 3, team_loss: -3 }), {});
    assert.equal(calcPoints({ pass_td: 1, team_win: 1 }, { ...DEFAULT_SCORING, pass_td: 4 }, 'QB'), 4);
  });
});

// Each case below was a real mismatch against the points Sleeper awarded in
// sampled leagues (38 scoring systems, 2025 season, 126,264 player-weeks).
describe('Sleeper-native scoring parity', () => {
  it('scores a per-carry setting for every position, not only running backs', async () => {
    const { importLeagueScoring } = await import('../../src/utils/scoringEngine.js');
    const scoring = importLeagueScoring({ rush_att: 0.1, rush_yd: 0.1 });
    assert.equal(calcPoints({ rush_att: 10, rush_yd: 50 }, scoring, 'QB'), 6);
  });

  it('keeps a real line that nets to zero at zero', async () => {
    const { importLeagueScoring } = await import('../../src/utils/scoringEngine.js');
    const scoring = importLeagueScoring({ fgmiss: -1, fgmiss_30_39: -1, xpm: 1 });
    // A missed 35-yarder (both miss keys) against two extra points: 0, not Sleeper's generic pts_ppr.
    assert.equal(calcPoints({ fgmiss: 1, fgmiss_30_39: 1, xpm: 2, pts_ppr: 1 }, scoring, 'K'), 0);
  });

  it('counts rushing first downs in a tight end first-down bonus and prefers Sleeper\'s own count', async () => {
    const { importLeagueScoring } = await import('../../src/utils/scoringEngine.js');
    const scoring = importLeagueScoring({ bonus_fd_te: 0.5 });
    assert.equal(calcPoints({ rec_fd: 1, rush_fd: 1 }, scoring, 'TE'), 1);
    assert.equal(calcPoints({ rec_fd: 1, rush_fd: 1, bonus_fd_te: 3 }, scoring, 'TE'), 1.5);
  });

  it('pays a two-way player the reception bonus Sleeper\'s line carries', async () => {
    const { importLeagueScoring } = await import('../../src/utils/scoringEngine.js');
    const scoring = importLeagueScoring({ rec: 1, bonus_rec_wr: 0.5 });
    // Listed at DB, caught four passes as a receiver.
    assert.equal(calcPoints({ rec: 4, bonus_rec_wr: 4 }, scoring, 'DB'), 6);
  });

  it('scores 50+ yard field goal settings and never a phantom return-TD default', async () => {
    const { importLeagueScoring } = await import('../../src/utils/scoringEngine.js');
    const scoring = importLeagueScoring({ fgm_50p: 2, fgmiss_50p: -1, st_td: 0 });
    assert.equal(calcPoints({ fgm_50p: 1, fgmiss_50p: 1 }, scoring, 'K'), 1);
    assert.equal(calcPoints({ ret_td: 1, st_td: 1 }, scoring, 'RB'), 0);
  });
});
