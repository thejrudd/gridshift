import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLeagueMedianScore,
  computeMatchupWeekMedian,
  evaluateScoreAgainstMedian,
  hasLeagueMedianMatch,
} from '../../src/utils/leagueMedian.js';
import { buildSeasonStandings } from '../../src/utils/leagueHistory.js';

test('hasLeagueMedianMatch detects Sleeper league_average_match === 1', () => {
  assert.equal(hasLeagueMedianMatch({ settings: { league_average_match: 1 } }), true);
  assert.equal(hasLeagueMedianMatch({ settings: { league_average_match: '1' } }), true);
  assert.equal(hasLeagueMedianMatch({ settings: { league_average_match: 0 } }), false);
  assert.equal(hasLeagueMedianMatch({ settings: {} }), false);
  assert.equal(hasLeagueMedianMatch(null), false);
});

test('computeLeagueMedianScore handles even and odd league sizes accurately', () => {
  // Even (4 teams): sorted [90, 100, 120, 140] -> avg(100, 120) = 110
  assert.equal(computeLeagueMedianScore([140, 90, 120, 100]), 110);
  // Even with decimals: sorted [88.5, 101.24, 112.76, 130] -> avg(101.24, 112.76) = 107
  assert.equal(computeLeagueMedianScore([130, 88.5, 112.76, 101.24]), 107);
  // Odd (5 teams): sorted [80, 95, 105.5, 120, 150] -> 105.5
  assert.equal(computeLeagueMedianScore([150, 80, 105.5, 120, 95]), 105.5);
  assert.equal(computeLeagueMedianScore([]), null);
});

test('evaluateScoreAgainstMedian awards W, L, or T cleanly', () => {
  assert.equal(evaluateScoreAgainstMedian(120.5, 110), 'W');
  assert.equal(evaluateScoreAgainstMedian(99.99, 110), 'L');
  assert.equal(evaluateScoreAgainstMedian(110.00, 110), 'T');
  assert.equal(evaluateScoreAgainstMedian(null, 110), null);
});

test('computeMatchupWeekMedian uses custom_points overrides and ignores unscored weeks', () => {
  assert.equal(computeMatchupWeekMedian([
    { roster_id: 1, points: 0 },
    { roster_id: 2, points: 0 },
  ]), null);

  const scored = computeMatchupWeekMedian([
    { roster_id: 1, points: 100, custom_points: 105 },
    { roster_id: 2, points: 120 },
    { roster_id: 3, points: 90 },
    { roster_id: 4, points: 135 },
  ]);
  // Sorted: [90, 105, 120, 135] -> median = 112.5
  assert.equal(scored.median, 112.5);
  assert.equal(scored.teamCount, 4);
  assert.equal(scored.scoresByRosterId.get('1'), 105);
});

test('buildSeasonStandings awards extra weekly W/L/T against median when league_average_match === 1', () => {
  const makeSnapshot = (leagueAverageMatch) => ({
    season: '2025',
    league: {
      league_id: 'l-med',
      settings: {
        playoff_week_start: 15,
        playoff_teams: 2,
        league_average_match: leagueAverageMatch,
      },
    },
    users: [
      { user_id: 'u1', display_name: 'Alice', metadata: { team_name: 'Alpha' } },
      { user_id: 'u2', display_name: 'Bob', metadata: { team_name: 'Bravo' } },
      { user_id: 'u3', display_name: 'Cara', metadata: { team_name: 'Charlie' } },
      { user_id: 'u4', display_name: 'Dan', metadata: { team_name: 'Delta' } },
    ],
    rosters: [
      { roster_id: 1, owner_id: 'u1' },
      { roster_id: 2, owner_id: 'u2' },
      { roster_id: 3, owner_id: 'u3' },
      { roster_id: 4, owner_id: 'u4' },
    ],
    matchupsByWeek: {
      // Week 1 scores: Alpha 130 vs Bravo 120 (m1), Charlie 100 vs Delta 90 (m2)
      // Median = avg(100, 120) = 110 -> Alpha W+W (2-0), Bravo L+W (1-1), Charlie W+L (1-1), Delta L+L (0-2)
      1: [
        { roster_id: 1, matchup_id: 1, points: 130 },
        { roster_id: 2, matchup_id: 1, points: 120 },
        { roster_id: 3, matchup_id: 2, points: 100 },
        { roster_id: 4, matchup_id: 2, points: 90 },
      ],
      // Week 2 scores: Alpha 110 vs Charlie 110 (m1 tie), Bravo 140 vs Delta 80 (m2)
      // Sorted: [80, 110, 110, 140] -> Median = 110 -> Alpha T+T, Charlie T+T, Bravo W+W, Delta L+L
      2: [
        { roster_id: 1, matchup_id: 1, points: 110 },
        { roster_id: 3, matchup_id: 1, points: 110 },
        { roster_id: 2, matchup_id: 2, points: 140 },
        { roster_id: 4, matchup_id: 2, points: 80 },
      ],
    },
  });

  const withoutMedian = buildSeasonStandings(makeSnapshot(0));
  assert.equal(withoutMedian.leagueMedianEnabled, false);
  assert.deepEqual(withoutMedian.weeklyMedians, []);
  const alphaNoMed = withoutMedian.rows.find((r) => String(r.rosterId) === '1');
  assert.equal(alphaNoMed.wins, 1);
  assert.equal(alphaNoMed.losses, 0);
  assert.equal(alphaNoMed.ties, 1);

  const withMedian = buildSeasonStandings(makeSnapshot(1));
  assert.equal(withMedian.leagueMedianEnabled, true);
  assert.deepEqual(withMedian.weeklyMedians, [
    { week: 1, median: 110, teamCount: 4 },
    { week: 2, median: 110, teamCount: 4 },
  ]);
  assert.deepEqual(withMedian.latestMedian, { week: 2, median: 110, teamCount: 4 });

  const byRoster = new Map(withMedian.rows.map((r) => [String(r.rosterId), r]));
  // Alpha: W1(W+W) + W2(T+T) = 2-0-2 (h2h 1-0-1, med 1-0-1)
  assert.equal(byRoster.get('1').wins, 2);
  assert.equal(byRoster.get('1').losses, 0);
  assert.equal(byRoster.get('1').ties, 2);
  assert.equal(byRoster.get('1').medianWins, 1);
  assert.equal(byRoster.get('1').medianTies, 1);
  // Bravo: W1(L+W) + W2(W+W) = 3-1-0 (h2h 1-1-0, med 2-0-0)
  assert.equal(byRoster.get('2').wins, 3);
  assert.equal(byRoster.get('2').losses, 1);
  assert.equal(byRoster.get('2').medianWins, 2);
  assert.equal(byRoster.get('2').medianLosses, 0);
  // Charlie: W1(W+L) + W2(T+T) = 1-1-2
  assert.equal(byRoster.get('3').wins, 1);
  assert.equal(byRoster.get('3').losses, 1);
  assert.equal(byRoster.get('3').ties, 2);
  // Delta: W1(L+L) + W2(L+L) = 0-4-0
  assert.equal(byRoster.get('4').wins, 0);
  assert.equal(byRoster.get('4').losses, 4);
  assert.equal(byRoster.get('4').medianLosses, 2);
});
