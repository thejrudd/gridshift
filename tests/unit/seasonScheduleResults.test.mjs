import test from 'node:test';
import assert from 'node:assert/strict';
import { createScheduleFingerprint } from '../../src/utils/predictionSnapshot.js';
import {
  getStartedScheduleWeeks,
  getUpcomingScheduleWeeks,
  getUnsettledScheduleWeeks,
  mergeSeasonScheduleResults,
  mergeSeasonScheduleResultsIntoMap,
} from '../../src/utils/seasonScheduleResults.js';

const scoreboard = (events) => ({ events });

const espnEvent = ({ id, away, home, awayScore, homeScore, completed, state = 'post' }) => ({
  id,
  date: '2026-09-10T00:20Z',
  status: { type: { completed, state, name: completed ? 'STATUS_FINAL' : 'STATUS_IN_PROGRESS', shortDetail: completed ? 'Final' : 'Q3 4:12' } },
  competitions: [{
    competitors: [
      { homeAway: 'home', score: String(homeScore), team: { abbreviation: home } },
      { homeAway: 'away', score: String(awayScore), team: { abbreviation: away } },
    ],
  }],
});

const baseSchedule = () => ({
  season: 2026,
  weeks: [
    {
      week: 1,
      games: [
        { id: '2026-W01-NE-SEA', espnEventId: '401872656', week: 1, awayTeam: 'NE', homeTeam: 'SEA', kickoff: '2026-09-10T00:20:00.000Z', status: 'scheduled', completed: false, awayScore: null, homeScore: null },
        { id: '2026-W01-TB-CIN', espnEventId: '401872658', week: 1, awayTeam: 'TB', homeTeam: 'CIN', kickoff: '2026-09-13T17:00:00.000Z', status: 'scheduled', completed: false, awayScore: null, homeScore: null },
      ],
    },
    { week: 2, games: [{ id: '2026-W02-NE-BUF', espnEventId: '401872700', week: 2, awayTeam: 'NE', homeTeam: 'BUF', kickoff: '2026-09-17T00:20:00.000Z', status: 'scheduled', completed: false, awayScore: null, homeScore: null }] },
  ],
});

test('merges final scores into the matching scheduled game', () => {
  const merged = mergeSeasonScheduleResults(baseSchedule(), new Map([
    [1, scoreboard([espnEvent({ id: '401872656', away: 'NE', home: 'SEA', awayScore: 10, homeScore: 13, completed: true })])],
  ]));

  const [game] = merged.weeks[0].games;
  assert.equal(game.completed, true);
  assert.equal(game.status, 'final');
  assert.equal(game.awayScore, 10);
  assert.equal(game.homeScore, 13);
  assert.equal(merged.weeks[0].games[1].completed, false, 'unmatched games keep their scheduled state');
});

test('preserves game identity so the prediction fingerprint is unaffected', () => {
  const schedule = baseSchedule();
  const merged = mergeSeasonScheduleResults(schedule, new Map([
    [1, scoreboard([espnEvent({ id: '401872656', away: 'NE', home: 'SEA', awayScore: 10, homeScore: 13, completed: true })])],
  ]));

  const identity = (s) => s.weeks.flatMap((w) => w.games.map((g) => [g.id, g.week, g.awayTeam, g.homeTeam]));
  assert.deepEqual(identity(merged), identity(schedule));
});

test('falls back to the away@home matchup when the ESPN event id changed', () => {
  const merged = mergeSeasonScheduleResults(baseSchedule(), new Map([
    [1, scoreboard([espnEvent({ id: '999999999', away: 'NE', home: 'SEA', awayScore: 24, homeScore: 21, completed: true })])],
  ]));

  assert.equal(merged.weeks[0].games[0].awayScore, 24);
  assert.equal(merged.weeks[0].games[0].completed, true);
});

