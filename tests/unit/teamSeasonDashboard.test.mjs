import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStandings, buildTeamGame, buildTeamRanks, scoringParts, upcomingGames } from '../../src/utils/teamSeason/teamSeasonModel.js';
import {
  depthIndex,
  depthStanding,
  fantasyScoring,
  linePoints,
  nameKey,
  quarterPoints,
  roleOf,
  scoringBreakdown,
  scoringPartsOf,
  seasonTotals,
} from '../../src/utils/teamSeason/teamDashboardModel.js';
import { createTeamSeasonService } from '../../server/teamSeasonHandlers.js';

const team = (abbreviation, conference, division) => ({ abbreviation, conference, division, name: abbreviation, full_name: `${abbreviation} Team` });
const SEA = team('SEA', 'NFC', 'WEST');
const SF = team('SF', 'NFC', 'WEST');
const KC = team('KC', 'AFC', 'WEST');

const GAMES = [
  { id: 1, week: 1, date: '2026-09-10T00:00:00Z', status: 'Final', home_team: SEA, visitor_team: SF, home_team_score: 17, visitor_team_score: 10, home_team_q1: 7, home_team_q2: 0, home_team_q3: 3, home_team_q4: 7, visitor_team_q1: 0, visitor_team_q2: 10, visitor_team_q3: 0, visitor_team_q4: 0 },
  { id: 2, week: 2, date: '2026-09-17T00:00:00Z', status: 'Final/OT', home_team: KC, visitor_team: SEA, home_team_score: 23, visitor_team_score: 20, home_team_ot: 3, visitor_team_ot: 0 },
  { id: 3, week: 3, date: '2026-09-24T00:00:00Z', status: 'Final', home_team: SF, visitor_team: KC, home_team_score: 30, visitor_team_score: 3 },
  { id: 4, week: 4, date: '2026-10-01T00:00:00Z', status: 'Scheduled', home_team: SEA, visitor_team: KC, venue: 'Lumen Field' },
];

test('standings count records, points, and division games', () => {
  const { standings, teams } = buildStandings(GAMES);
  const sea = standings.find((row) => row.t === 'SEA');
  assert.deepEqual([sea.w, sea.l, sea.pf, sea.pa, sea.dw, sea.dl], [1, 1, 37, 33, 1, 0]);
  assert.equal(teams.SEA.div, 'WEST');
  assert.equal(standings.length, 3);
});

test('upcoming games list only the team’s unplayed games', () => {
  const upcoming = upcomingGames(GAMES, 'SEA');
  assert.equal(upcoming.length, 1);
  assert.deepEqual([upcoming[0].opp, upcoming[0].home, upcoming[0].venue], ['KC', true, 'Lumen Field']);
});

test('team ranks pair both sides of each game and share tied ranks', () => {
  const rows = [
    { game: { id: 1 }, team: SEA, total_yards: 350, turnovers: 0, sacks: 1, total_offensive_plays: 60 },
    { game: { id: 1 }, team: SF, total_yards: 250, turnovers: 2, sacks: 3, total_offensive_plays: 55 },
    { game: { id: 3 }, team: SF, total_yards: 400, turnovers: 0, sacks: 0, total_offensive_plays: 65 },
    { game: { id: 3 }, team: KC, total_yards: 200, turnovers: 1, sacks: 2, total_offensive_plays: 50 },
    { game: { id: 2 }, team: KC, total_yards: 300 }, // missing its pair: skipped
  ];
  const { ranks, leagueGames } = buildTeamRanks(GAMES, rows);
  assert.equal(leagueGames, 2);
  const yards = ranks.find((rank) => rank.key === 'yds');
  assert.deepEqual(yards.vals.map((entry) => entry.t), ['SEA', 'SF', 'KC']);
  const allowed = ranks.find((rank) => rank.key === 'ydsA');
  assert.equal(allowed.vals[0].t, 'SEA', 'fewest yards allowed ranks first');
  const takeaways = ranks.find((rank) => rank.key === 'tod');
  assert.equal(takeaways.vals.find((entry) => entry.t === 'SEA').v, 2);
});

