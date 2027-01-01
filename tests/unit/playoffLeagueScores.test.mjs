import { resetBrowserEspnPause } from '../../src/api/statisticsScoresApi.js';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { getPlayoffScoresDelay } from '../../src/hooks/usePlayoffScores.js';
import { getPlayoffTeamStatus } from '../../src/components/companion/playoffLeague/playoffLeagueViews.js';
import { buildPlayoffTeams } from '../../src/utils/playoffLeague/playoffLeagueModel.js';
import {
  buildPlayoffScoreboard,
  buildRoundGames,
  formatPlayoffPoints,
  getChoppedCut,
  getPlayerGame,
  needsEstimatedScores,
} from '../../src/utils/playoffLeague/playoffLeagueScores.js';
import { fetchPlayoffRoundGames, getPlayoffRoundFromCalendar, normalizeSleeperPlayoffSchedule } from '../../src/utils/playoffLeague/playoffRoundGames.js';

const league = (size, format = 2) => ({
  league_id: '1000000000000000001', season: '2026', season_type: 'post', total_rosters: size,
  settings: { type: 0, playoff_format: format }, roster_positions: ['QB', 'BN'],
  scoring_settings: { pass_td: 4 },
});
const game = (away, home, status = 'final', awayScore = 10, homeScore = 20) => ({
  away: { id: away }, home: { id: home }, status, awayScore, homeScore, kickoff: '2027-01-16T21:30Z', statusLabel: 'x',
});
const WILD_CARD = [['A1', 'H1'], ['A2', 'H2'], ['A3', 'H3'], ['A4', 'H4'], ['A5', 'H5'], ['WSH', 'H6']];
const wildCard = (status) => WILD_CARD.map(([away, home]) => game(away, home, status));
const makeTeams = (size, chopped = {}) => buildPlayoffTeams({
  league: league(size),
  userId: 'u1',
  rosters: Array.from({ length: size }, (_, index) => ({
    roster_id: index + 1, owner_id: `u${index + 1}`, players: [`p${index + 1}`], starters: [`p${index + 1}`],
    settings: { eliminated: chopped[index + 1] ?? null },
  })),
  users: [],
});
const makePlayers = (size) => Object.fromEntries(Array.from({ length: size }, (_, index) => [`p${index + 1}`, { position: 'QB', team: 'H1' }]));
const makeRows = (points) => points.map((value, index) => ({
  roster_id: index + 1, points: value, starters: [`p${index + 1}`], players: [`p${index + 1}`], players_points: { [`p${index + 1}`]: value },
}));
const scoreboard = ({ points, status = 'live', chopped, size = points.length, format = 2, round = 1, games, rows, stats = {}, sortBy }) => buildPlayoffScoreboard({
  league: league(size, format),
  teams: makeTeams(points.length, chopped),
  players: makePlayers(points.length),
  data: { games: games ?? { 1: wildCard(status) }, rows: rows ?? { 1: makeRows(points) }, stats },
  round,
  sortBy,
});
const TWELVE = [120, 110, 100, 95, 90, 85, 80, 75, 70, 60, 50, 40];
const states = (board) => board.rows.map((row) => row.state);