test('carries in-progress games without marking them final', () => {
  const merged = mergeSeasonScheduleResults(baseSchedule(), new Map([
    [1, scoreboard([espnEvent({ id: '401872656', away: 'NE', home: 'SEA', awayScore: 7, homeScore: 3, completed: false, state: 'in' })])],
  ]));

  const [game] = merged.weeks[0].games;
  assert.equal(game.status, 'live');
  assert.equal(game.completed, false);
  assert.equal(game.awayScore, 7);
});

test('applies a pregame flex without changing prediction identity or retaining the old broadcaster logo', () => {
  const schedule = baseSchedule();
  Object.assign(schedule.weeks[0].games[0], {
    network: 'FOX',
    broadcasts: [{ name: 'FOX', logo: 'fox.png' }],
  });
  const event = espnEvent({ id: '401872656', away: 'NE', home: 'SEA', completed: false, state: 'pre' });
  event.date = '2026-09-14T00:20Z';
  event.competitions[0].broadcasts = [{ names: ['NBC'] }];
  const results = new Map([[1, scoreboard([event])]]);
  const merged = mergeSeasonScheduleResults(schedule, results);
  const [game] = merged.weeks[0].games;

  assert.equal(game.kickoff, event.date);
  assert.equal(game.network, 'NBC');
  assert.deepEqual(game.broadcasts, [{ name: 'NBC' }]);
  assert.equal(game.awayScore, null);
  assert.equal(game.completed, false);
  assert.equal(createScheduleFingerprint(merged), createScheduleFingerprint(schedule));
  assert.equal(mergeSeasonScheduleResults(merged, results), merged);
});

test('keeps bundled kickoff and broadcast data when the scoreboard fields are TBD', () => {
  const schedule = baseSchedule();
  const original = schedule.weeks[0].games[0];
  Object.assign(original, { network: 'FOX', broadcasts: [{ name: 'FOX', logo: 'fox.png' }] });
  const event = espnEvent({ id: original.espnEventId, away: 'NE', home: 'SEA', completed: false, state: 'pre' });
  event.date = '2026-09-14T00:00Z';
  event.competitions[0].timeValid = false;
  const [game] = mergeSeasonScheduleResults(schedule, new Map([[1, scoreboard([event])]])).weeks[0].games;

  assert.equal(game.kickoff, original.kickoff);
  assert.equal(game.network, original.network);
  assert.equal(game.broadcasts, original.broadcasts);
});

test('live score hydration preserves the server-published kickoff and broadcast', () => {
  const schedule = baseSchedule();
  const original = schedule.weeks[0].games[0];
  Object.assign(original, { kickoff: '2026-09-14T00:20Z', network: 'NBC', broadcasts: [{ name: 'NBC' }] });
  const event = espnEvent({ id: original.espnEventId, away: 'NE', home: 'SEA', completed: true, awayScore: 10, homeScore: 13 });
  event.competitions[0].broadcasts = [{ names: ['FOX'] }];
  const results = new Map([[1, scoreboard([event])]]);
  const [game] = mergeSeasonScheduleResults(schedule, results, { mode: 'results' }).weeks[0].games;
  assert.equal(game.kickoff, original.kickoff);
  assert.equal(game.network, 'NBC');
  assert.equal(game.completed, true);
  assert.equal(game.homeScore, 13);
});

test('overlays hydrated game results into the separately cached matchup schedule', () => {
  const scheduleMap = {
    1: {
      CLE: { kickoff: '2026-09-10T00:20:00.000Z', completed: false, opp: 'JAX', home: false },
      JAX: { kickoff: '2026-09-10T00:20:00.000Z', completed: false, opp: 'CLE', home: true },
    },
  };
  const merged = mergeSeasonScheduleResultsIntoMap(scheduleMap, {
    season: 2026,
    weeks: [{
      week: 1,
      games: [{
        awayTeam: 'CLE',
        homeTeam: 'JAX',
        kickoff: '2026-09-10T00:20:00.000Z',
        espnEventId: '401872656',
        status: 'final',
        statusDetail: 'Final',
        completed: true,
        awayScore: 10,
        homeScore: 13,
      }],
    }],
  }, '2026');

  assert.notEqual(merged, scheduleMap);
  assert.equal(merged[1].JAX.completed, true);
  assert.equal(merged[1].JAX.status, 'final');
  assert.equal(merged[1].JAX.ptsFor, 13);
  assert.equal(merged[1].JAX.ptsAgainst, 10);
  assert.equal(merged[1].CLE.completed, true);
  assert.equal(merged[1].CLE.ptsFor, 10);
  assert.equal(merged[1].CLE.ptsAgainst, 13);
});

