import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getFantasyCurrentWeek,
  getFantasyDisplayWeek,
  getFantasyLeagueCurrentWeek,
  getFantasyLeagueMaxWeek,
  getSleeperCurrentWeek,
  isOutsideNflRegularSeason,
  isPlayoffWeekUndecided,
} from '../../src/utils/fantasySeasonWeeks.js';

test('active Sleeper league week follows the next leg after the last scored week', () => {
  assert.equal(getFantasyLeagueCurrentWeek({ settings: { last_scored_leg: 1 } }), 2);
});

test('an unscored Sleeper league starts on Week 1', () => {
  assert.equal(getFantasyLeagueCurrentWeek({ settings: { last_scored_leg: 0 } }), 1);
});

test('explicit Sleeper league week wins over the last scored fallback', () => {
  assert.equal(getFantasyLeagueCurrentWeek({ settings: { leg: 2, last_scored_leg: 1 } }), 2);
});

test('live Sleeper state uses the current regular-season leg', () => {
  assert.equal(getSleeperCurrentWeek({ season: '2026', leg: 2, week: 2, display_week: 2 }, '2026'), 2);
});

test('live Sleeper state does not use a stale display week or another season', () => {
  assert.equal(getSleeperCurrentWeek({ season: '2026', leg: 2, week: 2, display_week: 1 }, '2026'), 2);
  assert.equal(getSleeperCurrentWeek({ league_season: '2026', leg: 2 }, '2025'), null);
});

test('shared fantasy week prefers live Sleeper state over a stale league snapshot', () => {
  assert.equal(getFantasyCurrentWeek({
    season: '2026',
    state: { season: '2026', leg: 3, week: 3, display_week: 2 },
    league: { season: '2026', settings: { leg: 2, last_scored_leg: 1 } },
  }), 3);
});

test('shared fantasy week keeps historical leagues on their own snapshot', () => {
  assert.equal(getFantasyCurrentWeek({
    season: '2025',
    state: { season: '2026', leg: 3, week: 3 },
    league: { season: '2025', settings: { last_scored_leg: 11 } },
  }), 12);
});

test('sleeper league ends at the final playoff week', () => {
  const league = {
    season: '2025',
    settings: { playoff_week_start: 15, playoff_teams: 6, playoff_round_type: 0, last_scored_leg: 1 },
  };
  assert.equal(getFantasyLeagueMaxWeek(league), 17);
});

test('four-team sleeper bracket ends a week earlier', () => {
  const league = {
    season: '2025',
    settings: { playoff_week_start: 15, playoff_teams: 4 },
  };
  assert.equal(getFantasyLeagueMaxWeek(league), 16);
});

test('two-week-per-round bracket is clamped to the NFL season length', () => {
  const league = {
    season: '2025',
    settings: { playoff_week_start: 15, playoff_teams: 6, playoff_round_type: 2 },
  };
  assert.equal(getFantasyLeagueMaxWeek(league), 18);
});

test('leagues without schedule settings fall back to the NFL season length', () => {
  assert.equal(getFantasyLeagueMaxWeek({ season: '2025', settings: {} }), 18);
  assert.equal(getFantasyLeagueMaxWeek({ season: '2020', settings: {} }), 17);
  assert.equal(getFantasyLeagueMaxWeek(null), 18);
});

test('pre-2021 seasons never report a week 18', () => {
  const league = {
    season: '2019',
    settings: { playoff_week_start: 16, playoff_teams: 6 },
  };
  assert.equal(getFantasyLeagueMaxWeek(league), 17);
});

test('Matchups opens on the finished week while Sleeper still displays it', () => {
  const state = { season: '2026', leg: 16, week: 16, display_week: 15 };
  assert.equal(getFantasyDisplayWeek({ state, currentWeek: 16, season: '2026' }), 15);
  assert.equal(getFantasyDisplayWeek({ state: { ...state, display_week: 16 }, currentWeek: 16, season: '2026' }), 16);
});

test('the display week never leads, and never applies to another season or a missing state', () => {
  assert.equal(getFantasyDisplayWeek({ state: { season: '2026', leg: 3, week: 3, display_week: 4 }, currentWeek: 3, season: '2026' }), 3);
  assert.equal(getFantasyDisplayWeek({ state: { season: '2026', leg: 3, week: 3, display_week: 2 }, currentWeek: 12, season: '2025' }), 12);
  assert.equal(getFantasyDisplayWeek({ state: null, currentWeek: 7, season: '2026' }), 7);
  assert.equal(getFantasyDisplayWeek({ state: { season: '2026', leg: 7, week: 7 }, currentWeek: 7, season: '2026' }), 7);
  assert.equal(getFantasyDisplayWeek({ currentWeek: null }), null);
});

test('a playoff week is undecided until every opponent is known or its first game kicks off', () => {
  const now = Date.parse('2026-12-22T07:00:00Z');
  const rows = [{ roster_id: 1, matchup_id: null, playoffOpponentPending: true }, { roster_id: 2, matchup_id: 3 }];
  const upcoming = { HOU: { kickoff: '2026-12-25T01:15:00Z' }, DAL: { kickoff: '2026-12-27T18:00:00Z' } };
  assert.equal(isPlayoffWeekUndecided(rows, upcoming, now), true);
  assert.equal(isPlayoffWeekUndecided(rows, null, now), true);
  assert.equal(isPlayoffWeekUndecided(rows, upcoming, Date.parse('2026-12-25T01:20:00Z')), false);
  assert.equal(isPlayoffWeekUndecided([{ roster_id: 1, matchup_id: null }], upcoming, now), false);
  assert.equal(isPlayoffWeekUndecided(null, upcoming, now), false);
});

test('the NFL playoffs and offseason are outside the regular season at every week', () => {
  for (const week of [1, 2, 3, 4]) {
    assert.equal(isOutsideNflRegularSeason({ season_type: 'post', week }), true);
  }
  assert.equal(isOutsideNflRegularSeason({ season_type: 'off', week: 0 }), true);
  assert.equal(isOutsideNflRegularSeason({ season_type: 'regular', week: 1 }), false);
  assert.equal(isOutsideNflRegularSeason({ season_type: 'pre', week: 1 }), false);
  assert.equal(isOutsideNflRegularSeason(null), false);
});
