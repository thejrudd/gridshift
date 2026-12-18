import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

import { DEFAULT_SCORING } from '../../src/utils/scoringEngine.js';
import {
  TEST_SEASON,
  drafts,
  ktcPlayers,
  league,
  players,
  rosters,
  tradedPicks,
  weeklyStatsForWeek,
} from '../fixtures/tradeFixtures.js';

let server;
let modules;
let inputs;

before(async () => {
  server = await createServer({ logLevel: 'error', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true } });
  const [
    tradeValue,
    tradeEngine,
    tradeAnalytics,
    sleeperApi,
    projectionEngine,
    ktcApi,
    idpEngine,
    draftPickDisplay,
  ] = await Promise.all([
    server.ssrLoadModule('/src/utils/tradeValue.js'),
    server.ssrLoadModule('/src/utils/tradeEngine.js'),
    server.ssrLoadModule('/src/utils/tradeAnalytics.js'),
    server.ssrLoadModule('/src/api/sleeperApi.js'),
    server.ssrLoadModule('/src/utils/projectionEngine.js'),
    server.ssrLoadModule('/src/utils/ktcApi.js'),
    server.ssrLoadModule('/src/utils/idpEngine.js'),
    server.ssrLoadModule('/src/utils/draftPickDisplay.js'),
  ]);

  modules = { tradeValue, tradeEngine, tradeAnalytics, sleeperApi, projectionEngine, ktcApi, idpEngine, draftPickDisplay };
  const weeklyStats = Object.fromEntries(
    Object.keys(players).map((id) => [id, Array.from({ length: 6 }, (_, index) => weeklyStatsForWeek(index + 1)[id])]),
  );
  const seasonStats = sleeperApi.aggregateSeasonStats(weeklyStats);
  const scoringSettings = { ...DEFAULT_SCORING, ...league.scoring_settings };
  const rankMap = projectionEngine.computePositionalRanks(seasonStats, players, scoringSettings);
  const positionalAvgPPG = projectionEngine.computePositionalAvgPPG(rosters, seasonStats, players, scoringSettings);
  const positionalValuePerPPG = projectionEngine.computePositionalValuePerPPG(
    rosters,
    players,
    ktcPlayers,
    '1qb',
    seasonStats,
    scoringSettings,
    ktcApi.findKtcPlayerFromSleeper,
    ktcApi.getKtcValue,
    ktcApi.productionAdjustedValue,
  );
  inputs = { seasonStats, scoringSettings, rankMap, positionalAvgPPG, positionalValuePerPPG };
});

after(async () => {
  await server?.close();
});