const DETAIL = {
  game: GAMES[0],
  playerStats: [
    { player: { id: 10, first_name: 'Sam', last_name: 'Darnold', position_abbreviation: 'QB', jersey_number: '14' }, team: SEA, passing_attempts: 30, passing_completions: 20, passing_yards: 250, passing_touchdowns: 2 },
    { player: { id: 20, first_name: 'Brock', last_name: 'Purdy', position_abbreviation: 'QB' }, team: SF, passing_attempts: 25 },
  ],
  teamStats: [{ team: SEA, total_yards: 350 }, { team: SF, total_yards: 250 }],
  plays: [
    { period: 1, clock_display: '15:00', type_slug: 'kickoff', text: 'kicks off', team: SF },
    { period: 1, clock_display: '14:50', type_slug: 'rush', text: 'K.Walker up the middle to SEA 30 for 5 yards.', team: SEA, start_down: 1, home_score: 0, away_score: 0 },
    { period: 1, clock_display: '12:00', type_slug: 'passing-touchdown', text: 'S.Darnold pass short right to J.Smith-Njigba for 20 yards, TOUCHDOWN. J.Myers extra point is GOOD, Center-C.Stoll.', team: SEA, scoring_play: true, home_score: 7, away_score: 0 },
    { period: 1, clock_display: '11:55', type_slug: 'kickoff', text: 'kicks off', team: SEA },
    { period: 1, clock_display: '11:50', type_slug: 'rush', text: 'C.McCaffrey left end to SF 30 for 4 yards.', team: SF, start_down: 1, home_score: 7, away_score: 0 },
    // BALLDONTLIE names the team that ends up with the ball on a kick; the shared rule flips it back to the punting offense.
    { period: 1, clock_display: '10:00', type_slug: 'punt', text: 'M.Wishnowsky punts 50 yards.', team: SEA, start_down: 4, home_score: 7, away_score: 0 },
  ],
};

test('a team game carries its box lines, quarter scores, drives, and scoring plays', () => {
  const game = buildTeamGame(DETAIL, 'SEA');
  assert.equal(game.opp, 'SF');
  assert.deepEqual([game.pf, game.pa], [17, 10]);
  assert.deepEqual(game.qf, [7, 0, 3, 7, 0]);
  assert.equal(game.lines.length, 1, 'only this team’s players');
  assert.equal(game.lines[0].n, 'Sam Darnold');
  assert.equal(game.ts.me.total_yards, 350);
  assert.deepEqual(game.drives.map((drive) => [drive.tm, drive.r]), [['me', 'Touchdown'], ['opp', 'Punt']]);
  assert.deepEqual(game.scoring, [{ side: 'me', type: 'Passing TD', pts: 7, q: 1, playPts: 6, try: 'Extra point', tryGood: true, tryPts: 1 }]);
  assert.equal(buildTeamGame(DETAIL, 'KC'), null);
});

test('scoring parts split each touchdown from the try that followed', () => {
  assert.deepEqual(scoringParts('Rushing TD', 'TOUCHDOWN. B.Aubrey extra point is No Good, Center-T.Sieg.', 6), { playPts: 6, try: 'Extra point', tryGood: false, tryPts: 0 });
  assert.deepEqual(scoringParts('Passing TD', 'TOUCHDOWN. TWO-POINT CONVERSION ATTEMPT. G.Smith pass to S.Shepard is complete. ATTEMPT SUCCEEDS.', 8), { playPts: 6, try: 'Two-point conversion', tryGood: true, tryPts: 2 });
  assert.deepEqual(scoringParts('Passing TD', 'TOUCHDOWN. TWO-POINT CONVERSION ATTEMPT. T.Shough pass to B.Lance is incomplete. ATTEMPT FAILS.', 6), { playPts: 6, try: 'Two-point conversion', tryGood: false, tryPts: 0 });
  assert.deepEqual(scoringParts('Field goal', 'J.Bates 54 yard field goal is GOOD.', 3), { playPts: 3, try: null, tryGood: null, tryPts: 0 });
  assert.deepEqual(scoringParts('Safety', 'Sacked in the end zone, SAFETY.', 2), { playPts: 2, try: null, tryGood: null, tryPts: 0 });
});

test('overtime is flagged from the team’s overtime score', () => {
  const game = buildTeamGame({ game: GAMES[1], plays: [], playerStats: [], teamStats: [] }, 'SEA');
  assert.equal(game.ot, true);
  assert.equal(game.home, false);
});

