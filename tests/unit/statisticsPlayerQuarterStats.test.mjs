import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeBdlScorePlay } from '../../src/utils/balldontlieNflScoreboard.js';
import { buildPlayerQuarterStats } from '../../src/utils/statisticsPlayerQuarterStats.js';

// Synthetic BALLDONTLIE rows, LA (home) against SF (away), SF on defense.
const GAME = { id: 'bdl-q', away: { id: 'SF' }, home: { id: 'LA' } };
const RAW_PLAYS = [
  // Q1: a lone tackle (solo) and a shared one (assisted).
  { id: 1, type_slug: 'rush', team: { abbreviation: 'LA' }, period: 1, clock_display: '14:00', stat_yardage: 4, short_text: 'Kyren Williams 4 Yd Rush', text: 'K.Williams up the middle to LA 29 for 4 yards (J.Brown).' },
  { id: 2, type_slug: 'rush', team: { abbreviation: 'LA' }, period: 1, clock_display: '13:00', stat_yardage: 3, short_text: 'Kyren Williams 3 Yd Rush', text: 'K.Williams left end to LA 32 for 3 yards (J.Brown; F.Warner).' },
  // Q2: a solo stop behind the line, a pass defended, and a shared sack.
  { id: 3, type_slug: 'rush', team: { abbreviation: 'LA' }, period: 2, clock_display: '10:00', stat_yardage: -2, short_text: 'Kyren Williams -2 Yd Rush', text: 'K.Williams right end to LA 30 for -2 yards (J.Brown).' },
  { id: 4, type_slug: 'pass-incompletion', team: { abbreviation: 'LA' }, period: 2, clock_display: '9:00', stat_yardage: 0, short_text: 'Matthew Stafford pass incomplete', text: 'M.Stafford pass incomplete deep left to P.Nacua (J.Brown).' },
  { id: 5, type_slug: 'sack', team: { abbreviation: 'LA' }, period: 2, clock_display: '8:00', stat_yardage: -7, short_text: 'Matthew Stafford sacked', text: 'M.Stafford sacked at LA 20 for -7 yards (N.Bosa; F.Warner).' },
];
const PLAYERS = [
  ['Ji\'Ayir', 'Brown', 'SF'], ['Fred', 'Warner', 'SF'], ['Nick', 'Bosa', 'SF'],
  ['Kyren', 'Williams', 'LA'], ['Matthew', 'Stafford', 'LA'], ['Puka', 'Nacua', 'LA'],
].map(([first, last, team]) => ({ player: { first_name: first, last_name: last }, team: { abbreviation: team } }));

function defenseSplit() {
  const plays = RAW_PLAYS.map((raw) => normalizeBdlScorePlay(raw, GAME));
  const split = buildPlayerQuarterStats({ plays, players: PLAYERS, homeTeam: 'LA', awayTeam: 'SF', quarterLabels: ['1', '2', '3', '4'] });
  const rows = (key) => Object.fromEntries(split.byPlayer[key].defense.periods.map((period) => [period.label, period.values]));
  return rows;
}

// Columns: TOT, SOLO, SACK, TFL, PD.
test('defense quarter rows credit solo tackles, tackles for loss, and passes defended', () => {
  const rows = defenseSplit();
  assert.deepEqual(rows('SF:jiayirbrown').Q1, ['2', '1', '0.0', '0', '0']);
  assert.deepEqual(rows('SF:jiayirbrown').Q2, ['1', '1', '0.0', '1', '1']);
});

test('a shared sack is half a sack and an assisted tackle for each defender', () => {
  const rows = defenseSplit();
  assert.deepEqual(rows('SF:nickbosa').Q2, ['1', '0', '0.5', '0', '0']);
  assert.deepEqual(rows('SF:fredwarner').Q1, ['1', '0', '0.0', '0', '0']);
  assert.deepEqual(rows('SF:fredwarner').Q2, ['1', '0', '0.5', '0', '0']);
});

test('a quarter with no credit for the player stays a dash in every column', () => {
  const rows = defenseSplit();
  assert.deepEqual(rows('SF:jiayirbrown').Q3, ['—', '—', '—', '—', '—']);
  assert.deepEqual(rows('SF:nickbosa').Q1, ['—', '—', '—', '—', '—']);
});

function splitFor(rawPlays, players = PLAYERS) {
  const plays = rawPlays.map((raw) => normalizeBdlScorePlay(raw, GAME));
  const split = buildPlayerQuarterStats({ plays, players, homeTeam: 'LA', awayTeam: 'SF', quarterLabels: ['1', '2', '3', '4'] });
  return (key) => {
    const defense = split.byPlayer[key]?.defense;
    return defense ? Object.fromEntries(defense.periods.map((period) => [period.label, period.values])) : null;
  };
}

test('a lone sack is a solo tackle, a full sack, and a tackle for loss', () => {
  const rows = splitFor([
    { id: 11, type_slug: 'sack', team: { abbreviation: 'LA' }, period: 3, clock_display: '6:00', stat_yardage: -8, short_text: 'Matthew Stafford sacked', text: 'M.Stafford sacked at LA 22 for -8 yards (N.Bosa).' },
  ]);
  assert.deepEqual(rows('SF:nickbosa').Q3, ['1', '1', '1.0', '1', '0']);
});

test('an interception return tackler is credited to the team that threw', () => {
  const rows = splitFor([
    { id: 12, type_slug: 'pass-interception-return', team: { abbreviation: 'SF' }, period: 1, clock_display: '5:00', stat_yardage: 6, short_text: 'Fred Warner 6 Yd Interception Return', text: 'M.Stafford pass short middle intended for P.Nacua INTERCEPTED by F.Warner at LA 40. F.Warner to LA 34 for 6 yards (P.Nacua).' },
  ]);
  assert.deepEqual(rows('LAR:pukanacua').Q1, ['1', '1', '0.0', '0', '0']);
  // The interception is the defender's pass defended, never a tackle.
  assert.deepEqual(rows('SF:fredwarner').Q1, ['0', '0', '0.0', '0', '1']);
});

test('a punt coverage tackle counts toward the coverage player\'s tackles', () => {
  const rows = splitFor([
    { id: 13, type_slug: 'punt', team: { abbreviation: 'SF' }, period: 2, clock_display: '3:00', stat_yardage: 8, short_text: 'Ethan Evans 48 Yd Punt', text: 'E.Evans punts 48 yards to SF 20, Center-A.Ellis. D.Pettis to SF 28 for 8 yards (J.Brown).' },
  ], [...PLAYERS, { player: { first_name: 'Ethan', last_name: 'Evans' }, team: { abbreviation: 'LA' } }, { player: { first_name: 'Dante', last_name: 'Pettis' }, team: { abbreviation: 'SF' } }, { player: { first_name: 'Jordan', last_name: 'Brown' }, team: { abbreviation: 'LA' } }]);
  assert.deepEqual(rows('LAR:jordanbrown').Q2, ['1', '1', '0.0', '0', '0']);
  assert.equal(rows('SF:jiayirbrown'), null);
});

test('a play a penalty erased credits no defender', () => {
  const rows = splitFor([
    { id: 14, type_slug: 'rush', team: { abbreviation: 'LA' }, period: 1, clock_display: '12:00', stat_yardage: 0, short_text: 'Kyren Williams 5 Yd Rush', text: 'K.Williams up the middle to LA 35 for 5 yards (J.Brown). No Play.' },
  ]);
  assert.equal(rows('SF:jiayirbrown'), null);
});
