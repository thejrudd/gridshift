import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildHeatmapMatchupRatings,
  buildFilteredHeatmapMatchupTables,
  getCachedOffenseAllowedTable,
  getHeatmapCompletedGameCount,
  getHeatmapPastByeWeeks,
  isHeatmapInactiveWeek,
  sortHeatmapRowsByMatchupRank,
} from '../../src/utils/fantasyHeatmapData.js';

describe('Fantasy Heatmap game averages', () => {
  it('counts finalized games only, including a finalized zero-stat game', () => {
    const scheduleMap = {
      1: { LV: { opp: 'MIA', completed: true } },
      2: { LV: { opp: 'LAC', completed: true } },
      3: { LV: { opp: 'BUF', completed: false } },
      4: { LV: { opp: 'DEN', status: 'scheduled' } },
    };

    assert.equal(getHeatmapCompletedGameCount(scheduleMap, 'LV', [1, 2, 3, 4]), 2);
  });

  it('respects the active location filter without treating future games as played', () => {
    const scheduleMap = {
      1: { LV: { opp: 'MIA', completed: true, home: true } },
      2: { LV: { opp: 'LAC', completed: true, home: false } },
      3: { LV: { opp: 'BUF', completed: false, home: true } },
    };

    assert.equal(
      getHeatmapCompletedGameCount(scheduleMap, 'LV', [1, 2, 3], (team, week) => (
        team === 'LV' && week !== 2
      )),
      1,
    );
  });
});

