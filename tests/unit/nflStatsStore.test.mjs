import assert from 'node:assert/strict';
import test from 'node:test';
import { createNflStatsStore } from '../../server/nflStatsStore.js';

const NOISY = (prefix, count = 45) => Array.from({ length: count }, (_, idx) => ({
  id: `${prefix}-${idx}`,
  token: `${prefix}-${idx}-${Math.random().toString(36).slice(2)}`,
}));

test('nflStatsStore separates regular and postseason weeks and seals verified weeks', () => {
  let nowMs = 1_000_000;
  const store = createNflStatsStore({ databasePath: ':memory:', now: () => nowMs });

  store.putWeek({
    season: 2024,
    phase: 'regular',
    week: 1,
    status: 'final',
    gameEndedAt: 900_000,
    verified: true,
    games: [
      {
        id: 101,
        season: 2024,
        week: 1,
        postseason: false,
        date: '2024-09-08T17:00:00Z',
        status: 'Final',
        home_team: { abbreviation: 'STL', full_name: 'St. Louis Rams' },
        visitor_team: { abbreviation: 'OAK', full_name: 'Oakland Raiders' },
        home_team_score: 27,
        visitor_team_score: 20,
      },
    ],
  });

  store.putWeek({
    season: 2024,
    phase: 'postseason',
    week: 1,
    status: 'final',
    gameEndedAt: 950_000,
    verified: true,
    games: [
      {
        id: 201,
        season: 2024,
        week: 1,
        postseason: true,
        date: '2025-01-12T18:00:00Z',
        status: 'Final',
        home_team: { abbreviation: 'BUF', full_name: 'Buffalo Bills' },
        visitor_team: { abbreviation: 'SD', full_name: 'San Diego Chargers' },
        home_team_score: 31,
        visitor_team_score: 7,
      },
    ],
  });

  const regWeek = store.getWeek(2024, 'regular', 1);
  const postWeek = store.getWeek(2024, 'postseason', 1);
  assert.equal(regWeek.games.length, 1);
  assert.equal(regWeek.games[0].id, 101);
  assert.equal(regWeek.verified, true);
  assert.equal(postWeek.games.length, 1);
  assert.equal(postWeek.games[0].id, 201);
  assert.equal(store.getSeasonWeeks(2024, 'regular').length, 1);
  assert.equal(store.getSeasonWeeks(2024, 'postseason').length, 1);
  assert.equal(store.getSeasonGames(2024, 'postseason').length, 1);
  assert.equal(store.getSeasonGames(2024, 'regular').length, 2);

  store.putSeasonMeta({ season: 2024, phase: 'regular', status: 'sealed', currentWeek: 18, version: 'v2024' });
  assert.equal(store.getSeasonMeta(2024, 'regular').status, 'sealed');

  store.close();
});

test('nflStatsStore normalizes historical franchises, divisions, and week team stats', () => {
  const store = createNflStatsStore({ databasePath: ':memory:' });

  store.putWeekTeamStats({
    season: 2006,
    week: 3,
    gameCount: 1,
    gameEndedAt: 500_000,
    verified: true,
    rows: [{ game: { id: 88 }, team: { abbreviation: 'STL' }, passing_yards: 312 }],
  });
  const weekStats = store.getWeekTeamStats(2006, 3);
  assert.equal(weekStats.verified, true);
  assert.equal(weekStats.rows[0].passing_yards, 312);
  assert.equal(store.getSeasonWeekTeamStats(2006).length, 1);

  store.putTeamSeasonStats(2006, [
    {
      team: { abbreviation: 'STL', full_name: 'St. Louis Rams', conference: 'nfc', division: 'WEST' },
      wins: 8,
      losses: 8,
      ties: 0,
      division_record: '2-4-0',
      conference_record: '6-6-0',
      points_for: 367,
      points_against: 381,
    },
    {
      team: { abbreviation: 'SD', full_name: 'San Diego Chargers', conference: 'AFC', division: 'AFC west' },
      wins: 14,
      losses: 2,
      ties: 0,
      division_record: '5-1',
      conference_record: '10-2',
      points_for: 492,
      points_against: 303,
    },
    {
      team: { abbreviation: 'OAK', full_name: 'Oakland Raiders', conference: 'AFC', division: 'west' },
      wins: 2,
      losses: 14,
      ties: 0,
      points_for: 168,
      points_against: 332,
    },
  ]);

  const standings = store.getTeamSeasonStats(2006, { postseason: false });
  assert.equal(standings.length, 3);
  const byTeam = Object.fromEntries(standings.map((row) => [row.team, row]));
  assert.equal(byTeam.LAR.division, 'NFC West');
  assert.equal(byTeam.LAR.divisionWins, 2);
  assert.equal(byTeam.LAC.division, 'AFC West');
  assert.equal(byTeam.LV.division, 'AFC West');
  assert.equal(store.getTeamSeasonStats(2006, { postseason: true }).length, 0);

  store.close();
});

