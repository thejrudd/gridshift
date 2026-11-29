import test from 'node:test';
import assert from 'node:assert/strict';
import { findKtcDraftPick, findKtcDraftPickBaseline, getKtcValue } from '../../src/utils/ktcApi.js';
import { valueDraftPick } from '../../src/utils/tradeEngine.js';

function makePick(playerName, oneQb, sf = oneQb) {
  return {
    playerName,
    position: 'RDP',
    mflid: playerName.toLowerCase().replace(/\s+/g, '-'),
    oneQBValues: { value: oneQb },
    superflexValues: { value: sf },
  };
}

function makePool() {
  // Include real player anchors so normalizeKtcMarketValue has a full distribution
  const players = Array.from({ length: 40 }, (_, i) => ({
    playerName: `Player ${i + 1}`,
    position: i % 2 === 0 ? 'WR' : 'RB',
    mflid: `p-${i + 1}`,
    oneQBValues: { value: 9500 - i * 200 },
    superflexValues: { value: 9500 - i * 200 },
  }));
  return [
    ...players,
    // KTC lists 2026 and 2027 picks, with Early >> Mid >> Late
    makePick('2026 Early 1st', 7600, 7800),
    makePick('2026 Mid 1st', 6200, 6400),
    makePick('2026 Late 1st', 5100, 5300),
    makePick('2027 Early 1st', 7000, 7200),
    makePick('2027 Mid 1st', 5800, 6000),
    makePick('2027 Late 1st', 4800, 5000),
    makePick('2026 Early 2nd', 4100, 4200),
    makePick('2026 Mid 2nd', 3400, 3500),
    makePick('2026 Late 2nd', 2800, 2900),
    makePick('2027 Early 2nd', 3800, 3900),
    makePick('2027 Mid 2nd', 3100, 3200),
    makePick('2027 Late 2nd', 2600, 2700),
    makePick('2026 Mid 3rd', 2100, 2200),
    makePick('2027 Mid 3rd', 1900, 2000),
  ];
}

test('unlisted future pick year anchors on latest listed Mid baseline, never Early', () => {
  const pool = makePool();
  const y2026 = findKtcDraftPickBaseline(2026, 1, pool);
  const y2027 = findKtcDraftPickBaseline(2027, 1, pool);
  const y2028 = findKtcDraftPickBaseline(2028, 1, pool);
  const y2029 = findKtcDraftPickBaseline(2029, 1, pool);

  assert.equal(getKtcValue(y2026, '1qb'), 6200);
  assert.equal(getKtcValue(y2027, '1qb'), 5800);
  // 2028 must discount progressively from 2027 Mid (5800), NOT jump to 2026 Early (7600) or 2027 Early (7000)
  assert.ok(getKtcValue(y2028, '1qb') < 5800, `expected 2028 (${getKtcValue(y2028, '1qb')}) < 2027 Mid (5800)`);
  assert.ok(getKtcValue(y2029, '1qb') < getKtcValue(y2028, '1qb'), 'expected 2029 < 2028');
  assert.ok(getKtcValue(y2028, 'superflex') < 6000, 'expected SF 2028 < 2027 Mid SF (6000)');
});

test('findKtcDraftPick preserves requested Mid quality for unlisted future years', () => {
  const pool = makePool();
  const mid2028 = findKtcDraftPick(2028, 1, 'Mid', pool);
  const early2028 = findKtcDraftPick(2028, 1, 'Early', pool);
  assert.ok(mid2028 && early2028);
  assert.ok(
    getKtcValue(mid2028, '1qb') < getKtcValue(early2028, '1qb'),
    'unlisted Mid pick must stay strictly below unlisted Early pick',
  );
  assert.ok(getKtcValue(mid2028, '1qb') <= 5800, 'unlisted Mid pick must not exceed latest listed Mid');
});

test('valueDraftPick keeps year N+1 <= year N across listed, unlisted, and late rounds', () => {
  const pool = makePool();
  for (const round of [1, 2, 3, 4]) {
    for (const leagueType of ['1qb', 'superflex']) {
      const vals = [2026, 2027, 2028, 2029, 2030, 2031].map((year) => (
        valueDraftPick(
          { year: String(year), round, key: `${year}|${round}` },
          { ktcPlayers: pool, leagueType, currentSeason: '2026' },
        ).val
      ));
      for (let i = 1; i < vals.length; i += 1) {
        assert.ok(
          vals[i] <= vals[i - 1],
          `round ${round} (${leagueType}): year ${2026 + i} (${vals[i]}) exceeded year ${2025 + i} (${vals[i - 1]})`,
        );
      }
    }
  }
});