describe('Fantasy Heatmap filtered matchup inputs', () => {
  it('drops excluded players from scoring only and keeps them in allowed totals', () => {
    const players = { starter: { position: 'QB' }, injured: { position: 'QB' } };
    const weeklyStats = {
      starter: [{ team: 'A', week: 1, points: 10 }],
      injured: [{ team: 'A', week: 1, points: 25 }],
    };
    const scheduleMap = { 1: { A: { opp: 'B', completed: true }, B: { opp: 'A', completed: true } } };
    const { scoringTable, allowedTable } = buildFilteredHeatmapMatchupTables({
      weeklyStats, players, scheduleMap,
      getPosition: player => player.position,
      getValue: entry => entry.points,
      excludedPlayerIds: new Set(['injured']),
    });
    assert.equal(scoringTable.A.QB[1], 10);
    assert.equal(allowedTable.A.QB[1], 35);
  });

  it('caps positional player-game outliers and uses current roster status only for scoring', () => {
    const players = { peak: { position: 'WR' }, future: { position: 'WR' } };
    const weeklyStats = {
      peak: [{ team: 'A', week: 1, points: 100 }],
      future: [{ team: 'A', week: 2, points: 500 }],
    };
    for (let i = 0; i < 9; i++) {
      players[`zero${i}`] = { position: 'WR' };
      weeklyStats[`zero${i}`] = [{ team: 'B', week: 1, points: 0 }];
    }
    const scheduleMap = {
      1: { A: { opp: 'B', completed: true }, B: { opp: 'A', completed: true } },
      2: { A: { opp: 'B' }, B: { opp: 'A' } },
    };
    const { scoringTable, allowedTable } = buildFilteredHeatmapMatchupTables({
      weeklyStats, players, scheduleMap,
      getPosition: player => player.position,
      getValue: entry => entry.points,
      capOutliers: true,
      rosteredPlayerIds: new Set(['peak']),
    });
    assert.equal(allowedTable.A.WR[1], 70);
    assert.equal(scoringTable.A, undefined);
    assert.equal(allowedTable.A.WR[2], undefined);
    const ratings = buildHeatmapMatchupRatings({
      positionTable: scoringTable, allowedTable, scheduleMap,
      teams: ['A', 'B'], positions: ['WR'], weeks: [1, 2],
    });
    assert.equal(ratings[2].A.WR.offenseAverage, 0);
    assert.equal(ratings[2].A.WR.teamAverage, 70);
    assert.equal(ratings[2].A.WR.teamRank, 1);
    assert.equal(ratings[2].A.WR.opponentPointsAllowedAverage, 70);
  });

  it('keeps team scored PPG and NFL rank fixed to all players when Unrostered re-ranks future matchups', () => {
    const players = {
      lac_te: { position: 'TE' },
      kc_te: { position: 'TE' },
      sf_te: { position: 'TE' },
      tb_te: { position: 'TE' },
    };
    const weeklyStats = {
      lac_te: [{ team: 'LAC', week: 1, points: 11.3 }],
      kc_te: [{ team: 'KC', week: 1, points: 22.0 }],
      sf_te: [{ team: 'SF', week: 1, points: 18.0 }],
      tb_te: [{ team: 'TB', week: 1, points: 15.0 }],
    };
    const scheduleMap = {
      1: {
        LAC: { opp: 'KC', completed: true },
        KC: { opp: 'LAC', completed: true },
        SF: { opp: 'TB', completed: true },
        TB: { opp: 'SF', completed: true },
      },
      2: {
        LAC: { opp: 'TB' },
        TB: { opp: 'LAC' },
        KC: { opp: 'SF' },
        SF: { opp: 'KC' },
      },
    };
    const baseOptions = {
      weeklyStats,
      players,
      scheduleMap,
      getPosition: player => player.position,
      getValue: entry => entry.points,
    };
    const allTables = buildFilteredHeatmapMatchupTables(baseOptions);
    const unrosteredTables = buildFilteredHeatmapMatchupTables({
      ...baseOptions,
      rosteredPlayerIds: new Set(['kc_te', 'sf_te', 'tb_te']),
    });
    const allRatings = buildHeatmapMatchupRatings({
      positionTable: allTables.scoringTable,
      allowedTable: allTables.allowedTable,
      scheduleMap,
      teams: ['LAC', 'KC', 'SF', 'TB'],
      positions: ['TE'],
      weeks: [1, 2],
    });
    const unrosteredRatings = buildHeatmapMatchupRatings({
      positionTable: unrosteredTables.scoringTable,
      allowedTable: unrosteredTables.allowedTable,
      scheduleMap,
      teams: ['LAC', 'KC', 'SF', 'TB'],
      positions: ['TE'],
      weeks: [1, 2],
    });

    // Display stats (team scored + opponent allowed) stay fixed to all NFL players.
    assert.equal(allRatings[2].LAC.TE.teamAverage, 11.3);
    assert.equal(allRatings[2].LAC.TE.teamRank, 4);
    assert.equal(unrosteredRatings[2].LAC.TE.teamAverage, 11.3);
    assert.equal(unrosteredRatings[2].LAC.TE.teamRank, 4);
    assert.equal(unrosteredRatings[2].LAC.TE.rankedTeamCount, 4);
    assert.equal(unrosteredRatings[2].KC.TE.teamAverage, 22.0);
    assert.equal(unrosteredRatings[2].KC.TE.teamRank, 1);
    assert.equal(
      unrosteredRatings[2].LAC.TE.opponentPointsAllowedAverage,
      allRatings[2].LAC.TE.opponentPointsAllowedAverage,
    );
    assert.equal(
      unrosteredRatings[2].LAC.TE.opponentPointsAllowedRank,
      allRatings[2].LAC.TE.opponentPointsAllowedRank,
    );

    // Waiver matchup ranking still uses unrostered scoring so LAC jumps to #1.
    assert.equal(unrosteredRatings[2].LAC.TE.offenseRank, 1);
    assert.equal(unrosteredRatings[2].LAC.TE.rank, 1);
    assert.equal(unrosteredRatings[2].LAC.TE.scheduleRank, 1);
  });

  it('leaves values uncapped when disabled and applies cap independently per position', () => {
    const weeklyStats = { a: [{ team: 'A', week: 1, points: -2 }], b: [{ team: 'A', week: 1, points: 99 }] };
    const players = { a: { position: 'WR' }, b: { position: 'TE' } };
    const options = {
      weeklyStats, players, scheduleMap: { 1: { A: { completed: true } } },
      getPosition: player => player.position,
      getValue: entry => entry.points,
    };
    for (const capOutliers of [false, true]) {
      const { scoringTable } = buildFilteredHeatmapMatchupTables({ ...options, capOutliers });
      assert.equal(scoringTable.A.WR[1], -2);
      assert.equal(scoringTable.A.TE[1], 99);
    }
  });

  it('uses the caller team resolver for historical rows without an explicit team', () => {
    const players = { a: { position: 'LB', team: 'B' } };
    const weeklyStats = { a: [
      { week: 1, points: 5 },
      { week: 2, team: 'A', _teamSource: 'espn', points: 7 },
    ] };
    const scheduleMap = {
      1: { A: { completed: true }, B: { completed: true } },
      2: { A: { completed: true }, B: { completed: true } },
    };
    const { scoringTable, allowedTable } = buildFilteredHeatmapMatchupTables({
      weeklyStats, players, scheduleMap,
      getPosition: player => player.position,
      getValue: entry => entry.points,
      getTeam: (entry, player) => (entry.team || player.team)?.toUpperCase(),
      capOutliers: true,
    });
    assert.equal(scoringTable.B.LB[1], 5);
    assert.equal(allowedTable.B.LB[1], 5);
    assert.equal(scoringTable.A.LB[2], 7);
    assert.equal(scoringTable.A.LB[1], undefined);
  });
});

