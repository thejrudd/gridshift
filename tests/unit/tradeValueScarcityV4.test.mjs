import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SCORING, importLeagueScoring } from '../../src/utils/scoringEngine.js';
import { productionAdjustedValue } from '../../src/utils/ktcApi.js';
import { computeTradePlayerValueDetail } from '../../src/utils/tradeValue.js';
import { computeRosterSpotAdjustment, detectLeagueFormat, detectLeagueType } from '../../src/utils/tradeEngine.js';
import {
  TRADE_VALUE_SCALE_ID,
  LEGACY_TRADE_VALUE_SCALE_IDS,
  resolveTradeSlotGroups,
  computePositionLocalCeilings,
  computeLeagueRosterSpotValue,
  computeFantasyViabilityTradeValues,
  getTradeAvailabilityFactor,
  getPositionAgeWindow,
  getIdpAgeFactor,
  normalizeKtcMarketValues,
  normalizeKtcMarketValue,
  combineTradeValueSignals,
} from '../../src/utils/tradeValueScale.js';

function buildRealisticLeaguePool({ heavyIdp = false } = {}) {
  const players = {};
  const seasonStats = {};
  const gp = 12;

  const add = (pos, ppgs, statKey, snapShareVal = 0.95) => {
    ppgs.forEach((ppg, i) => {
      const id = `${pos}-${i + 1}`;
      players[id] = { position: pos, full_name: `${pos} Player ${i + 1}` };
      if (statKey === 'pass_yd') {
        seasonStats[id] = { gp, pass_yd: ppg * gp * 25, off_snp: gp * 65 * snapShareVal, tm_off_snp: gp * 65 };
      } else if (statKey === 'rec_yd') {
        seasonStats[id] = { gp, rec_yd: ppg * gp * 10, off_snp: gp * 65 * snapShareVal, tm_off_snp: gp * 65 };
      } else {
        seasonStats[id] = { gp, [statKey]: ppg * gp, def_snp: gp * 65 * snapShareVal, tm_def_snp: gp * 65 };
      }
    });
  };

  // Realistic 12-team distributions:
  // QB: flat slope (QB1=23.5, QB9=18.0, QB12=17.0, QB13-15=16.0-16.5)
  add('QB', [23.5, 22, 21, 20.5, 20, 19.5, 19, 18.5, 18, 17.6, 17.3, 17.0, 16.5, 16.2, 16.0, 15.5, 15, 14.5, 14, 13.5, 13, 12.5, 12, 11.5, 11, 10.5, 10, 9.5, 9, 8.5], 'pass_yd', 1.0);
  // RB: steep positional cliff (RB1=21.5, RB3=18.0, RB12=13.4, RB24=10.3, waivers~5.0)
  add('RB', [21.5, 19.5, 18.0, 17.2, 16.5, 15.8, 15.2, 14.8, 14.4, 14.0, 13.7, 13.4, 13.0, 12.7, 12.4, 12.1, 11.8, 11.5, 11.3, 11.1, 10.9, 10.7, 10.5, 10.3, 9.8, 9.4, 9.0, 8.7, 8.4, 8.1, 7.8, 7.5, 7.2, 6.9, 6.6, 6.3, 6.0, 5.7, 5.4, 5.2, 5.0, 4.8, 4.6, 4.4, 4.2, 4.0], 'rec_yd', 0.72);
  // WR: steep elite tier (WR1=22.0, WR12=15.1, WR24=12.1, waivers~7.5)
  add('WR', [22.0, 20.5, 19.2, 18.4, 17.8, 17.2, 16.8, 16.4, 16.0, 15.7, 15.4, 15.1, 14.8, 14.5, 14.2, 13.9, 13.6, 13.3, 13.1, 12.9, 12.7, 12.5, 12.3, 12.1, 11.7, 11.4, 11.1, 10.8, 10.5, 10.2, 9.9, 9.6, 9.3, 9.0, 8.8, 8.6, 8.4, 8.2, 8.0, 7.8, 7.6, 7.4, 7.2, 7.0, 6.8, 6.6], 'rec_yd', 0.85);
  // TE: steep elite top, flat middle
  add('TE', [16.0, 14.5, 13.0, 12.2, 11.5, 11.0, 10.5, 10.1, 9.8, 9.5, 9.2, 9.0, 8.6, 8.3, 8.0, 7.7, 7.4, 7.1, 6.9, 6.7, 6.5, 6.3, 6.1, 5.9], 'rec_yd', 0.80);

  if (!heavyIdp) {
    // Standard flat-slope LB pool (LB1=11.5, LB12=9.5, waivers~7.8)
    add('LB', [11.5, 11.1, 10.8, 10.6, 10.4, 10.2, 10.0, 9.9, 9.8, 9.7, 9.6, 9.5, 9.3, 9.1, 9.0, 8.9, 8.8, 8.7, 8.6, 8.5, 8.4, 8.3, 8.2, 8.1, 7.9, 7.8, 7.7, 7.6, 7.5, 7.4], 'idp_tkl_solo', 0.95);
  } else {
    // Heavy-IDP scoring with a genuine unicorn cliff (LB1=24.0, LB12=13.0, waivers~8.8)
    add('LB', [24.0, 20.5, 18.5, 17.0, 16.0, 15.2, 14.6, 14.2, 13.8, 13.5, 13.2, 13.0, 12.2, 11.8, 11.5, 11.2, 10.9, 10.6, 10.3, 10.0, 9.8, 9.6, 9.4, 9.2, 8.9, 8.7, 8.5, 8.3, 8.1, 7.9], 'idp_tkl_solo', 0.95);
  }

  return { players, seasonStats };
}

