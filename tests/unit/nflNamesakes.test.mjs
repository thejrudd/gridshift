// Teammates the gamebook can write the same way (`nflPlays/namesakes.js`).
import assert from 'node:assert/strict';
import test from 'node:test';

import { buildPlayEvents, buildStarterNameIndex } from '../../src/utils/livePlaysFeed.js';
import { collectWrittenPrefixes, readAppearance, readWrittenName } from '../../src/utils/nflPlays/namesakes.js';

const PLAYERS = {
  aj: { full_name: 'A.J. Terrell Jr.', position: 'CB', team: 'ATL' },
  avieon: { full_name: 'Avieon Terrell', position: 'DB', team: 'ATL' },
  daquan: { full_name: 'DaQuan Jones', position: 'DT', team: 'ATL' },
  marcus: { full_name: 'Marcus Jones', position: 'CB', team: 'ATL' },
  justin: { full_name: 'Justin Herbert', position: 'QB', team: 'CLE' },
  patrick: { full_name: 'Patrick Herbert', position: 'TE', team: 'CLE' },
};
const GAME = { id: 'g', visitor_team: { abbreviation: 'ATL' }, home_team: { abbreviation: 'CLE' }, date: '2026-12-13T18:00:00.000Z', status: 'Final', status_state: 'final' };

const run = (id, tackler) => ({
  id, type_slug: 'rush', team: { abbreviation: 'CLE' }, text: `Q.Judkins left end to CLV 41 for 5 yards (${tackler}).`,
  short_text: 'Quinshon Judkins 5 Yd Rush', stat_yardage: 5, scoring_play: false, period: 1, clock_display: '11:25',
  start_down: 1, start_distance: 10, end_down: 2, end_distance: 5,
});

// Tackles per player when only `starters` are in the matchup.
function tackles(tacklers, { starters = Object.keys(PLAYERS), players = PLAYERS, lines = null, game = GAME } = {}) {
  const rows = starters.map((id) => ({ id, player: PLAYERS[id] }));
  const events = buildPlayEvents(
    { g: tacklers.map((name, index) => run(`p${index}`, name)) },
    buildStarterNameIndex(rows, { players }), { idp_tkl: 1 },
    new Map(rows.map(({ id, player }) => [id, player.position])), new Map([['g', game]]),
    { appearanceOf: lines ? (id) => readAppearance(lines[id]) : null },
  );
  return events.reduce((sum, { playerId, stats }) => ({ ...sum, [playerId]: (sum[playerId] ?? 0) + stats.idp_tkl }), {});
}

test('a longer spelling in the same game gives the bare initial to the other teammate', () => {
  // W14 ATL at CLE writes both; A.J. had 9 tackles in the official line.
  assert.deepEqual(tackles(['A.Terrell', 'Av.Terrell', 'A.Terrell']), { aj: 2, avieon: 1 });
});

test('a bare initial with no evidence stays uncredited when both are indexed', () => {
  assert.deepEqual(tackles(['A.Terrell']), {});
});

test("the week's stat lines name the teammate who played, or who has the defensive stat", () => {
  assert.deepEqual(tackles(['A.Terrell'], { lines: { aj: { gp: 1, idp_tkl: 4 } } }), { aj: 1 });
  // Inactive players carry a line of ranks and team snaps.
  assert.deepEqual(tackles(['A.Terrell'], { lines: { aj: { gp: 1 }, avieon: { gms_active: 1, gp: 0, tm_def_snp: 60, pos_rank_ppr: 999 } } }), { aj: 1 });
  // W12 ATL at MIN: both took the field, only A.J. made a tackle.
  assert.deepEqual(tackles(['A.Terrell'], { lines: { aj: { gp: 1, idp_tkl: 5 }, avieon: { gp: 1, def_snp: 9 } } }), { aj: 1 });
  // Both have one: nobody is certain.
  assert.deepEqual(tackles(['A.Terrell'], { lines: { aj: { idp_tkl: 5 }, avieon: { idp_tkl: 2 } } }), {});
});

test('during a game a stat line that trails the play removes nobody', () => {
  const game = { ...GAME, status: '1st Quarter', status_state: 'in' };
  const lines = { aj: { gp: 1 }, avieon: { gp: 1, idp_tkl: 1 } };
  assert.deepEqual(tackles(['A.Terrell'], { starters: ['aj'], lines, game }), { aj: 1 });
  assert.deepEqual(tackles(['A.Terrell'], { lines, game }), {});
});

test("an opponent's longer spelling is not a teammate's", () => {
  // CLE's Avery is the one written "Av.Terrell" here, or may be.
  const players = { ...PLAYERS, avery: { full_name: 'Avery Terrell', position: 'WR', team: 'CLE' } };
  assert.deepEqual(tackles(['A.Terrell', 'Av.Terrell'], { starters: ['avieon'], players }), { avieon: 2 });
});

test("a starter does not take the plays of a namesake who is not in the matchup", () => {
  assert.deepEqual(tackles(['A.Terrell', 'Av.Terrell'], { starters: ['avieon'] }), { avieon: 1 });
  assert.deepEqual(tackles(['A.Terrell'], { starters: ['avieon'], lines: { aj: { idp_tkl: 5 } } }), {});
  // Without evidence against him he keeps the play, as before.
  assert.deepEqual(tackles(['A.Terrell'], { starters: ['aj'] }), { aj: 1 });
});

test('a teammate with the same surname and another initial keeps his own plays', () => {
  // "M.Jones" once fell back to the only Jones in the matchup.
  assert.deepEqual(tackles(['M.Jones', 'D.Jones'], { starters: ['daquan'] }), { daquan: 1 });
  // A legal first name nobody on the team has still finds its one owner.
  assert.deepEqual(tackles(['T.Jones'], { starters: ['daquan'], players: { daquan: PLAYERS.daquan } }), { daquan: 1 });
});

test("a full name never falls back to a teammate who shares the surname", () => {
  const rows = [{ id: 'patrick', player: PLAYERS.patrick }];
  const events = buildPlayEvents(
    { g: [{ ...run('pass', 'A.Terrell'), type_slug: 'pass-incompletion', text: '(Shotgun) J.Herbert pass incomplete deep left to K.Allen.', short_text: 'Justin Herbert Incomplete Pass, Intended For Keenan Allen', stat_yardage: 0 }] },
    buildStarterNameIndex(rows, { players: PLAYERS }), { pass_att: 1, rec: 1, rush_att: 1 },
    new Map([['patrick', 'TE']]), new Map([['g', GAME]]),
  );
  assert.deepEqual(events, []);
});

test('written names split into a prefix and a surname', () => {
  assert.deepEqual(readWrittenName('Av.Terrell'), { prefix: 'av', rest: 'terrell' });
  assert.deepEqual(readWrittenName('A.St. Brown'), { prefix: 'a', rest: 'stbrown' });
  assert.equal(readWrittenName('C.J. Stroud'), null);
  assert.equal(readWrittenName('Bijan Robinson'), null);
  assert.deepEqual(collectWrittenPrefixes(['Bi.Robinson up the middle (A.Terrell; Br.Robinson)']), new Map([['robinson', new Set(['bi', 'br'])]]));
});