const UNITS = [
  { name: '3WR 1TE', slots: [{ key: 'qb', abbr: 'QB', name: 'Quarterback', athletes: [{ id: 'e1', name: 'Sam Darnold' }, { id: 'e2', name: 'Drew Lock' }] }, { key: 'wr2', abbr: 'WR2', name: 'Wide Receiver', athletes: [{ id: 'e3', name: 'Rashid Shaheed' }] }] },
  { name: 'Base 3-4 D', slots: [{ key: 'slb', abbr: 'SLB', name: 'Strongside Linebacker', athletes: [{ id: 'e4', name: 'Uchenna Nwosu' }, { id: 'e5', name: 'Derick Hall' }] }] },
];

test('depth roles and standings label starters and backups with who is ahead', () => {
  const index = depthIndex(UNITS);
  assert.equal(roleOf('WR', index.e3), 'WR');
  assert.equal(roleOf('LB', index.e5), 'EDGE', 'a strongside linebacker slot is an edge rusher');
  assert.equal(roleOf('LS', []), null);
  const slotAthletes = (slot) => UNITS.flatMap((unit) => unit.slots).find((entry) => entry.key === slot.k)?.athletes;
  assert.deepEqual(depthStanding(index.e1, 'QB', slotAthletes), { backup: false, slot: index.e1[0], text: 'Starter at QB' });
  const hall = depthStanding(index.e5, 'EDGE', slotAthletes);
  assert.equal(hall.backup, true);
  assert.equal(hall.text, '2nd at SLB, behind Nwosu');
  assert.equal(depthStanding([], 'S').text, 'Not on the depth chart');
});

test('fantasy presets score kickers by kicks; league scoring leaves them out', () => {
  const preset = fantasyScoring('half');
  const receiver = { receptions: 4, receiving_yards: 50, receiving_targets: 6 };
  assert.equal(linePoints(receiver, 'WR', preset), 4 * 0.5 + 5);
  assert.equal(linePoints({ field_goals_made: 2, field_goal_attempts: 2, extra_points_made: 3 }, 'PK', preset), 9);
  const league = fantasyScoring('league', { ...preset.scoring, rec: 1 });
  assert.equal(linePoints({ field_goals_made: 2, field_goal_attempts: 2 }, 'K', league), null);
  assert.equal(linePoints({ total_tackles: 5 }, 'LB', preset), null, 'defenders have no fantasy line');
});

test('season totals sum box lines and keep longs as maxima', () => {
  const games = [
    { lines: [{ id: 1, n: 'A', pos: 'RB', rushing_attempts: 10, rushing_yards: 40, long_rushing: 12 }] },
    { lines: [{ id: 1, n: 'A', pos: 'RB', rushing_attempts: 5, rushing_yards: 60, long_rushing: 30 }] },
  ];
  const [entry] = seasonTotals(games, fantasyScoring('std'));
  assert.deepEqual([entry.gp, entry.rushing_yards, entry.long_rushing, entry.fp], [2, 100, 30, 10]);
  assert.equal(nameKey('James Cook III'), nameKey('James Cook'));
});

test('the team route validates its query before any provider call', async () => {
  const service = createTeamSeasonService({ gateway: null });
  await assert.rejects(service.season({ season: 2019, team: 'SEA' }), /season/);
  await assert.rejects(service.season({ season: 2026, team: 'SEATTLE' }), /team/);
});

test('a 4-3 depth chart puts its ends on the edge and its linebackers off the ball', () => {
  const index = depthIndex([
    { name: 'Base 4-3 D', slots: [
      { key: 'rde', abbr: 'RDE', name: 'Right Defensive End', athletes: [{ id: 'd1', name: 'Edge One' }] },
      { key: 'ldt', abbr: 'LDT', name: 'Left Defensive Tackle', athletes: [{ id: 'd2', name: 'Tackle One' }] },
      { key: 'slb', abbr: 'SLB', name: 'Strongside Linebacker', athletes: [{ id: 'd3', name: 'Backer One' }] },
    ] },
  ]);
  assert.equal(roleOf('DE', index.d1), 'EDGE');
  assert.equal(roleOf('DT', index.d2), 'DL');
  assert.equal(roleOf('LB', index.d3), 'LB', 'a 4-3 strongside linebacker is not an edge rusher');
  assert.equal(roleOf('DE', []), 'EDGE', 'without a depth chart a listed end is the edge rusher');
  assert.equal(roleOf('PK', []), 'K');
});

