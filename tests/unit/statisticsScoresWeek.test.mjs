import assert from 'node:assert/strict';
import test from 'node:test';
import { STATISTICS_SCORES_PRESEASON_FIXTURE } from '../../src/data/statisticsScoresFixtures.js';
import { NFL_SEASON_PHASES } from '../../src/utils/espnNflScoreboard.js';
import {
  resolveStatisticsScoresCurrentWeekId,
  resolveStatisticsScoresWeekId,
} from '../../src/utils/statisticsScoresWeek.js';

function makeWeek(id, phase, kickoffs) {
  return {
    id,
    phase,
    games: kickoffs.map((kickoff) => ({ kickoff })),
  };
}

const preseasonWeeks = [
  makeWeek('pre-1', NFL_SEASON_PHASES.PRESEASON, ['2026-08-07T00:00:00.000Z']),
  makeWeek('pre-2', NFL_SEASON_PHASES.PRESEASON, ['2026-08-13T23:00:00.000Z']),
  makeWeek('pre-3', NFL_SEASON_PHASES.PRESEASON, ['2026-08-20T23:00:00.000Z']),
];

test('selects Preseason Week 1 at the start of its NFL calendar day before kickoff', () => {
  const currentWeekId = resolveStatisticsScoresCurrentWeekId(preseasonWeeks, {
    phase: NFL_SEASON_PHASES.PRESEASON,
    now: '2026-08-13T17:00:00.000Z',
  });

  assert.equal(currentWeekId, 'pre-2');
});

test('the local preseason fixture reproduces the Hall of Fame to Preseason Week 1 rollover', () => {
  const currentWeekId = resolveStatisticsScoresCurrentWeekId(STATISTICS_SCORES_PRESEASON_FIXTURE.weeks, {
    phase: NFL_SEASON_PHASES.PRESEASON,
    now: '2026-08-13T17:00:00.000Z',
  });

  assert.equal(currentWeekId, 'pre-2');
});

test('keeps Hall of Fame Weekend current until Preseason Week 1 calendar day begins', () => {
  const currentWeekId = resolveStatisticsScoresCurrentWeekId(preseasonWeeks, {
    phase: NFL_SEASON_PHASES.PRESEASON,
    now: '2026-08-13T03:59:59.000Z',
  });

  assert.equal(currentWeekId, 'pre-1');
});

test('preserves kickoff-based rollover for regular-season weeks', () => {
  const regularWeeks = [
    makeWeek('reg-1', NFL_SEASON_PHASES.REGULAR, ['2026-09-11T00:20:00.000Z']),
    makeWeek('reg-2', NFL_SEASON_PHASES.REGULAR, ['2026-09-18T00:15:00.000Z']),
  ];

  assert.equal(resolveStatisticsScoresCurrentWeekId(regularWeeks, {
    phase: NFL_SEASON_PHASES.REGULAR,
    now: '2026-09-17T16:00:00.000Z',
  }), 'reg-1');
});

test('maps the shared fantasy current week to fixture and ESPN Scores IDs', () => {
  const weeks = [
    { id: 'reg-1', week: 1 },
    { id: 'reg-3', week: 3 },
    { id: 'reg-4', week: 4 },
  ];

  assert.equal(resolveStatisticsScoresWeekId(weeks, 3), 'reg-3');
  assert.equal(resolveStatisticsScoresWeekId([{ id: '3' }], 3), '3');
  assert.equal(resolveStatisticsScoresWeekId(weeks, 2), null);
});

test('falls back to the first available week when no games have valid kickoff dates', () => {
  const weeks = [
    makeWeek('pre-1', NFL_SEASON_PHASES.PRESEASON, ['not-a-date']),
    makeWeek('pre-2', NFL_SEASON_PHASES.PRESEASON, []),
  ];

  assert.equal(resolveStatisticsScoresCurrentWeekId(weeks), 'pre-1');
});

test('a fantasy week sets the Scores week only during the NFL regular season', () => {
  const weeks = [1, 17, 18].map((week) => ({ ...makeWeek(`reg-${week}`, NFL_SEASON_PHASES.REGULAR, []), week }));
  assert.equal(resolveStatisticsScoresWeekId(weeks, 17, { season_type: 'regular' }), 'reg-17');
  assert.equal(resolveStatisticsScoresWeekId(weeks, 17, null), 'reg-17');
  // Scores hides every week after its current one, so a league that ended in
  // week 17 must not hide week 18.
  assert.equal(resolveStatisticsScoresWeekId(weeks, 17, { season_type: 'post', week: 1 }), null);
  assert.equal(resolveStatisticsScoresWeekId(weeks, 17, { season_type: 'off', week: 1 }), null);
});

test('each playoff round opens when the round before it is final', () => {
  const ids = ['reg-18', 'wc', 'div', 'conf', 'sb'];
  const kickoffs = ['2027-01-10T18:00:00Z', '2027-01-16T18:00:00Z', '2027-01-23T18:00:00Z', '2027-01-31T18:00:00Z', '2027-02-14T23:30:00Z'];
  const weeksWith = (finals) => ids.map((id, index) => ({
    id,
    phase: index ? 'postseason' : 'regular',
    games: [{ kickoff: kickoffs[index], status: index < finals ? 'final' : 'scheduled' }],
  }));
  ids.slice(1).forEach((id, index) => {
    // The day after the last game of the week before.
    const now = Date.parse(kickoffs[index]) + 24 * 60 * 60_000;
    assert.equal(resolveStatisticsScoresCurrentWeekId(weeksWith(index + 1), { phase: 'regular', now }), id);
    assert.equal(resolveStatisticsScoresCurrentWeekId(weeksWith(index), { phase: 'regular', now }), ids[index]);
  });
});