const ROSTERS_12 = Array.from({ length: 12 }, (_, t) => ({
  players: [
    `QB-${t + 1}`, `QB-${t + 13}`,
    `RB-${t + 1}`, `RB-${t + 13}`, `RB-${t + 25}`,
    `WR-${t + 1}`, `WR-${t + 13}`, `WR-${t + 25}`,
    `TE-${t + 1}`, `TE-${t + 13}`,
    `LB-${t + 1}`, `LB-${t + 13}`,
  ],
}));

const SCORING = { ...DEFAULT_SCORING, ...importLeagueScoring({ idp_tkl_solo: 1 }) };
const LEAGUE_1QB = { roster_positions: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'LB', 'BN', 'BN', 'BN', 'BN'] };
const LEAGUE_SF = { roster_positions: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'SUPER_FLEX', 'LB', 'BN', 'BN', 'BN', 'BN'] };

describe('Trade Valuation v4 — Positional Drop-Off & Scarcity Recalibration', () => {
  it('identifies v4 as current scale and marks v3 as legacy', () => {
    assert.equal(TRADE_VALUE_SCALE_ID, 'fantasy-baseline-0-100-v4');
    assert.ok(LEGACY_TRADE_VALUE_SCALE_IDS.includes('fantasy-baseline-0-100-v3'));
  });

  it('values an 18 PPG RB3 dramatically higher than an 18 PPG QB9 in 12-team 1QB (>2.3x ratio)', () => {
    const pool = buildRealisticLeaguePool();
    const values = computeFantasyViabilityTradeValues({
      ...pool,
      scoringSettings: SCORING,
      league: LEAGUE_1QB,
      rosters: ROSTERS_12,
    });

    const rb3 = values.get('RB-3');
    const qb9 = values.get('QB-9');
    assert.ok(rb3 > qb9 * 2.3, `expected RB3 (${rb3}) > 2.3x QB9 (${qb9}), ratio=${(rb3 / qb9).toFixed(2)}`);
  });

  it('prevents two mediocre starters from outscoring an elite WR1 or RB1', () => {
    const pool = buildRealisticLeaguePool();
    const values = computeFantasyViabilityTradeValues({
      ...pool,
      scoringSettings: SCORING,
      league: LEAGUE_1QB,
      rosters: ROSTERS_12,
    });

    const wr1 = values.get('WR-1');
    const wr24 = values.get('WR-24');
    const rb1 = values.get('RB-1');
    const rb24 = values.get('RB-24');
    assert.ok(wr1 > wr24 * 2, `expected WR1 (${wr1}) > 2x WR24 (${wr24 * 2})`);
    assert.ok(rb1 > rb24 * 2, `expected RB1 (${rb1}) > 2x RB24 (${rb24 * 2})`);
  });

  it('keeps flat-slope IDP LB1 modest while letting a genuine heavy-IDP cliff outlier earn high value without caps', () => {
    const flatPool = buildRealisticLeaguePool({ heavyIdp: false });
    const heavyPool = buildRealisticLeaguePool({ heavyIdp: true });

    const flatValues = computeFantasyViabilityTradeValues({
      ...flatPool,
      scoringSettings: SCORING,
      league: LEAGUE_1QB,
      rosters: ROSTERS_12,
    });
    const heavyValues = computeFantasyViabilityTradeValues({
      ...heavyPool,
      scoringSettings: SCORING,
      league: LEAGUE_1QB,
      rosters: ROSTERS_12,
    });

    const flatLb1 = flatValues.get('LB-1');
    const heavyLb1 = heavyValues.get('LB-1');
    assert.ok(flatLb1 <= 35, `expected flat-slope LB1 (${flatLb1}) to stay modest (<=35)`);
    assert.ok(heavyLb1 >= 70, `expected heavy-IDP cliff LB1 (${heavyLb1}) to earn high value organically (>=70)`);
    assert.ok(heavyLb1 > flatLb1 * 2.5, `expected heavy LB1 (${heavyLb1}) >> flat LB1 (${flatLb1})`);
  });

  it('applies IDP snap share as a production-anchored multiplier without inflating low-VOW defenders', () => {
    const heavyPool = buildRealisticLeaguePool({ heavyIdp: true });
    // Give LB-2 and LB-3 identical 20.5 PPG, but LB-2 is every-down (98% snaps) and LB-3 is situational (45% snaps).
    heavyPool.seasonStats['LB-2'].def_snp = 12 * 65 * 0.98;
    heavyPool.seasonStats['LB-3'].idp_tkl_solo = 20.5 * 12;
    heavyPool.seasonStats['LB-3'].def_snp = 12 * 65 * 0.45;

    const values = computeFantasyViabilityTradeValues({
      ...heavyPool,
      scoringSettings: SCORING,
      league: LEAGUE_1QB,
      rosters: ROSTERS_12,
    });

    const everyDown = values.get('LB-2');
    const rotational = values.get('LB-3');
    assert.ok(everyDown > rotational + 5, `expected every-down IDP (${everyDown}) > rotational IDP (${rotational}) + 5`);

    // Shrink toward 1.0 when fewer than 4 snap-share games are observed.
    const smallSample = buildRealisticLeaguePool({ heavyIdp: true });
    smallSample.seasonStats['LB-3'].idp_tkl_solo = 20.5 * 12;
    const weeklyStats = {
      'LB-3': [{ week: 1, def_snp: 29, tm_def_snp: 65 }], // 1 game at ~45% snaps
    };
    const smallValues = computeFantasyViabilityTradeValues({
      ...smallSample,
      weeklyStats,
      scoringSettings: SCORING,
      league: LEAGUE_1QB,
      rosters: ROSTERS_12,
    });
    assert.ok(
      smallValues.get('LB-3') > rotational,
      `expected 1-game rotational discount (${smallValues.get('LB-3')}) to be softer than 4+ game discount (${rotational})`,
    );
  });

  it('organically lifts QBs in Superflex relative to 1QB', () => {
    const pool = buildRealisticLeaguePool();
    const oneQb = computeFantasyViabilityTradeValues({
      ...pool,
      scoringSettings: SCORING,
      league: LEAGUE_1QB,
      rosters: ROSTERS_12,
    });
    const superflex = computeFantasyViabilityTradeValues({
      ...pool,
      scoringSettings: SCORING,
      league: LEAGUE_SF,
      rosters: ROSTERS_12,
    });

    assert.ok(superflex.get('QB-1') > oneQb.get('QB-1') + 20, `expected SF QB1 (${superflex.get('QB-1')}) >> 1QB QB1 (${oneQb.get('QB-1')})`);
    assert.ok(superflex.get('QB-9') > oneQb.get('QB-9') + 15, `expected SF QB9 (${superflex.get('QB-9')}) >> 1QB QB9 (${oneQb.get('QB-9')})`);
  });

  it('preserves KTC market convexity and uses 75/25 in Redraft vs 50/50 in Dynasty', () => {
    const ktcPlayers = [
      { mflid: 'm1', playerName: 'Elite Star', position: 'WR', oneQBValues: { value: 9999 }, superflexValues: { value: 9999 } },
      { mflid: 'm2', playerName: 'Tier1 Star', position: 'RB', oneQBValues: { value: 8800 }, superflexValues: { value: 8800 } },
      { mflid: 'm3', playerName: 'Mid Starter', position: 'WR', oneQBValues: { value: 3600 }, superflexValues: { value: 3600 } },
    ];
    const market = normalizeKtcMarketValues(ktcPlayers, '1qb');
    const eliteScore = market.get(ktcPlayers[1]); // 8800
    const midScore = market.get(ktcPlayers[2]); // 3600
    assert.ok(eliteScore > midScore * 2, `expected convex KTC 8800 (${eliteScore}) > 2x 3600 (${midScore * 2})`);
    assert.equal(normalizeKtcMarketValue(8800, ktcPlayers, '1qb'), eliteScore);
    assert.equal(normalizeKtcMarketValue(3600, ktcPlayers, '1qb'), midScore);

    // Direct combine checks:
    assert.equal(combineTradeValueSignals(40, 80), 50); // Redraft 75/25: 30 + 20 = 50
    assert.equal(combineTradeValueSignals(40, 80, { isDynasty: true }), 60); // Dynasty 50/50: 20 + 40 = 60
    assert.equal(combineTradeValueSignals(40, 80, { format: 'dynasty' }), 60);

    // End-to-end through computeTradePlayerValueDetail:
    const players = { p1: { position: 'WR', full_name: 'Mid Starter', mfl_id: 'm3' } };
    const utilityMap = new Map([['p1', 80]]);
    const redraftDetail = computeTradePlayerValueDetail({
      id: 'p1',
      players,
      adjustedKtcPlayers: ktcPlayers,
      adjustedDynastyKtcPlayers: ktcPlayers,
      leagueType: '1qb',
      format: 'redraft',
      scoringSettings: SCORING,
      leagueUtilityValueMap: utilityMap,
      ktcMarketValueMap: market,
      dynastyMarketValueMap: market,
    });
    const dynastyDetail = computeTradePlayerValueDetail({
      id: 'p1',
      players,
      adjustedKtcPlayers: ktcPlayers,
      adjustedDynastyKtcPlayers: ktcPlayers,
      leagueType: '1qb',
      format: 'dynasty',
      scoringSettings: SCORING,
      leagueUtilityValueMap: utilityMap,
      ktcMarketValueMap: market,
      dynastyMarketValueMap: market,
    });

    assert.equal(redraftDetail.valueScale, TRADE_VALUE_SCALE_ID);
    assert.equal(redraftDetail.value, Math.round(80 * 0.75 + midScore * 0.25));
    assert.equal(dynastyDetail.value, Math.round(80 * 0.5 + midScore * 0.5));
  });

  it('keeps productionAdjustedValue null propagation untouched', () => {
    assert.equal(productionAdjustedValue(null, 15, 12), null);
    assert.equal(productionAdjustedValue(5000, null, 12), 5000);
    assert.equal(productionAdjustedValue(5000, 15, null), 5000);
    assert.equal(productionAdjustedValue(5000, 15, 0), 5000);
    assert.ok(productionAdjustedValue(5000, 18, 12) > 5000);
  });

  it('resolves arbitrary custom flex strings and structured GridShift Fantasy slots dynamically', () => {
    assert.deepEqual(resolveTradeSlotGroups('RB/TE'), ['RB', 'TE']);
    assert.deepEqual(resolveTradeSlotGroups('QB_WR_FLEX'), ['QB', 'WR']);
    assert.deepEqual(resolveTradeSlotGroups('DL-LB'), ['DL', 'LB']);
    assert.deepEqual(resolveTradeSlotGroups({ label: 'Power Flex', eligible: ['RB', 'TE'] }), ['RB', 'TE']);
    assert.deepEqual(resolveTradeSlotGroups({ positions: ['EDGE', 'ILB', 'CB'] }), ['DL', 'LB', 'DB']);
    assert.deepEqual(resolveTradeSlotGroups(['WR', 'TE']), ['WR', 'TE']);
    assert.equal(resolveTradeSlotGroups('BN'), null);
    assert.equal(resolveTradeSlotGroups('IR'), null);
    assert.equal(resolveTradeSlotGroups({ type: 'BN', isBench: true }), null);

    // Custom QB flex and 2QB lineups are recognized as Superflex automatically.
    assert.equal(detectLeagueType({ roster_positions: ['QB', 'RB', 'WR', 'TE', { label: 'Any Off', eligible: ['QB', 'WR', 'RB'] }] }), 'sf');
    assert.equal(detectLeagueType({ roster_positions: ['QB', 'RB', 'WR', 'QB/TE'] }), 'sf');
    assert.equal(detectLeagueType({ roster_positions: ['QB', 'QB', 'RB', 'WR'] }), 'sf');
    assert.equal(detectLeagueType({ roster_positions: ['QB', 'RB', 'WR', 'TE', 'RB/TE'] }), '1qb');
  });

  it('uses custom flex slots in baseline demand without hardcoded slot names', () => {
    const pool = buildRealisticLeaguePool();
    const baseLeague = { roster_positions: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'BN', 'BN'] };
    const customFlexLeague = {
      roster_positions: [
        'QB', 'RB', 'RB', 'WR', 'WR', 'TE',
        { label: 'Heavy Flex', eligible: ['RB', 'TE'] },
        { label: 'QB/TE Flex', eligible: ['QB', 'TE'] },
        'BN', 'BN',
      ],
    };
    const baseValues = computeFantasyViabilityTradeValues({
      ...pool, scoringSettings: SCORING, league: baseLeague, rosters: ROSTERS_12,
    });
    const customValues = computeFantasyViabilityTradeValues({
      ...pool, scoringSettings: SCORING, league: customFlexLeague, rosters: ROSTERS_12,
    });

    // Adding a custom QB/TE flex slot deepens QB starter demand and raises QB1 value.
    assert.ok(
      customValues.get('QB-1') > baseValues.get('QB-1'),
      `Custom QB/TE flex should raise QB-1 (${customValues.get('QB-1')}) above 1QB (${baseValues.get('QB-1')})`,
    );
  });

  it('re-anchors KTC within each position onto league-scored ceilings without custom scoring rules', () => {
    const ktcPlayers = [
      { playerName: 'WR1', position: 'WR', oneQBValues: { value: 9500 } },
      { playerName: 'WR2', position: 'WR', oneQBValues: { value: 7500 } },
      { playerName: 'TE1', position: 'TE', oneQBValues: { value: 6000 } },
      { playerName: 'TE2', position: 'TE', oneQBValues: { value: 5100 } },
      { playerName: 'QB1', position: 'QB', oneQBValues: { value: 5500 } },
      { playerName: 'QB2', position: 'QB', oneQBValues: { value: 4200 } },
    ];

    // Standard PPR league where local TE ceiling is 70 and QB ceiling is 62
    const standardMarket = normalizeKtcMarketValues(ktcPlayers, '1qb', {
      positionCeilings: { WR: 100, TE: 70, QB: 62 },
    });
    // 2.0 TE-Premium + 16-team league where local TE ceiling is 96 and QB ceiling is 84
    const tep16Market = normalizeKtcMarketValues(ktcPlayers, '1qb', {
      positionCeilings: { WR: 100, TE: 96, QB: 84 },
    });

    // Top TE and top QB inherit the league's actual positional ceilings automatically.
    assert.equal(standardMarket.get(ktcPlayers[2]), 70);
    assert.equal(tep16Market.get(ktcPlayers[2]), 96);
    assert.equal(standardMarket.get(ktcPlayers[4]), 62);
    assert.equal(tep16Market.get(ktcPlayers[4]), 84);
    // Within-position ranking is strictly preserved (WR1 > WR2, TE1 > TE2, QB1 > QB2).
    assert.ok(tep16Market.get(ktcPlayers[0]) > tep16Market.get(ktcPlayers[1]));
    assert.ok(tep16Market.get(ktcPlayers[2]) > tep16Market.get(ktcPlayers[3]));
    assert.ok(tep16Market.get(ktcPlayers[4]) > tep16Market.get(ktcPlayers[5]));

    // computePositionLocalCeilings derives ceilings directly from league utility map.
    const ceilings = computePositionLocalCeilings(
      new Map([['p-wr1', 98], ['p-wr2', 74], ['p-te1', 95], ['p-qb1', 82]]),
      { 'p-wr1': { position: 'WR' }, 'p-wr2': { position: 'WR' }, 'p-te1': { position: 'TE' }, 'p-qb1': { position: 'QB' } },
    );
    assert.equal(ceilings.get('WR'), 98);
    assert.equal(ceilings.get('TE'), 95);
    assert.equal(ceilings.get('QB'), 82);
  });

  it('supports dedicated keeper league format (detection, 65/35 blend, 50/50 KTC blend, 0.75x injury factor)', () => {
    assert.equal(detectLeagueFormat({ settings: { type: 0 } }), 'redraft');
    assert.equal(detectLeagueFormat({ settings: { type: 1 } }), 'keeper');
    assert.equal(detectLeagueFormat({ settings: { type: 2 } }), 'dynasty');
    assert.equal(detectLeagueFormat({ format: 'keeper' }), 'keeper');

    // Combine weights: 75/25 redraft, 65/35 keeper, 50/50 dynasty
    assert.equal(combineTradeValueSignals(80, 40, { format: 'redraft' }), 70);
    assert.equal(combineTradeValueSignals(80, 40, { format: 'keeper' }), 66);
    assert.equal(combineTradeValueSignals(80, 40, { format: 'dynasty' }), 60);

    // Injury discount for IR (0.70 in redraft -> 0.775 in keeper -> 0.85 in dynasty)
    const irPlayer = { injury_status: 'IR' };
    assert.equal(getTradeAvailabilityFactor(irPlayer, null, 'redraft'), 0.7);
    assert.ok(Math.abs(getTradeAvailabilityFactor(irPlayer, null, 'keeper') - 0.775) < 1e-9);
    assert.equal(getTradeAvailabilityFactor(irPlayer, null, 'dynasty'), 0.85);

    // Keeper blends redraft KTC and dynasty KTC 50/50 before combining 65/35 with local utility.
    const players = { p1: { full_name: 'Young Star', position: 'WR' } };
    const redraftKtc = [
      { playerName: 'Top WR', position: 'WR', oneQBValues: { value: 9000 } },
      { playerName: 'Young Star', position: 'WR', oneQBValues: { value: 5400 } },
    ];
    const dynastyKtc = [
      { playerName: 'Top WR', position: 'WR', oneQBValues: { value: 9000 } },
      { playerName: 'Young Star', position: 'WR', oneQBValues: { value: 8100 } },
    ];
    const redraftMarket = normalizeKtcMarketValues(redraftKtc, '1qb', { positionCeilings: { WR: 100 } });
    const dynastyMarket = normalizeKtcMarketValues(dynastyKtc, '1qb', { positionCeilings: { WR: 100 } });
    const expectedKeeperMarket = Math.round((redraftMarket.get(redraftKtc[1]) + dynastyMarket.get(dynastyKtc[1])) / 2);

    const detail = computeTradePlayerValueDetail({
      id: 'p1',
      players,
      adjustedKtcPlayers: redraftKtc,
      adjustedDynastyKtcPlayers: dynastyKtc,
      leagueType: '1qb',
      format: 'keeper',
      seasonStats: { p1: { gp: 8, rec: 40, rec_yd: 600, rec_td: 4 } },
      priorSeasonStats: { p1: { gp: 16, rec: 90, rec_yd: 1200, rec_td: 8 } },
      scoringSettings: SCORING,
      leagueUtilityValueMap: new Map([['p1', 70]]),
      ktcMarketValueMap: redraftMarket,
      dynastyMarketValueMap: dynastyMarket,
    });

    assert.equal(detail.marketScore, expectedKeeperMarket);
    assert.equal(detail.value, Math.round(70 * 0.65 + expectedKeeperMarket * 0.35));
    assert.equal(detail.gp, 8);
    assert.ok(detail.pts > 0);
    assert.ok(detail.priorAvgPPG > 0);
  });

  it('uses prior season as an early-season anchor (<=4 games) and fades it out by 6+ games in redraft and keeper', () => {
    const pool = buildRealisticLeaguePool();
    // Create a low prior-season stat line for RB-3 (8 PPG last year vs 18 PPG this year).
    const lowPriorSeasonStats = {
      'RB-3': { gp: 16, rush_yd: 8 * 16 * 10, off_snp: 16 * 40, tm_off_snp: 16 * 65 },
    };

    // At 12 games played (mid/late season), low prior season should NOT drag RB-3 down in keeper/redraft.
    const lateNoPrior = computeFantasyViabilityTradeValues({
      ...pool, scoringSettings: SCORING, league: LEAGUE_1QB, rosters: ROSTERS_12, format: 'keeper',
    });
    const lateWithLowPrior = computeFantasyViabilityTradeValues({
      ...pool, priorSeasonStats: lowPriorSeasonStats, scoringSettings: SCORING, league: LEAGUE_1QB, rosters: ROSTERS_12, format: 'keeper',
    });
    assert.equal(
      lateWithLowPrior.get('RB-3'),
      lateNoPrior.get('RB-3'),
      `At 12 games played, last year should not drag RB-3 down (${lateWithLowPrior.get('RB-3')} vs ${lateNoPrior.get('RB-3')})`,
    );

    // At 2 games played (early season), low prior season SHOULD temper RB-3's early spike.
    const earlyStats = { ...pool.seasonStats, 'RB-3': { gp: 2, rush_yd: 18 * 2 * 10, off_snp: 2 * 60, tm_off_snp: 2 * 65 } };
    const earlyNoPrior = computeFantasyViabilityTradeValues({
      ...pool, seasonStats: earlyStats, scoringSettings: SCORING, league: LEAGUE_1QB, rosters: ROSTERS_12, format: 'keeper',
    });
    const earlyWithLowPrior = computeFantasyViabilityTradeValues({
      ...pool, seasonStats: earlyStats, priorSeasonStats: lowPriorSeasonStats, scoringSettings: SCORING, league: LEAGUE_1QB, rosters: ROSTERS_12, format: 'keeper',
    });
    assert.ok(
      earlyWithLowPrior.get('RB-3') < earlyNoPrior.get('RB-3'),
      `At 2 games played, low prior season should temper RB-3 (${earlyWithLowPrior.get('RB-3')} < ${earlyNoPrior.get('RB-3')})`,
    );
  });

  it('applies position-specific IDP age curves in keeper and dynasty with zero penalty for a 28yo DL', () => {
    assert.equal(getPositionAgeWindow('DL').primeEnd, 31);
    assert.equal(getPositionAgeWindow('DE').primeEnd, 31);
    assert.equal(getPositionAgeWindow('LB').primeEnd, 29);
    assert.equal(getPositionAgeWindow('DB').primeEnd, 29);
    assert.equal(getPositionAgeWindow('RB').primeEnd, 26);

    // Redraft is always 100% age-neutral.
    assert.equal(getIdpAgeFactor('DL', 22, 'redraft'), 1);
    assert.equal(getIdpAgeFactor('DL', 28, 'redraft'), 1);
    assert.equal(getIdpAgeFactor('DL', 34, 'redraft'), 1);

    // A 28-year-old DL is squarely in prime (24-31): zero penalty in keeper & dynasty.
    assert.equal(getIdpAgeFactor('DL', 28, 'keeper'), 1);
    assert.equal(getIdpAgeFactor('DL', 28, 'dynasty'), 1);

    // A 30-year-old DL is still in prime (1.0), whereas a 30-year-old LB/DB has just begun gradual decline.
    assert.equal(getIdpAgeFactor('DL', 30, 'dynasty'), 1);
    assert.ok(getIdpAgeFactor('LB', 30, 'dynasty') < 1);
    assert.ok(getIdpAgeFactor('DB', 30, 'dynasty') < 1);

    // Young emerging DL gets a mild lift; post-prime 33yo DL gets a gentle discount (stronger in dynasty than keeper).
    assert.ok(getIdpAgeFactor('DL', 22, 'keeper') > 1);
    assert.ok(getIdpAgeFactor('DL', 22, 'dynasty') > getIdpAgeFactor('DL', 22, 'keeper'));
    assert.ok(getIdpAgeFactor('DL', 33, 'keeper') < 1);
    assert.ok(getIdpAgeFactor('DL', 33, 'dynasty') < getIdpAgeFactor('DL', 33, 'keeper'));

    // Offensive positions stay 1.0 here (KTC handles offensive age pricing).
    assert.equal(getIdpAgeFactor('RB', 28, 'dynasty'), 1);
  });

  it('computes league-relative Open Roster Spot values (shallow > standard > deep) and applies them on uneven trades', () => {
    const shallow10 = computeLeagueRosterSpotValue({ league: { total_rosters: 10 } });
    const standard12 = computeLeagueRosterSpotValue({ league: { total_rosters: 12 } });
    const deep16 = computeLeagueRosterSpotValue({ league: { total_rosters: 16 } });
    assert.ok(shallow10 > standard12, `10-team spot (${shallow10}) should exceed 12-team (${standard12})`);
    assert.ok(standard12 > deep16, `12-team spot (${standard12}) should exceed 16-team (${deep16})`);

    // Observed free agents on waivers move the spot value dynamically.
    const richWaivers = computeLeagueRosterSpotValue({
      leagueUtilityValueMap: new Map([['r1', 90], ['fa1', 20], ['fa2', 19], ['fa3', 18], ['fa4', 17]]),
      rosters: [{ roster_id: 1, players: ['r1'] }, { roster_id: 2, players: [] }, { roster_id: 3, players: [] }, { roster_id: 4, players: [] }, { roster_id: 5, players: [] }, { roster_id: 6, players: [] }, { roster_id: 7, players: [] }, { roster_id: 8, players: [] }, { roster_id: 9, players: [] }, { roster_id: 10, players: [] }],
    });
    const thinWaivers = computeLeagueRosterSpotValue({
      leagueUtilityValueMap: new Map([['r1', 90], ['fa1', 9], ['fa2', 8], ['fa3', 7], ['fa4', 6]]),
      rosters: Array.from({ length: 16 }, (_, idx) => ({ roster_id: idx + 1, players: idx === 0 ? ['r1'] : [] })),
    });
    assert.ok(richWaivers > thinWaivers, `Rich waivers (${richWaivers}) should exceed thin waivers (${thinWaivers})`);

    // 2-for-1 awards 1 open roster spot to the 1-player side; equal counts or 0-player sides award 0.
    assert.deepEqual(computeRosterSpotAdjustment(1, 2, 10), {
      yourBonus: 10, theirBonus: 0, yourExtraSpots: 1, theirExtraSpots: 0, spotValue: 10,
    });
    assert.deepEqual(computeRosterSpotAdjustment(3, 1, 10), {
      yourBonus: 0, theirBonus: 20, yourExtraSpots: 0, theirExtraSpots: 2, spotValue: 10,
    });
    assert.deepEqual(computeRosterSpotAdjustment(2, 2, 10), {
      yourBonus: 0, theirBonus: 0, yourExtraSpots: 0, theirExtraSpots: 0, spotValue: 10,
    });
    assert.deepEqual(computeRosterSpotAdjustment(0, 2, 10), {
      yourBonus: 0, theirBonus: 0, yourExtraSpots: 0, theirExtraSpots: 0, spotValue: 10,
    });
  });
});