describe('Fantasy Heatmap completed and live values', () => {
  it('keeps completed negative values, hides completed zero values, and includes live zero or negative values', () => {
    const weeklyStats = {
      negative: [{ week: 7, team: 'LAR', rush_yd: -3 }],
      zero: [{ week: 7, team: 'ATL', rush_yd: 0 }],
      historicalNegative: [{ week: 6, team: 'LAR', rush_yd: -4 }],
    };
    const players = {
      negative: { position: 'QB', team: 'LAR' },
      zero: { position: 'QB', team: 'ATL' },
      historicalNegative: { position: 'QB', team: 'LAR' },
    };
    const scheduleMap = {
      6: { LAR: { opp: 'SF', completed: true } },
      7: { LAR: { opp: 'SF' }, ATL: { opp: 'TB' } },
    };
    const scoringSettings = {};

    const historicalTable = getCachedOffenseAllowedTable(
      weeklyStats, players, scheduleMap, scoringSettings, 'rush_yd',
    );
    const liveTable = getCachedOffenseAllowedTable(
      weeklyStats, players, scheduleMap, scoringSettings, 'rush_yd', 7,
    );

    assert.equal(historicalTable.LAR.QB[6], -4);
    assert.equal(historicalTable.LAR.QB[7], undefined);
    assert.equal(historicalTable.ATL, undefined);
    assert.equal(liveTable.LAR.QB[7], -3);
    assert.equal(liveTable.LAR.QB[6], -4);
    assert.equal(liveTable.ATL.QB[7], 0);
  });
});

