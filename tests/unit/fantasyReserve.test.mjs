import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getEmptyReserveSlotCount,
  getReservePlayerIds,
  getReserveSlotCount,
  getReserveSlotSummary,
  getTaxiPlayerIds,
  splitMatchupReserve,
} from '../../src/utils/fantasyReserve.js';

test('reserve capacity is separate from starting positions and tolerates missing settings', () => {
  assert.equal(getReserveSlotCount({ settings: { reserve_slots: 2 } }), 2);
  assert.equal(getReserveSlotCount({ settings: { reserve_slots: 0 } }), 0);
  assert.equal(getReserveSlotCount({ roster_positions: ['QB', 'BN'] }), 0);
});

test('reserve slot summary tracks filled, empty, and over-capacity IR slots', () => {
  const league = { settings: { reserve_slots: 2 } };
  assert.deepEqual(getReserveSlotSummary(league, { reserve: [] }), {
    capacity: 2,
    slotCount: 2,
    reserveIds: [],
    emptySlotCount: 2,
  });
  assert.deepEqual(getReserveSlotSummary(league, { reserve: ['101', '0', '101'] }), {
    capacity: 2,
    slotCount: 2,
    reserveIds: ['101'],
    emptySlotCount: 1,
  });
  assert.deepEqual(getReserveSlotSummary(league, { reserve: ['101', '102', '103'] }), {
    capacity: 2,
    slotCount: 3,
    reserveIds: ['101', '102', '103'],
    emptySlotCount: 0,
  });
  assert.equal(getEmptyReserveSlotCount(league, 1), 1);
  assert.equal(getEmptyReserveSlotCount(league, 3), 0);
  assert.deepEqual(getReservePlayerIds({ reserve: [' 42 ', '0', '', null] }), ['42']);
  assert.deepEqual(getTaxiPlayerIds({ taxi: ['77', '77', '0'] }), ['77']);
});

test('current reserve and taxi players are unique, outside the bench and never duplicate starters', () => {
  const roster = { players: ['1', '2', '3', '3', '5'], reserve: ['3', '4', '4', '1'], taxi: ['5', '3'] };
  const matchup = { starters: ['1'], players: ['1', '2', '3', '3', '5'] };
  assert.deepEqual(splitMatchupReserve({ roster, matchup, useRosterReserve: true }), {
    bench: ['2'],
    reserve: ['3', '4'],
    taxi: ['5'],
  });
  assert.deepEqual(splitMatchupReserve({ roster, matchup, useRosterReserve: false }), {
    bench: ['2', '3', '5'],
    reserve: [],
    taxi: [],
  });
  assert.deepEqual(splitMatchupReserve({ roster, matchup: null, useRosterReserve: true }), {
    bench: [],
    reserve: [],
    taxi: [],
  });
});