describe('canonical trade values', () => {
  it('keeps individual assets on 0–100 while allowing trade-side totals to exceed 100', () => {
    assert.equal(modules.tradeValue.sumTradeValues([100, 85]), 185);
    assert.equal(modules.tradeValue.sumTradeValues([100, null]), null);
  });

  it('summarizes a side with unvalued assets without ever reading it as complete', () => {
    const partial = modules.tradeValue.summarizeTradeValues([60, null, 25]);
    assert.equal(partial.total, null);
    assert.equal(partial.partialTotal, 85);
    assert.equal(partial.valuedCount, 2);
    assert.equal(partial.unvaluedCount, 1);
    const complete = modules.tradeValue.summarizeTradeValues([60, 25]);
    assert.equal(complete.total, 85);
    assert.equal(complete.unvaluedCount, 0);
    assert.equal(modules.tradeValue.summarizeTradeValues([]).total, 0);
  });

  it('withholds the verdict when a pick has no value, even if the valued part looks even', () => {
    const side = modules.tradeEngine.valueSide([], [{ key: '2099-1-1', year: 2099, round: 1, fromRosterId: 1 }], players, [], '1qb', rosters, null, TEST_SEASON, null, null, null, league, drafts);
    assert.equal(side.total, null);
    assert.equal(side.unvaluedCount, 1);
    assert.equal(side.partialTotal, 0);
    assert.equal(modules.tradeEngine.evaluateTrade(100, side.total).verdict, 'unavailable');
    assert.equal(modules.tradeEngine.evaluateTrade(side.partialTotal, 0).verdict, 'fair');
  });

  it('keeps packages with an unvalued asset out of Intelligence and Upgrades instead of pricing them at 0', async () => {
    const shared = await server.ssrLoadModule('/src/utils/opportunity/opportunityShared.js');
    assert.equal(shared.hasUnvaluedAsset({ outgoingAssets: [{ value: 40 }], incomingAssets: [{ value: null }] }), true);
    assert.equal(shared.hasUnvaluedAsset({ outgoingAssets: [{ value: 0 }], incomingAssets: [{ value: 55 }] }), false);
    const picks = shared.getRosterPickAssets(1, { 1: { '2099-1': { ownStatus: 'own', acquired: [] } } }, [{ key: '2099-1', year: 2099, round: 1 }], rosters, null, TEST_SEASON, league, drafts, [], '1qb');
    assert.deepEqual(picks, []);
    const valued = shared.getRosterPickAssets(1, { 1: { '2099-1': { ownStatus: 'own', acquired: [] } } }, [{ key: '2099-1', year: 2099, round: 1 }], rosters, { 1: 50 }, TEST_SEASON, league, drafts, [], '1qb');
    assert.equal(valued.length, 1);
  });

  it('prices dynasty picks from the rookie class when KTC has no pick values, and says they are estimates', () => {
    const rookieValues = [80, 70, 60, 50, 40, 30, null, 20, 10, 5, 5, 5];
    const map = modules.tradeEngine.computeDynastyPickFallbackValues(rookieValues, 4);
    assert.ok(map[1].estimated && map[2].estimated);
    assert.ok(map[1].value > map[2].value, 'earlier rounds are worth more');
    const pick = { key: '2027-1', year: 2027, round: 1, fromRosterId: 1 };
    const valued = modules.tradeEngine.valueDraftPick(pick, { pickValueMap: map, currentSeason: TEST_SEASON, ktcPlayers: [] });
    assert.ok(Number.isFinite(valued.val) && valued.estimated === true);
    const side = modules.tradeEngine.valueSide([], [pick], players, [], '1qb', rosters, map, TEST_SEASON, null, null, null, league, drafts);
    assert.equal(side.unvaluedCount, 0);
    assert.equal(side.items[0].estimated, true);
    assert.deepEqual(modules.tradeEngine.computeDynastyPickFallbackValues([], 4), {});
    assert.deepEqual(modules.tradeEngine.computeDynastyPickFallbackValues([null, null], 4), {});
    const plain = modules.tradeEngine.valueDraftPick(pick, { pickValueMap: { 1: 50 }, currentSeason: TEST_SEASON, ktcPlayers: [] });
    assert.equal(plain.estimated, false);
  });

  it('uses computeTradePlayerValueDetail for Trade Agent valueSide output', () => {
    const detail = modules.tradeValue.computeTradePlayerValueDetail({
      id: '102',
      players,
      adjustedKtcPlayers: ktcPlayers,
      adjustedDynastyKtcPlayers: ktcPlayers,
      leagueType: '1qb',
      seasonStats: inputs.seasonStats,
      scoringSettings: inputs.scoringSettings,
      positionalAvgPPG: inputs.positionalAvgPPG,
      positionalValuePerPPG: inputs.positionalValuePerPPG,
      rankMap: inputs.rankMap,
      mergedIDPMap: null,
    });
    const detailMap = new Map([['102', detail]]);
    const side = modules.tradeEngine.valueSide(['102'], [], players, ktcPlayers, '1qb', rosters, null, TEST_SEASON, ktcPlayers, null, detailMap, league, drafts);

    assert.equal(side.items[0].val, detail.value);
    assert.equal(side.total, detail.value);
  });

  it('treats a zero KTC placeholder as unavailable and can use the dynasty fallback', () => {
    const redraftKtc = [
      { mflid: '1002', playerName: 'Volume Runner', position: 'RB', oneQBValues: { value: 0 }, superflexValues: { value: 0 } },
      { mflid: 'other', playerName: 'Other Runner', position: 'RB', oneQBValues: { value: 100 }, superflexValues: { value: 100 } },
    ];
    const dynastyKtc = [
      { mflid: '1002', playerName: 'Volume Runner', position: 'RB', oneQBValues: { value: 1000 }, superflexValues: { value: 1000 } },
      { mflid: 'other', playerName: 'Other Runner', position: 'RB', oneQBValues: { value: 2000 }, superflexValues: { value: 2000 } },
    ];
    const detail = modules.tradeValue.computeTradePlayerValueDetail({
      id: '102',
      players,
      adjustedKtcPlayers: redraftKtc,
      adjustedDynastyKtcPlayers: dynastyKtc,
      leagueType: '1qb',
      seasonStats: {},
      scoringSettings: inputs.scoringSettings,
      rankMap: {},
    });

    assert.equal(detail.dynastyFallback, true);
    assert.equal(detail.valueSource, 'market-estimate');
    assert.ok(detail.value > 0);

    const unavailable = modules.tradeValue.computeTradePlayerValueDetail({
      id: '102',
      players,
      adjustedKtcPlayers: redraftKtc,
      adjustedDynastyKtcPlayers: [],
      leagueType: '1qb',
      seasonStats: {},
      scoringSettings: inputs.scoringSettings,
      rankMap: {},
    });
    assert.equal(unavailable, null);
  });

  it('uses the same player values in candidate pools', () => {
    const detail = modules.tradeValue.computeTradePlayerValueDetail({
      id: '102',
      players,
      adjustedKtcPlayers: ktcPlayers,
      adjustedDynastyKtcPlayers: ktcPlayers,
      leagueType: '1qb',
      seasonStats: inputs.seasonStats,
      scoringSettings: inputs.scoringSettings,
      positionalAvgPPG: inputs.positionalAvgPPG,
      positionalValuePerPPG: inputs.positionalValuePerPPG,
      rankMap: inputs.rankMap,
      mergedIDPMap: null,
    });
    const { slots, rosterPicks } = modules.tradeEngine.buildRosterPicks(tradedPicks, rosters, league, TEST_SEASON, 3);
    const pool = modules.tradeEngine.buildCandidatePool(
      1,
      rosters,
      [],
      [],
      players,
      ktcPlayers,
      '1qb',
      rosterPicks,
      slots,
      null,
      TEST_SEASON,
      {
        dynastyKtcPlayers: ktcPlayers,
        seasonStats: inputs.seasonStats,
        scoringSettings: inputs.scoringSettings,
        positionalValuePerPPG: inputs.positionalValuePerPPG,
        positionalAvgPPG: inputs.positionalAvgPPG,
        rankMap: inputs.rankMap,
        idpValueMap: null,
        playerTradeValueDetailsMap: new Map([['102', detail]]),
        league,
        drafts,
      },
    );

    assert.equal(pool.find((item) => item.id === '102').val, detail.value);
  });

  it('drops current-season picks once that draft is complete', () => {
    const season = Number(TEST_SEASON);
    const picks = [
      { season: String(season - 1), round: 1, roster_id: 1, owner_id: 2 },
      { season: String(season), round: 1, roster_id: 1, owner_id: 2 },
    ];
    const before = modules.tradeEngine.buildRosterPicks(picks, rosters, league, TEST_SEASON, 3);
    assert.ok(before.years.includes(String(season)));
    assert.ok(!before.years.includes(String(season - 1)));

    const after = modules.tradeEngine.buildRosterPicks(picks, rosters, league, TEST_SEASON, 3, { currentSeasonDrafted: true });
    assert.deepEqual(after.years, [season + 1, season + 2, season + 3].map(String));

    assert.equal(modules.tradeEngine.isSeasonDraftComplete({}, [{ season: TEST_SEASON, status: 'complete' }], TEST_SEASON), true);
    assert.equal(modules.tradeEngine.isSeasonDraftComplete({ season: TEST_SEASON, status: 'pre_draft' }, [], TEST_SEASON), false);
    assert.equal(modules.tradeEngine.isSeasonDraftComplete({ season: TEST_SEASON, status: 'in_season' }, [], TEST_SEASON), true);
  });

  it('uses valueDraftPick for owned pick values', () => {
    const { rosterPicks } = modules.tradeEngine.buildRosterPicks(tradedPicks, rosters, league, TEST_SEASON, 3);
    const pick = rosterPicks[1]['2027|1'].ownStatus === 'own'
      ? { year: '2027', round: 1, fromRosterId: 1, isOwn: true, key: '2027|1' }
      : null;

    const valued = modules.tradeEngine.valueDraftPick(pick, {
      rosters,
      ktcPlayers,
      leagueType: '1qb',
      pickValueMap: null,
      currentSeason: TEST_SEASON,
      league,
      drafts,
    });

    assert.equal(typeof valued.value, 'number');
    assert.equal(valued.val, valued.value);
    assert.ok(valued.displayInfo.label.includes('2027'));
  });

  it('uses only year and round for tradable pick labels', () => {
    const displayInfo = modules.draftPickDisplay.getDraftPickDisplayInfo({
      year: '2027',
      round: 1,
      fromRosterId: 2,
    });

    assert.deepEqual(displayInfo, {
      displayMode: 'round',
      label: '2027 1st',
      roundOrdinal: '1st',
    });
  });

  it('uses one flat redraft value for every pick in a year and round', () => {
    const firstPick = modules.tradeEngine.valueDraftPick({ year: TEST_SEASON, round: 1, fromRosterId: 1 }, {
      pickValueMap: { 1: 5000 },
      currentSeason: TEST_SEASON,
    });
    const secondPick = modules.tradeEngine.valueDraftPick({ year: TEST_SEASON, round: 1, fromRosterId: 2 }, {
      pickValueMap: { 1: 5000 },
      currentSeason: TEST_SEASON,
    });

    assert.equal(firstPick.value, 5000);
    assert.equal(firstPick.value, secondPick.value);
  });

  it('uses prior completed-season production for preseason IDP estimates', () => {
    const idpPlayerId = 'idp-101';
    const replacementId = 'idp-102';
    const idpPlayers = {
      ...players,
      [idpPlayerId]: {
        player_id: idpPlayerId,
        full_name: 'Production Linebacker',
        position: 'LB',
        team: 'BUF',
      },
      [replacementId]: {
        player_id: replacementId,
        full_name: 'Replacement Linebacker',
        position: 'LB',
        team: 'NYJ',
      },
    };
    const idpRosters = [{ roster_id: 1, players: [idpPlayerId, replacementId] }];
    const priorSeasonStats = {
      ...inputs.seasonStats,
      [idpPlayerId]: { gp: 17, idp_tkl: 112, idp_sack: 4 },
      [replacementId]: { gp: 17, idp_tkl: 20, idp_sack: 0 },
    };
    const idpLeague = {
      ...league,
      roster_positions: [...league.roster_positions, 'LB'],
    };
    const idpScoring = {
      ...inputs.scoringSettings,
      idp_tkl: 1.5,
      idp_sack: 4,
    };

    const snapshot = modules.tradeAnalytics.buildTradeAnalyticsSnapshot({
      league: idpLeague,
      rosters: idpRosters,
      players: idpPlayers,
      seasonStats: null,
      priorSeasonStats,
      format: 'dynasty',
      scoringSettings: idpScoring,
      adjustedKtcPlayers: ktcPlayers,
      adjustedDynastyKtcPlayers: ktcPlayers,
      leagueType: '1qb',
      includePlayerTradeValues: true,
    });

    const detail = snapshot.playerTradeValueDetailsMap.get(idpPlayerId);
    assert.equal(detail.isEstimated, true);
    assert.ok(detail.value > 0);
    assert.equal(detail.rawVal, snapshot.mergedIDPMap.get(idpPlayerId));
  });

  it('computes every IDP group for an IDP-flex-only league', () => {
    const flexPlayers = {
      dl: { player_id: 'dl', full_name: 'Flex Edge', position: 'DL', team: 'BUF' },
      lb: { player_id: 'lb', full_name: 'Flex Linebacker', position: 'LB', team: 'BUF' },
      db: { player_id: 'db', full_name: 'Flex Defensive Back', position: 'DB', team: 'BUF' },
    };
    const flexStats = {
      dl: { gp: 3, idp_tkl: 30 },
      lb: { gp: 3, idp_tkl: 30 },
      db: { gp: 3, idp_tkl: 30 },
    };
    const flexScoring = { ...DEFAULT_SCORING, idp_tkl: 1 };
    const values = modules.idpEngine.computeIDPValues(
      flexPlayers,
      flexStats,
      flexScoring,
      ['IDP_FLEX'],
    );

    assert.deepEqual([...values.keys()].sort(), ['db', 'dl', 'lb']);
    assert.ok([...values.values()].every((value) => value > 0));
  });

  it('does not present an unsupported IDP player as a zero-value KTC fallback', () => {
    const detail = modules.tradeValue.computeTradePlayerValueDetail({
      id: 'idp-rookie',
      players: {
        'idp-rookie': {
          player_id: 'idp-rookie',
          full_name: 'Rookie Linebacker',
          position: 'LB',
          team: 'BUF',
        },
      },
      adjustedKtcPlayers: ktcPlayers,
      adjustedDynastyKtcPlayers: [],
      leagueType: '1qb',
      seasonStats: null,
      scoringSettings: inputs.scoringSettings,
      positionalAvgPPG: null,
      positionalValuePerPPG: null,
      rankMap: null,
      mergedIDPMap: new Map(),
    });

    assert.equal(detail, null);
  });

  it('keeps KTC market-only fallback scores within the shared player scale', () => {
    const scoringPlayers = {
      wr: {
        player_id: 'wr',
        full_name: 'Reception Specialist',
        position: 'WR',
        team: 'BUF',
        mflid: 'wr-1',
      },
      lb: {
        player_id: 'lb',
        full_name: 'Tackle Specialist',
        position: 'LB',
        team: 'BUF',
      },
    };
    const scoringKtc = [{
      mflid: 'wr-1',
      playerName: 'Reception Specialist',
      position: 'WR',
      oneQBValues: { value: 5000 },
      superflexValues: { value: 5000 },
    }, {
      mflid: 'wr-2',
      playerName: 'Reception Peer',
      position: 'WR',
      oneQBValues: { value: 2500 },
      superflexValues: { value: 2500 },
    }];
    const stats = {
      wr: { gp: 10, rec: 100, rec_yd: 1000 },
      lb: { gp: 10, idp_tkl: 100 },
    };
    const lowScoring = { ...DEFAULT_SCORING, rec: 0, idp_tkl: 0.25 };
    const highScoring = { ...DEFAULT_SCORING, rec: 2, idp_tkl: 2 };

    const lowOffense = modules.tradeValue.computeTradePlayerValueDetail({
      id: 'wr',
      players: scoringPlayers,
      adjustedKtcPlayers: scoringKtc,
      adjustedDynastyKtcPlayers: [],
      leagueType: '1qb',
      seasonStats: stats,
      scoringSettings: lowScoring,
      positionalAvgPPG: { WR: 20 },
      positionalValuePerPPG: null,
      rankMap: null,
      mergedIDPMap: null,
    });
    const highOffense = modules.tradeValue.computeTradePlayerValueDetail({
      id: 'wr',
      players: scoringPlayers,
      adjustedKtcPlayers: scoringKtc,
      adjustedDynastyKtcPlayers: [],
      leagueType: '1qb',
      seasonStats: stats,
      scoringSettings: highScoring,
      positionalAvgPPG: { WR: 20 },
      positionalValuePerPPG: null,
      rankMap: null,
      mergedIDPMap: null,
    });
    const lowIDP = modules.idpEngine.computeIDPValues(scoringPlayers, stats, lowScoring, ['LB']);
    const highIDP = modules.idpEngine.computeIDPValues(scoringPlayers, stats, highScoring, ['LB']);

    assert.ok(lowOffense.value >= 0 && lowOffense.value <= 100);
    assert.ok(highOffense.value >= 0 && highOffense.value <= 100);
    assert.equal(lowOffense.valueSource, 'market-estimate');
    assert.equal(lowOffense.isEstimated, true);
    assert.ok(highIDP.get('lb') > lowIDP.get('lb'));
  });

  it('normalizes and discounts dynasty-market fallback without changing its captured source', () => {
    const playerId = '102';
    const dynastyEntry = ktcPlayers.find((entry) => entry.mflid === players[playerId].mflid);
    const detail = modules.tradeValue.computeTradePlayerValueDetail({
      id: playerId,
      players,
      adjustedKtcPlayers: [],
      adjustedDynastyKtcPlayers: ktcPlayers,
      leagueType: '1qb',
      seasonStats: null,
      scoringSettings: inputs.scoringSettings,
    });
    assert.equal(detail.dynastyFallback, true);
    assert.ok(detail.marketScore >= 0 && detail.marketScore <= 60);
    assert.equal(detail.value, detail.marketScore);
  });

  it('calibrates one flat redraft pick value per round from canonical player values', () => {
    const calibrationPool = [
      { rank: 1, value: 70 },
      { rank: 2, value: 60 },
      { rank: 3, value: 50 },
    ];
    const calibrated = modules.tradeEngine.computeRedraftPickValues(ktcPlayers, 3, '1qb', {
      calibrationPool,
    });

    assert.equal(calibrated[1], 56);
  });

  it('keeps early picks close to their expected player range while discounting later rounds more', () => {
    const calibrationPool = Array.from({ length: 32 }, (_, index) => ({
      rank: index + 1,
      value: 95 - index * 2,
    }));
    const values = modules.tradeEngine.computeRedraftPickValues(ktcPlayers, 16, '1qb', {
      calibrationPool,
    });

    // Every pick in a round uses the full round's median, then receives the
    // round's selection-risk discount.
    assert.equal(values[2], Math.round(49 * 0.87));
    assert.equal(values[1], Math.round(81 * 0.93));
  });

  it('falls back to adjusted KTC round values when the calibration round is too sparse', () => {
    const fallback = modules.tradeEngine.computeRedraftPickValues(ktcPlayers, 3, '1qb', {
    });
    const sparse = modules.tradeEngine.computeRedraftPickValues(ktcPlayers, 3, '1qb', {
      calibrationPool: [{ rank: 1, value: null }],
    });

    assert.equal(sparse[1], fallback[1]);
  });

  it('uses the same dynasty pick value regardless of original roster', () => {
    const firstPick = modules.tradeEngine.valueDraftPick({ year: '2027', round: 1, fromRosterId: 1 }, {
      rosters,
      ktcPlayers,
      leagueType: '1qb',
      currentSeason: TEST_SEASON,
      league,
      drafts,
    });
    const secondPick = modules.tradeEngine.valueDraftPick({ year: '2027', round: 1, fromRosterId: 2 }, {
      rosters,
      ktcPlayers,
      leagueType: '1qb',
      currentSeason: TEST_SEASON,
      league,
      drafts,
    });

    assert.equal(firstPick.value, secondPick.value);
    // The fixture's median first-round pick is 4,300. The top player is
    // 5,600. Apply the market curve before the one-year discount.
    assert.equal(firstPick.ktcEntry.oneQBValues.value, 4300);
    const normalized = Math.round(100 * (4300 / 5600) ** 1.1);
    assert.equal(firstPick.value, Math.round(normalized * 0.9));
  });
});