describe('Chopped cut', () => {
  test('every league size ends with one champion', () => {
    for (let size = 5; size <= 12; size += 1) {
      assert.equal([1, 2, 3, 4].reduce((sum, round) => sum + getChoppedCut(size, round), 0), size - 1, `size ${size}`);
    }
    assert.equal(getChoppedCut(14, 1), null);
  });

  test('uses the last safe score as the line during a round', () => {
    const board = scoreboard({ points: TWELVE });
    assert.equal(board.line.score, 75);
    assert.equal(board.dividerIndex, 8);
    assert.deepEqual(states(board), [...Array(8).fill('safe'), ...Array(4).fill('danger')]);
    assert.equal(board.rows[8].margin, -5);
    assert.equal(getPlayoffTeamStatus(board.mine, board), '45.0 above the cut');
  });

  test('marks every team tied at the line', () => {
    const points = [...TWELVE];
    points[8] = 75;
    const board = scoreboard({ points, status: 'final' });
    assert.deepEqual(states(board).slice(6, 10), ['safe', 'tied', 'tied', 'pending']);
    assert.equal(board.rows[7].rank, board.rows[8].rank);
  });

  test('has no line before scores, or for an unlisted size', () => {
    assert.equal(scoreboard({ points: TWELVE.map(() => 0), status: 'scheduled' }).line, null);
    assert.equal(scoreboard({ points: TWELVE.map(() => 0) }).line, null);
    assert.equal(scoreboard({ points: [...TWELVE, 30, 20] }).line, null);
    assert.equal(scoreboard({ points: TWELVE, size: 11 }).line, null);
  });

  test('never says chopped until Sleeper does', () => {
    assert.deepEqual(states(scoreboard({ points: TWELVE, status: 'final' })).slice(-4), Array(4).fill('pending'));
    // Sleeper's choice wins over the score order.
    const board = scoreboard({ points: TWELVE, status: 'final', chopped: { 8: 1, 10: 1, 11: 1, 12: 1 } });
    assert.equal(board.line, null);
    assert.equal(board.teamsLeft, 8);
    assert.deepEqual(board.rows.slice(-4).map((row) => row.team.rosterId), ['8', '10', '11', '12']);
    assert.equal(board.rows[7].state, 'through');
    assert.equal(board.dividerIndex, 8);
  });

  test('carries chopped teams into the next round, with or without Sleeper marks', () => {
    const next = { games: { 1: wildCard('final'), 2: [game('H1', 'H2', 'live')] }, rows: { 1: makeRows(TWELVE), 2: makeRows([10, 20, 30, 40, 50, 60, 70, 80, 0, 0, 0, 0]) } };
    for (const chopped of [undefined, { 9: 1, 10: 1, 11: 1, 12: 1 }]) {
      const board = scoreboard({ points: TWELVE, round: 2, chopped, ...next });
      assert.equal(board.rows.length, 8);
      assert.equal(board.line.score, 50);
      assert.deepEqual(board.earlier.map((row) => [row.team.rosterId, row.choppedRound, row.points]), [['9', 1, 70], ['10', 1, 60], ['11', 1, 50], ['12', 1, 40]]);
      assert.equal(board.earlier[0].pending, !chopped);
    }
  });

  test('an unclear earlier round removes the next line instead of guessing', () => {
    const tied = [...TWELVE];
    tied[8] = 75;
    const board = scoreboard({
      points: tied, round: 2,
      games: { 1: wildCard('final'), 2: [game('H1', 'H2', 'live')] },
      rows: { 1: makeRows(tied), 2: makeRows(TWELVE) },
    });
    assert.equal(board.line, null);
    assert.equal(board.earlier.length, 0);
  });

  test('the last chop leaves a champion', () => {
    const rows = makeRows([90, 80, 70, 60, 50]);
    const board = scoreboard({
      points: [90, 80, 70, 60, 50], round: 4, chopped: { 5: 1, 4: 2, 3: 3, 2: 4 },
      games: { 1: wildCard('final') }, rows: { 1: rows, 2: rows, 3: rows, 4: rows },
    });
    assert.deepEqual(states(board), ['champion', 'chopped']);
    assert.equal(board.earlier.length, 3);
  });
});