describe('Fantasy Heatmap future matchup ratings', () => {
  const teams = ['A', 'B', 'C', 'D'];
  const positions = ['TE'];
  const scheduleMap = {
    1: {
      A: { opp: 'B', completed: true },
      B: { opp: 'A', completed: true },
      C: { opp: 'D', completed: true },
      D: { opp: 'C', completed: true },
    },
    2: {
      A: { opp: 'B', status: 'scheduled' },
      B: { opp: 'A', status: 'scheduled' },
      C: { opp: 'D', status: 'scheduled' },
      D: { opp: 'C', status: 'scheduled' },
    },
  };

  it('combines offensive production and opposing points allowed with equal weight', () => {
    const ratings = buildHeatmapMatchupRatings({
      offenseTable: {
        A: { TE: { 1: 30 } },
        B: { TE: { 1: 10 } },
        C: { TE: { 1: 20 } },
        D: { TE: { 1: 0 } },
      },
      scheduleMap,
      teams,
      positions,
      weeks: [1, 2],
    });

    assert.deepEqual(
      Object.fromEntries(teams.map(team => [team, ratings[2][team].TE.rank])),
      { A: 1, B: 3, C: 2, D: 4 },
    );
    assert.deepEqual(
      Object.fromEntries(teams.map(team => [team, ratings[2][team].TE.composite])),
      { A: 1, B: 3, C: 2, D: 4 },
    );
    assert.equal(ratings[2].A.TE.rank, 1);
    assert.equal(ratings[2].A.TE.defenseRank, 4);
    assert.equal(ratings[2].D.TE.defenseRank, 1);
  });

  it('ranks D/ST and IDP matchups from their own scoring and opposing points allowed', () => {
    const ratings = buildHeatmapMatchupRatings({
      positionTable: {
        A: { DEF: { 1: 30 }, DL: { 1: 0 } },
        B: { DEF: { 1: 10 }, DL: { 1: 30 } },
        C: { DEF: { 1: 20 }, DL: { 1: 10 } },
        D: { DEF: { 1: 0 }, DL: { 1: 20 } },
      },
      scheduleMap,
      teams,
      positions: ['DEF', 'DL'],
      weeks: [1, 2],
    });

    assert.deepEqual(
      Object.fromEntries(teams.map(team => [team, ratings[2][team].DEF.rank])),
      { A: 1, B: 3, C: 2, D: 4 },
    );
    assert.deepEqual(
      Object.fromEntries(teams.map(team => [team, ratings[2][team].DL.rank])),
      { A: 4, B: 1, C: 3, D: 2 },
    );
    assert.equal(ratings[2].A.DEF.teamAverage, 30);
    assert.equal(ratings[2].A.DEF.opponentPointsAllowedAverage, 30);
    assert.equal(ratings[2].A.DL.teamAverage, 0);
    assert.equal(ratings[2].A.DL.opponentPointsAllowedAverage, 0);
  });

  it('shares ranks when matchup composites tie', () => {
    const recentSchedule = {
      1: { A: { opp: 'B', completed: true }, B: { opp: 'A', completed: true } },
      2: { A: { opp: 'B', completed: true }, B: { opp: 'A', completed: true } },
      3: { A: { opp: 'B', status: 'scheduled' }, B: { opp: 'A', status: 'scheduled' } },
    };
    const ratings = buildHeatmapMatchupRatings({
      offenseTable: {
        A: { TE: { 1: 10, 2: 10 } },
        B: { TE: { 1: 10, 2: 10 } },
      },
      scheduleMap: recentSchedule,
      teams: ['A', 'B'],
      positions,
      weeks: [1, 2, 3],
      window: 'recent',
    });

    assert.equal(ratings[3].A.TE.rank, 1);
    assert.equal(ratings[3].B.TE.rank, 1);
    assert.equal(ratings[3].A.TE.composite, ratings[3].B.TE.composite);
  });

  it('uses the last four completed games and excludes bye weeks in recent mode', () => {
    const recentSchedule = {};
    for (const week of [1, 2, 3, 4, 5, 6]) {
      recentSchedule[week] = week === 3
        ? { A: { bye: true }, B: { bye: true } }
        : {
            A: { opp: 'B', completed: true },
            B: { opp: 'A', completed: true },
          };
    }
    recentSchedule[7] = {
      A: { opp: 'B', status: 'scheduled' },
      B: { opp: 'A', status: 'scheduled' },
    };

    const ratings = buildHeatmapMatchupRatings({
      offenseTable: {
        A: { TE: { 1: 10, 2: 10, 4: 10, 5: 10, 6: 100 } },
        B: { TE: { 1: 20, 2: 20, 4: 20, 5: 20, 6: 0 } },
      },
      scheduleMap: recentSchedule,
      teams: ['A', 'B'],
      positions,
      weeks: [1, 2, 3, 4, 5, 6, 7],
      window: 'recent',
    });

    assert.equal(ratings[7].A.TE.offenseAverage, 32.5);
    assert.equal(ratings[7].A.TE.defenseAllowedAverage, 32.5);
    assert.equal(ratings[7].B.TE.offenseAverage, 15);
    assert.equal(ratings[7].B.TE.defenseAllowedAverage, 15);
  });

  it('does not rank future matchups when required stats or played-game history are unavailable', () => {
    const noStats = buildHeatmapMatchupRatings({
      offenseTable: {},
      scheduleMap,
      teams,
      positions,
      weeks: [1, 2],
    });
    const noHistoryForA = buildHeatmapMatchupRatings({
      offenseTable: { B: { TE: { 1: 10 } } },
      scheduleMap: {
        1: { A: { bye: true }, B: { opp: 'C', completed: true }, C: { opp: 'B', completed: true } },
        2: {
          A: { opp: 'B', status: 'scheduled' },
          B: { opp: 'A', status: 'scheduled' },
        },
      },
      teams: ['A', 'B'],
      positions,
      weeks: [1, 2],
    });

    assert.deepEqual(noStats, {});
    assert.equal(noHistoryForA[2]?.A?.TE, undefined);
  });

  it('sorts future matchup columns in both rank directions and keeps unavailable ranks last', () => {
    const rows = ['A', 'B', 'C'].map(team => ({ team }));
    const ratings = {
      8: {
        A: { TE: { rank: 1 } },
        B: { TE: { rank: 32 } },
      },
    };

    assert.deepEqual(
      sortHeatmapRowsByMatchupRank(rows, ratings, 8, 'TE', 'asc').map(row => row.team),
      ['A', 'B', 'C'],
    );
    assert.deepEqual(
      sortHeatmapRowsByMatchupRank(rows, ratings, 8, 'TE', 'desc').map(row => row.team),
      ['B', 'A', 'C'],
    );
  });
  it('puts finished games below the remaining ranked games, ordered by points scored', () => {
    const rows = [
      { team: 'A', weekPts: { 8: 12 } },
      { team: 'B', weekPts: {} },
      { team: 'C', weekPts: { 8: 25 } },
      { team: 'D', weekPts: {} },
    ];
    const ratings = { 8: { B: { TE: { rank: 2 } }, D: { TE: { rank: 1 } } } };

    for (const direction of ['asc', 'desc']) {
      const order = sortHeatmapRowsByMatchupRank(rows, ratings, 8, 'TE', direction).map(row => row.team);
      assert.deepEqual(order.slice(2), ['C', 'A']);
    }
    assert.deepEqual(
      sortHeatmapRowsByMatchupRank(rows, ratings, 8, 'TE', 'asc').slice(0, 2).map(row => row.team),
      ['D', 'B'],
    );
  });
});

