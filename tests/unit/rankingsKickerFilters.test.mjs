import assert from 'node:assert/strict';
import test from 'node:test';

import {
  KICKER_DERIVED_SORT_OPTIONS,
  compareKickerDerivedTieBreaker,
  formatKickerSortValue,
  getKickerDerivedSortContribution,
  isRawOnlySortAvailable,
} from '../../src/utils/rankingsKickerStats.js';

const optionById = Object.fromEntries(KICKER_DERIVED_SORT_OPTIONS.map((option) => [option.id, option]));

test('computes fg_pct, xp_pct, and overall_pct from season totals and fallbacks', () => {
  const fgNormal = getKickerDerivedSortContribution({ fgm: 31, fga: 34, xpm: 42, xpa: 43 }, null, 'fg_pct');
  assert.equal(fgNormal.made, 31);
  assert.equal(fgNormal.attempts, 34);
  assert.equal(fgNormal.secondaryText, '31/34');
  assert.ok(Math.abs(fgNormal.raw - (31 / 34) * 100) < 1e-9);

  // Sleeper omits fgm/xpm when zero in a week; 0-for-2 must yield 0%, not null.
  const fgZero = getKickerDerivedSortContribution({ fgmiss: 2 }, null, 'fg_pct');
  assert.equal(fgZero.raw, 0);
  assert.equal(fgZero.made, 0);
  assert.equal(fgZero.attempts, 2);
  assert.equal(fgZero.secondaryText, '0/2');

  // Fallback when fga/xpa are omitted and only made + miss counts are present.
  const xpFallback = getKickerDerivedSortContribution({ xpm: 19, xpmiss: 1 }, null, 'xp_pct');
  assert.equal(xpFallback.raw, 95);
  assert.equal(xpFallback.made, 19);
  assert.equal(xpFallback.attempts, 20);
  assert.equal(xpFallback.secondaryText, '19/20');

  const overall = getKickerDerivedSortContribution({ fgm: 20, fga: 22, xpm: 28, xpa: 28 }, null, 'overall_pct');
  assert.equal(overall.raw, 96);
  assert.equal(overall.made, 48);
  assert.equal(overall.attempts, 50);
  assert.equal(overall.secondaryText, '48/50');

  // Zero attempts must return null so players without attempts are excluded.
  const noFgAttempts = getKickerDerivedSortContribution({ fgm: 0, fga: 0, xpm: 3, xpa: 3 }, null, 'fg_pct');
  assert.equal(noFgAttempts.raw, null);
  assert.equal(noFgAttempts.secondaryText, null);

  const noXpAttempts = getKickerDerivedSortContribution({ fgm: 2, fga: 2 }, null, 'xp_pct');
  assert.equal(noXpAttempts.raw, null);

  const noKicksAtAll = getKickerDerivedSortContribution({ gp: 1 }, null, 'overall_pct');
  assert.equal(noKicksAtAll.raw, null);
});

test('computes fg_long using max weekly fgm_lng and heals stale summed seasonStats', () => {
  const healed = getKickerDerivedSortContribution(
    { fgm: 12, fga: 14, fgm_lng: 162 },
    [
      { week: 1, fgm_lng: 58 },
      { week: 2, fgm_lng: 49 },
      { week: 3, fgm_lng: 55 },
    ],
    'fg_long',
  );
  assert.equal(healed.raw, 58);
  assert.equal(healed.made, 12);
  assert.equal(healed.attempts, 14);
  assert.equal(healed.secondaryText, '12/14');

  // Falls back to seasonStats.fgm_lng when weekly rows omit fgm_lng.
  const fallback = getKickerDerivedSortContribution(
    { fgm: 8, fga: 9, fgm_lng: 54 },
    [{ week: 1, fgm: 2 }],
    'fg_long',
  );
  assert.equal(fallback.raw, 54);
  assert.equal(fallback.secondaryText, '8/9');

  // Missing or zero fgm_lng yields null.
  const missingLong = getKickerDerivedSortContribution({ fgm: 0, fga: 1, fgm_lng: 0 }, [{ week: 1, fga: 1 }], 'fg_long');
  assert.equal(missingLong.raw, null);
});

test('formats percentage and yardage kicker values consistently', () => {
  assert.equal(formatKickerSortValue(100, optionById.fg_pct), '100%');
  assert.equal(formatKickerSortValue(91.176, optionById.fg_pct), '91.2%');
  assert.equal(formatKickerSortValue(99.96, optionById.xp_pct), '100%');
  assert.equal(formatKickerSortValue(0, optionById.overall_pct), '0%');
  assert.equal(formatKickerSortValue(64, optionById.fg_long), '64 yd');
  assert.equal(formatKickerSortValue(null, optionById.fg_pct), '—');
  assert.equal(formatKickerSortValue(Number.NaN, optionById.fg_long), '—');
});

test('breaks ties by attempt volume for percentages and made FGs for fg_long', () => {
  const highVol = getKickerDerivedSortContribution({ fgm: 12, fga: 12 }, null, 'fg_pct');
  const lowVol = getKickerDerivedSortContribution({ fgm: 1, fga: 1 }, null, 'fg_pct');
  assert.ok(compareKickerDerivedTieBreaker(highVol, lowVol, optionById.fg_pct) < 0);

  const ratioHigh = getKickerDerivedSortContribution({ fgm: 3, fga: 9 }, null, 'fg_pct');
  const ratioLow = getKickerDerivedSortContribution({ fgm: 1, fga: 3 }, null, 'fg_pct');
  assert.ok(Math.abs(ratioHigh.raw - ratioLow.raw) < 1e-9);
  assert.ok(compareKickerDerivedTieBreaker(ratioHigh, ratioLow, optionById.fg_pct) < 0);

  const longMoreMade = getKickerDerivedSortContribution({ fgm: 20, fga: 24, fgm_lng: 58 }, null, 'fg_long');
  const longFewerMade = getKickerDerivedSortContribution({ fgm: 12, fga: 24, fgm_lng: 58 }, null, 'fg_long');
  assert.ok(compareKickerDerivedTieBreaker(longMoreMade, longFewerMade, optionById.fg_long) < 0);
});

test('gates raw-only kicker sorts to leagues and filters that include K', () => {
  const withKicker = ['ALL', 'QB', 'RB', 'WR', 'TE', 'K', 'DEF'];
  const withoutKicker = ['ALL', 'QB', 'RB', 'WR', 'TE', 'DEF'];

  assert.equal(isRawOnlySortAvailable(optionById.fg_long, ['K'], withKicker), true);
  assert.equal(isRawOnlySortAvailable(optionById.fg_pct, ['QB', 'RB', 'WR', 'TE', 'K'], withKicker), true);
  assert.equal(isRawOnlySortAvailable(optionById.xp_pct, [], withKicker), true);
  assert.equal(isRawOnlySortAvailable(optionById.overall_pct, ['QB'], withKicker), false);
  assert.equal(isRawOnlySortAvailable(optionById.fg_long, ['DEF'], withKicker), false);

  assert.equal(isRawOnlySortAvailable(optionById.fg_long, ['QB', 'RB', 'WR', 'TE'], withoutKicker), false);
  assert.equal(isRawOnlySortAvailable(optionById.fg_pct, ['K'], withoutKicker), false);
  assert.equal(isRawOnlySortAvailable(optionById.overall_pct, [], ['ALL']), false);
});