test('updates fantasy kickoff from a schedule-only flex and preserves known results', () => {
  const scheduleMap = { 1: { JAX: {
    kickoff: '2026-09-09T17:00:00.000Z', completed: true, status: 'final', opp: 'CLE', ptsFor: 20,
  } } };
  const schedule = {
    season: 2026,
    weeks: [{
      week: 1,
      games: [{
        awayTeam: 'CLE',
        homeTeam: 'JAX',
        kickoff: '2026-09-10T00:20:00.000Z',
        status: 'scheduled',
        completed: false,
        awayScore: null,
        homeScore: null,
      }],
    }],
  };

  const merged = mergeSeasonScheduleResultsIntoMap(scheduleMap, schedule, 2026);
  assert.equal(merged[1].JAX.kickoff, '2026-09-10T00:20:00.000Z');
  assert.equal(merged[1].CLE.kickoff, merged[1].JAX.kickoff);
  assert.equal(merged[1].JAX.completed, true);
  assert.equal(merged[1].JAX.ptsFor, 20);
  assert.equal(mergeSeasonScheduleResultsIntoMap(scheduleMap, schedule, 2025), scheduleMap);
});

test('returns the identical schedule reference when nothing changed', () => {
  const schedule = baseSchedule();
  assert.equal(mergeSeasonScheduleResults(schedule, new Map()), schedule);
  assert.equal(mergeSeasonScheduleResults(schedule, new Map([[1, scoreboard([])]])), schedule);
});

test('rebuilds derived schedule fields after a merge', () => {
  const merged = mergeSeasonScheduleResults(baseSchedule(), new Map([
    [1, scoreboard([espnEvent({ id: '401872656', away: 'NE', home: 'SEA', awayScore: 10, homeScore: 13, completed: true })])],
  ]));

  assert.equal(merged.games.length, 3);
  assert.equal(merged.metadata.hasSchedule, true);
  assert.equal(merged.gamesByTeam.SEA.length, 1);
  assert.equal(merged.gamesByTeam.NE.length, 2);
});

test('only reports weeks whose first kickoff has passed', () => {
  const now = Date.parse('2026-09-13T09:00:00.000Z');
  assert.deepEqual(getStartedScheduleWeeks(baseSchedule(), now), [1]);
  assert.deepEqual(getStartedScheduleWeeks(baseSchedule(), Date.parse('2026-09-01T00:00:00.000Z')), []);
});

test('checks near-term unstarted weeks, including an undated last week', () => {
  const schedule = baseSchedule();
  schedule.weeks.push({ week: 3, games: [{ id: 'undated', completed: false }] });
  assert.deepEqual(getUpcomingScheduleWeeks(schedule, Date.parse('2026-09-01T00:00Z')), [1]);
  assert.deepEqual(getUpcomingScheduleWeeks(schedule, Date.parse('2026-09-13T09:00Z')), [2, 3]);
  assert.deepEqual(getUpcomingScheduleWeeks(schedule, Date.parse('2026-12-01T00:00Z')), []);
});

test('reports a started week as unsettled until every game is final', () => {
  const now = Date.parse('2026-09-13T09:00:00.000Z');
  assert.deepEqual(getUnsettledScheduleWeeks(baseSchedule(), now), [1]);

  const settled = baseSchedule();
  settled.weeks[0].games = settled.weeks[0].games.map((game) => ({ ...game, completed: true }));
  assert.deepEqual(getUnsettledScheduleWeeks(settled, now), []);
});