describe('Fantasy Heatmap upcoming schedule rank', () => {
  // Week 2: A-B is already final while C-D is still to play.
  const scheduleMap = {
    1: { A: { opp: 'B', completed: true }, B: { opp: 'A', completed: true }, C: { opp: 'D', completed: true }, D: { opp: 'C', completed: true } },
    2: { A: { opp: 'B', completed: true }, B: { opp: 'A', completed: true }, C: { opp: 'D' }, D: { opp: 'C' } },
    3: { A: { opp: 'C' }, B: { opp: 'D' }, C: { opp: 'A' }, D: { opp: 'B' } },
  };
  const positionTable = {
    A: { WR: { 1: 10, 2: 30 } },
    B: { WR: { 1: 20, 2: 10 } },
    C: { WR: { 1: 30 } },
    D: { WR: { 1: 40 } },
  };
  const ratings = buildHeatmapMatchupRatings({
    positionTable, scheduleMap, teams: ['A', 'B', 'C', 'D'], positions: ['WR'], weeks: [1, 2, 3],
  });

  it('counts a team game that is already final in a week other teams have not finished', () => {
    assert.equal(ratings[3].A.WR.teamAverage, 20);
    assert.equal(ratings[3].D.WR.opponentPointsAllowedAverage, 20);
  });

  it('lists remaining weekly matchup ranks and ranks the schedule from them', () => {
    // Week 2: D #1, C #2. Week 3: A and D tie at #1, B and C tie at #3.
    assert.deepEqual(ratings[2].C.WR.upcomingMatchups.map(game => [game.week, game.opponent, game.rank]), [[2, 'D', 2], [3, 'A', 3]]);
    assert.equal(ratings[2].D.WR.upcomingMatchups.length, 2);
    // A has already played Week 2, so only Week 3 counts toward its schedule.
    assert.deepEqual(ratings[3].A.WR.upcomingMatchups.map(game => game.week), [3]);
    assert.equal(ratings[3].A.WR.scheduleRank, 1);
    assert.equal(ratings[3].C.WR.scheduleRank, 3);
    assert.equal(ratings[2].D.WR.scheduleRank, 1);
    assert.equal(ratings[3].A.WR.scheduleRankedTeamCount, 4);
  });
});

describe('Heatmap inactive weeks', () => {
  it('separates Sleeper bookkeeping-only rows from played games', () => {
    const played = { week: 9, gp: 1, gms_active: 1, def_snp: 37, idp_sack: 3, pos_rank_ppr: 999 };
    const playedZeroStats = { week: 10, gp: 1, gms_active: 1, def_snp: 17, pos_rank_ppr: 999 };
    const injuredReserve = { week: 5, team: 'LAR', opp: 'BUF', gms_active: 1, pos_rank_ppr: 999, pos_rank_std: 999 };

    assert.equal(isHeatmapInactiveWeek(played), false);
    assert.equal(isHeatmapInactiveWeek(playedZeroStats), false);
    assert.equal(isHeatmapInactiveWeek(injuredReserve), true);
    assert.equal(isHeatmapInactiveWeek({ week: 6, gp: 0 }), true);
  });
});

describe('Fantasy Heatmap past bye weeks', () => {
  it('returns weeks with no team game once other games that week are final', () => {
    const scheduleMap = {
      12: { IND: { opp: 'NYG', completed: true }, NYG: { opp: 'IND', completed: true } },
      13: { NYG: { opp: 'SF', completed: true }, SF: { opp: 'NYG', completed: true } },
      14: { IND: { opp: 'PHI' }, PHI: { opp: 'IND' } },
      15: { NYG: { opp: 'SF' }, SF: { opp: 'NYG' } },
    };
    assert.deepEqual(getHeatmapPastByeWeeks(scheduleMap, 'IND', [12, 13, 14, 15, 16]), [13]);
  });
});