test('the depth chart reads the core API first and splits its receiver slots', async () => {
  const ref = (slot, rank, id) => ({ slot, rank, athlete: { $ref: `http://sports.core.api.espn.com/v2/athletes/${id}?lang=en` } });
  const urls = [];
  const service = createTeamSeasonService({ gateway: null, fetcher: async (url) => {
    urls.push(url);
    return { ok: true, json: async () => ({ items: [{ id: '21', name: '3WR 1TE', positions: {
      wr: { position: { abbreviation: 'WR' }, athletes: [ref(5, 1, 30), ref(1, 2, 11), ref(1, 1, 10), ref(3, 1, 20)] },
      qb: { position: { abbreviation: 'QB', displayName: 'Quarterback' }, athletes: [ref(1, 1, 1)] },
    } }] }) };
  } });
  await assert.rejects(service.depthChart({ team: 'k c' }), /team/);
  await assert.rejects(service.depthChart({ team: 'xyz' }), /team/);
  const first = await service.depthChart({ team: 'WSH' });
  assert.deepEqual(await service.depthChart({ team: 'wsh' }), first);
  assert.equal(urls.length, 1);
  assert.match(urls[0], /sports\.core\.api\.espn\.com.*\/teams\/28\/depthcharts/);
  const ids = Object.entries(first.depthchart[0].positions).map(([key, slot]) => [key, slot.athletes.map(({ id }) => id)]);
  assert.deepEqual(ids, [['wr1', ['10', '11']], ['wr2', ['20']], ['wr3', ['30']], ['qb', ['1']]]);
});

test('the depth chart falls back to the site host, then to the last good chart, and never keeps an empty one', async () => {
  let time = Date.parse('2027-01-01T17:00:00Z');
  let site = null;
  const service = createTeamSeasonService({ gateway: null, now: () => time, fetcher: async (url) => {
    if (url.includes('sports.core')) throw new Error('timed out');
    return site ? { ok: true, json: async () => ({ depthchart: site }) } : { ok: false, status: 403 };
  } });
  await assert.rejects(service.depthChart({ team: 'KC' }), { statusCode: 502 });
  site = [];
  await assert.rejects(service.depthChart({ team: 'KC' }), { statusCode: 502 });
  site = [{ name: 'Base 4-3 D', positions: {} }];
  assert.equal((await service.depthChart({ team: 'KC' })).depthchart[0].name, 'Base 4-3 D');
  site = null;
  time += 2 * 60 * 60_000;
  assert.equal((await service.depthChart({ team: 'KC' })).depthchart[0].name, 'Base 4-3 D');
});

test('the scoring breakdown splits tries from touchdowns and filters by quarter and type', () => {
  const games = [{ scoring: [
    { side: 'me', type: 'Passing TD', pts: 7, q: 1, playPts: 6, try: 'Extra point', tryGood: true, tryPts: 1 },
    { side: 'me', type: 'Rushing TD', pts: 6, q: 2, playPts: 6, try: 'Two-point conversion', tryGood: false, tryPts: 0 },
    { side: 'me', type: 'Field goal', pts: 3, q: 2, playPts: 3, try: null, tryGood: null, tryPts: 0 },
    { side: 'opp', type: 'Safety', pts: 2, q: 5, playPts: 2, try: null, tryGood: null, tryPts: 0 },
  ] }];
  const parts = scoringPartsOf(games);
  const season = scoringBreakdown(parts);
  assert.deepEqual(season.map((row) => [row.type, row.pts]), [['Passing TD', 6], ['Rushing TD', 6], ['Field goal', 3], ['Extra point', 1], ['Two-point conversion', 0], ['Defensive scores', 0]]);
  assert.deepEqual([season[4].made, season[4].attempts], [0, 1]);
  assert.deepEqual(scoringBreakdown(parts, 'Q2').map((row) => [row.type, row.pts]), [['Rushing TD', 6], ['Field goal', 3], ['Extra point', 0], ['Two-point conversion', 0], ['Defensive scores', 0]]);
  assert.deepEqual(quarterPoints(parts).map((row) => [row.q, row.f, row.a]), [['Q1', 7, 0], ['Q2', 9, 0], ['Q3', 0, 0], ['Q4', 0, 0], ['OT', 0, 2]]);
  assert.deepEqual(quarterPoints(parts, 'Defensive scores').map((row) => row.a), [0, 0, 0, 0, 2]);
  // A game cached before tries were read keeps its whole score on the play.
  assert.equal(scoringBreakdown(scoringPartsOf([{ scoring: [{ side: 'me', type: 'Passing TD', pts: 7, q: 1 }] }]))[0].pts, 7);
});