test('nflStatsStore indexes retired players, multi-team careers, suffix lookup, and full-field-before-filter ranking', () => {
  const store = createNflStatsStore({ databasePath: ':memory:' });

  store.putPlayerSeasonStats(2007, [
    {
      player: { id: 12, first_name: 'Tom', last_name: 'Brady', position_abbreviation: 'QB', jersey_number: '12', college: 'Michigan' },
      team: { abbreviation: 'NE' },
      games_played: 16,
      passing_completions: 398,
      passing_attempts: 578,
      passing_yards: 4806,
      passing_touchdowns: 50,
      passing_interceptions: 8,
    },
    {
      player: { id: 30, first_name: 'Todd', last_name: 'Gurley II', position_abbreviation: 'RB' },
      team: { abbreviation: 'STL' },
      games_played: 14,
      rushing_yards: 1106,
      rushing_touchdowns: 10,
    },
  ]);

  store.putPlayerSeasonStats(2020, [
    {
      player: { id: 12, first_name: 'Tom', last_name: 'Brady', position_abbreviation: 'QB', jersey_number: '12' },
      team: { abbreviation: 'TB' },
      games_played: 16,
      passing_completions: 401,
      passing_attempts: 610,
      passing_yards: 4633,
      passing_touchdowns: 40,
      passing_interceptions: 12,
    },
    {
      player: { id: 17, first_name: 'Josh', last_name: 'Allen', position_abbreviation: 'QB' },
      team: { abbreviation: 'BUF' },
      games_played: 16,
      passing_yards: 4544,
    },
    {
      player: { id: 15, first_name: 'Patrick', last_name: 'Mahomes', position_abbreviation: 'QB' },
      team: { abbreviation: 'KC' },
      games_played: 15,
      passing_yards: 4740,
    },
    {
      player: { id: 9, first_name: 'Jake', last_name: 'Fromm', position_abbreviation: 'QB' },
      team: { abbreviation: 'BUF' },
      games_played: 2,
      passing_yards: 210,
    },
  ]);

  store.putPlayerSeasonStats(2020, [
    {
      player: { id: 12, first_name: 'Tom', last_name: 'Brady', position_abbreviation: 'QB' },
      team: { abbreviation: 'TB' },
      games_played: 4,
      passing_yards: 1061,
      passing_touchdowns: 10,
    },
  ], { postseason: true });

  // Suffix normalization allows querying "Todd Gurley" without "II".
  const gurley = store.searchHistoricalPlayers({ query: 'Todd Gurley' });
  assert.equal(gurley.length, 1);
  assert.equal(gurley[0].bdlPlayerId, 30);
  assert.deepEqual(gurley[0].teams, ['LAR']);

  const bradyProfile = store.getHistoricalPlayer(12);
  assert.equal(bradyProfile.firstSeason, 2007);
  assert.equal(bradyProfile.lastSeason, 2020);
  assert.deepEqual(bradyProfile.teams, ['TB', 'NE']);
  assert.equal(bradyProfile.career.passYd, 4806 + 4633);
  assert.equal(bradyProfile.career.passTd, 90);
  assert.equal(bradyProfile.postseasonSeasons.length, 1);

  // Full-field rank BEFORE team filter: Mahomes (#1: 4740), Brady (#2: 4633), Allen (#3: 4544), Fromm (#4: 210).
  const bufQbs = store.queryHistoricalLeaders({
    season: 2020,
    stat: 'pass_yd',
    teamIds: ['BUF'],
    limit: 5,
  });
  assert.equal(bufQbs.totalRanked, 4);
  assert.deepEqual(bufQbs.rows.map((r) => [r.name, r.rank]), [
    ['Josh Allen', 3],
    ['Jake Fromm', 4],
  ]);

  store.close();
});

test('nflStatsStore evicts LRU snapshots past maxSnapshotBytes, tracks Sleeper weeks and backfill progress', () => {
  let nowMs = 1_000;
  const store = createNflStatsStore({
    databasePath: ':memory:',
    now: () => nowMs,
    config: { maxSnapshotBytes: 4_000 },
  });

  store.putSnapshot('team-season', '2026:BUF', { season: 2026, version: 'v1', payload: { items: NOISY('a') } });
  nowMs += 2 * 60 * 60 * 1000;
  store.putSnapshot('team-season', '2026:KC', { season: 2026, version: 'v1', payload: { items: NOISY('b') } });
  nowMs += 2 * 60 * 60 * 1000;
  // Touch BUF so KC becomes least recently read.
  assert.ok(store.getSnapshot('team-season', '2026:BUF'));
  nowMs += 2 * 60 * 60 * 1000;
  store.putSnapshot('team-season', '2026:PHI', { season: 2026, version: 'v1', payload: { items: NOISY('c') } });

  assert.ok(store.getStats().snapshots.bytes <= 4_000);
  assert.ok(store.getSnapshot('team-season', '2026:PHI'), 'newly stored snapshot survives');

  store.deleteSnapshotsBySeason('team-season', 2026);
  assert.equal(store.getSnapshot('team-season', '2026:PHI'), null);

  store.putSleeperWeek(2026, 4, [{ player_id: '4984', pts_ppr: 24.5 }], { final: true });
  const sleeperWeek = store.getSleeperWeek(2026, 4);
  assert.equal(sleeperWeek.final, true);
  assert.equal(sleeperWeek.rows[0].player_id, '4984');

  store.setBackfillProgress('season-pbp:2024', { status: 'done', cursor: '18', meta: { games: 272 } });
  const progress = store.getBackfillProgress('season-pbp:2024');
  assert.equal(progress.status, 'done');
  assert.equal(progress.meta.games, 272);

  store.putWeek({ season: 2024, phase: 'regular', week: 1, status: 'final', games: [{ id: 1 }] });
  const seasons = store.listAvailableSeasons();
  assert.equal(seasons[0].season, 2024);
  assert.equal(seasons[0].hasPbp, true);
  assert.equal(seasons[0].hasGames, true);

  store.close();
});