describe('Playoff Points', () => {
  const data = {
    points: [50, 40, 60], format: 1, round: 2,
    games: { 1: wildCard('final'), 2: [game('H1', 'H2', 'live')] },
    rows: { 1: makeRows([50, 40, 60]), 2: makeRows([10.5, 45, 0]) },
  };

  test('ranks by total, and by round on request', () => {
    const total = scoreboard(data);
    assert.deepEqual(total.rows.map((row) => [row.team.rosterId, row.total]), [['2', 85], ['1', 60.5], ['3', 60]]);
    assert.equal(getPlayoffTeamStatus(total.mine, total), '24.5 behind 1st');
    assert.deepEqual(scoreboard({ ...data, sortBy: 'round' }).rows.map((row) => row.team.rosterId), ['2', '1', '3']);
    assert.equal(total.line, null);
  });

  test('a missing earlier round leaves the total unknown', () => {
    const board = scoreboard({ ...data, rows: { 2: data.rows[2] } });
    assert.equal(board.rows[0].total, null);
    assert.equal(board.rows[0].totalRank, null);
  });
});

describe('estimated scores', () => {
  const live = buildRoundGames({ 1: wildCard('live') }, 1);

  test('asks for stats only when a started round has no usable scores', () => {
    assert.equal(needsEstimatedScores([], live), true);
    assert.equal(needsEstimatedScores(makeRows([0, 0]), live), true);
    assert.equal(needsEstimatedScores(makeRows([5, 0]), live), false);
    assert.equal(needsEstimatedScores([], buildRoundGames({ 1: wildCard('scheduled') }, 1)), false);
  });

  test('scores with league rules and labels the result', () => {
    const board = scoreboard({ points: [0, 0, 0, 0, 0], stats: { 1: { p2: { gp: 1, pass_td: 2 } } } });
    assert.equal(board.rows[0].team.rosterId, '2');
    assert.equal(board.rows[0].points, 8);
    assert.equal(board.rows[0].estimated, true);
  });

  test('zero scores stay official when stats are empty, and missing data stays unknown', () => {
    assert.equal(scoreboard({ points: [0, 0, 0, 0, 0], stats: { 1: {} } }).rows[0].estimated, false);
    assert.equal(scoreboard({ points: [1, 1, 1, 1, 1], rows: { 1: [] } }).rows[0].points, null);
  });
});

describe('NFL games', () => {
  test('finds byes, live games, and teams that are out', () => {
    const round1 = buildRoundGames({ 1: wildCard('final') }, 1);
    assert.equal(getPlayerGame('SEED', round1).state, 'bye');
    assert.equal(getPlayerGame('WAS', round1).state, 'final');
    assert.equal(getPlayerGame('SEED', buildRoundGames({ 1: wildCard('final').slice(1) }, 1)).state, 'unknown');
    const round2 = buildRoundGames({ 1: wildCard('final'), 2: [game('H1', 'H2', 'halftime')] }, 2);
    assert.equal(getPlayerGame('WAS', round2).state, 'out');
    assert.equal(getPlayerGame('H1', round2).state, 'live');
    assert.equal(getPlayerGame('H6', round2).state, 'unknown');
  });

  const calendar = (labels) => [{ value: '3', entries: labels.map((label, index) => ({ label, startDate: `2027-0${index < 3 ? 1 : 2}-${[13, 20, 27, 3, 10][index]}T08:00Z`.replace('-3T', '-03T') })) }];

  test('reads the current round from the calendar, with or without a Pro Bowl', () => {
    const at = (labels, date) => getPlayoffRoundFromCalendar({ leagues: [{ calendar: calendar(labels) }] }, Date.parse(date));
    const four = ['Wild Card', 'Divisional Round', 'Conference Championships', 'Super Bowl'];
    const five = [...four.slice(0, 3), 'Pro Bowl', 'Super Bowl'];
    assert.equal(at(four, '2026-12-30T00:00Z'), 1);
    assert.equal(at(four, '2027-01-21T00:00Z'), 2);
    assert.equal(at(four, '2027-02-04T00:00Z'), 4);
    assert.equal(at(five, '2027-02-04T00:00Z'), 3);
    assert.equal(at(five, '2027-02-11T00:00Z'), 4);
    assert.equal(getPlayoffRoundFromCalendar({}), null);
  });

  // Reads one round while `fetcher` answers every request.
  const readRound = async (season, round, { fetcher, ...options }) => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => fetcher(String(url));
    resetBrowserEspnPause();
    try {
      return await fetchPlayoffRoundGames(season, round, options);
    } finally {
      globalThis.fetch = originalFetch;
    }
  };
  const SCOREBOARD = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';

  test('finds the Super Bowl after a Pro Bowl week and drops undecided games', async () => {
    const event = (id, away, home) => ({
      id, date: '2027-02-14T23:30Z', status: { type: { state: 'pre' } },
      competitions: [{ competitors: [{ homeAway: 'away', team: { abbreviation: away } }, { homeAway: 'home', team: { abbreviation: home } }] }],
    });
    const byWeek = { 1: [event('1', 'TBD', 'TBD')], 4: [event('2', 'AFC', 'NFC')], 5: [event('3', 'SEA', 'NE')] };
    // A server without playoff rounds answers with the regular season; it must not be used.
    const fetcher = async (url) => ({
      ok: true,
      json: async () => (url.startsWith('/api')
        ? { phase: 'regular', scoreboard: { events: [event('9', 'KC', 'BUF')] } }
        : { events: byWeek[new URL(url).searchParams.get('week')] }),
    });
    assert.deepEqual((await readRound('2025', 4, { fetcher })).games.map((entry) => entry.id), ['3']);
    assert.deepEqual((await readRound('2026', 1, { fetcher })).games, []);
  });

  test('without the live provider, asks ESPN from the browser, then the server, then Sleeper', async () => {
    const asked = [];
    let browserBlocked = false;
    const fetcher = async (url) => {
      asked.push(url.split('?')[0]);
      if (url.includes('/live-week')) return { ok: true, json: async () => ({ ok: true, provider: 'espn', phase: 'postseason', scoreboard: null }) };
      if (url.startsWith('/api')) return { ok: true, json: async () => ({ ok: true, provider: 'espn', phase: 'postseason', scoreboard: { events: [] } }) };
      if (browserBlocked) throw new TypeError('Failed to fetch');
      return { ok: true, json: async () => ({ events: [] }) };
    };
    await readRound('2026', 2, { fetcher });
    assert.deepEqual(asked.splice(0), ['/api/statistics/scores/live-week', SCOREBOARD]);
    browserBlocked = true;
    await readRound('2026', 2, { fetcher });
    assert.deepEqual(asked, ['/api/statistics/scores/live-week', SCOREBOARD, '/api/statistics/scores/espn-week']);

    const schedule = [
      { week: 1, date: '2027-01-17', status: 'canceled', away: 'HOU', home: 'TBD', game_id: '1' },
      { week: 1, date: '2027-01-16', status: 'in_game', away: 'LAR', home: 'CAR', game_id: '2' },
      { week: 2, date: '2027-01-23', status: 'pre_game', away: 'TBD', home: 'TBD', game_id: '3' },
      { week: 4, date: '2027-02-14', status: 'pre_game', away: 'AFC Championship (win)', home: 'NFC Championship (win)', game_id: '4' },
    ];
    const offline = { fetcher: async () => { throw new TypeError('Failed to fetch'); }, getSchedule: async () => schedule };
    const result = await readRound('2026', 1, { ...offline, nowMs: Date.parse('2027-01-17T00:00Z') });
    assert.deepEqual([result.currentRound, result.games.map((entry) => [entry.id, entry.status])], [1, [['2', 'live']]]);
    assert.equal(normalizeSleeperPlayoffSchedule(schedule, 2, Date.parse('2027-01-21T00:00Z')).currentRound, 2);
    assert.equal(normalizeSleeperPlayoffSchedule(schedule, 4, Date.parse('2027-02-12T00:00Z')).games.length, 0);
    assert.equal(normalizeSleeperPlayoffSchedule(null, 1).currentRound, null);
  });

  const bdlGame = (id, week, away, home, over = {}) => ({
    id, week, season: 2026, postseason: true, date: '2027-01-16T21:30:00.000Z',
    visitor_team: { abbreviation: away }, home_team: { abbreviation: home },
    status: '8:12 - 3rd', status_state: 'in_progress', visitor_team_score: 17, home_team_score: 14, ...over,
  });
  const bdlServer = (games, asked = []) => async (url) => {
    asked.push(url);
    if (!url.startsWith('/api')) throw new TypeError('Failed to fetch');
    return { ok: true, json: async () => ({ ok: true, provider: 'balldontlie', phase: 'postseason', games }) };
  };

  test('uses the live provider when the server has a key, and never asks ESPN', async () => {
    const asked = [];
    const getSchedule = async () => [
      { week: 1, date: '2027-01-16' }, { week: 2, date: '2027-01-23' }, { week: 3, date: '2027-01-31' },
    ];
    const result = await readRound('2026', 1, {
      fetcher: bdlServer([bdlGame(1, 1, 'LAR', 'CAR'), bdlGame(2, 1, 'TBD', 'TBD')], asked),
      getSchedule,
      nowMs: Date.parse('2027-01-21T00:00Z'),
    });
    assert.equal(asked.length, 1);
    assert.equal(result.currentRound, 2);
    assert.equal(result.games.length, 1);
    const [live] = result.games;
    assert.deepEqual([live.status, live.away.id, live.awayScore, live.homeScore], ['live', 'LAR', 17, 14]);
    assert.match(live.statusLabel, /8:12/);
    assert.equal(Date.parse(live.kickoff), Date.parse('2027-01-16T21:30Z'));
  });

  test('reads the live provider Super Bowl from feed week 4 or 5', async () => {
    for (const week of [4, 5]) {
      const fetcher = bdlServer([bdlGame(9, week, 'SEA', 'NE')]);
      assert.deepEqual((await readRound('2026', 4, { fetcher })).games.map((entry) => entry.id), ['bdl-9']);
    }
  });

  test('keeps live provider scores when the Sleeper schedule fails', async () => {
    const result = await readRound('2026', 1, {
      fetcher: bdlServer([bdlGame(1, 1, 'LAR', 'CAR')]),
      getSchedule: async () => { throw new Error('down'); },
    });
    assert.deepEqual([result.currentRound, result.games[0].awayScore], [null, 17]);
  });

  test('asks ESPN when the live provider has no games for the round yet', async () => {
    const event = {
      id: '7', date: '2027-01-16T21:30Z', status: { type: { state: 'pre' } },
      competitions: [{ competitors: [{ homeAway: 'away', team: { abbreviation: 'LAR' } }, { homeAway: 'home', team: { abbreviation: 'CAR' } }] }],
    };
    const fetcher = async (url) => ({
      ok: true,
      json: async () => (url.startsWith('/api')
        ? { ok: true, provider: 'balldontlie', phase: 'postseason', games: [] }
        : { events: [event] }),
    });
    assert.deepEqual((await readRound('2026', 1, { fetcher })).games.map((entry) => entry.id), ['7']);
  });

  test('refreshes every 30 seconds only while a game is live', () => {
    const now = Date.parse('2027-01-16T21:00Z');
    const delay = (status, at = now) => getPlayoffScoresDelay(buildRoundGames({ 1: wildCard(status) }, 1), at);
    assert.equal(delay('live'), 30_000);
    assert.equal(delay('final'), 300_000);
    assert.equal(delay('scheduled'), 300_000);
    assert.equal(delay('scheduled', now + 28 * 60_000), 120_000);
  });
});

test('a small real margin never shows as zero', () => {
  assert.equal(formatPlayoffPoints(0.04, { signed: true }), '+0.04');
  assert.equal(formatPlayoffPoints(-2.71), '−2.7');
  assert.equal(formatPlayoffPoints(0), '0.0');
  assert.equal(formatPlayoffPoints(null), '–');
});
