import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import {
  assertPlayoffLeague,
  getPlayoffLeagueMode,
  getStarterSlots,
  parsePlayoffLeagueInput,
  toPlayoffLeagueError,
} from '../../src/utils/playoffLeague/playoffLeagueFormat.js';
import {
  buildDraftOrder,
  buildDraftRounds,
  buildPlayoffField,
  buildPlayoffRankings,
  buildPlayoffTeams,
  buildRegularSeasonPoints,
  filterPlayoffRankings,
  toPlayoffPlayer,
} from '../../src/utils/playoffLeague/playoffLeagueModel.js';
import {
  PLAYOFF_LEAGUES_KEY,
  getSavedPlayoffLeagues,
  removePlayoffLeague,
  savePlayoffLeague,
  setOpenPlayoffLeague,
} from '../../src/utils/playoffLeague/savedPlayoffLeagues.js';
import { buildAppPath, isSameAppRoute, normalizeAppRoute, parseAppRoute } from '../../src/utils/appRoutes.js';

const ID = '1000000000000000001';
const OTHER_ID = '1000000000000000002';
const league = (overrides = {}) => ({
  league_id: ID,
  name: 'Test Playoffs',
  season: '2026',
  season_type: 'post',
  total_rosters: 2,
  settings: { type: 0, playoff_format: 2 },
  roster_positions: ['SUPER_FLEX', 'RB', 'WR', 'FLEX', 'BN'],
  scoring_settings: { rec: 1, rec_yd: 0.1, rush_yd: 0.1, rush_td: 6, rec_td: 6, pass_yd: 0.04, pass_td: 4 },
  ...overrides,
});

describe('Playoff League input', () => {
  test('accepts an ID, a link, and a link without a scheme', () => {
    for (const value of [ID, `  ${ID} `, `https://sleeper.com/leagues/${ID}/predraft`, `sleeper.com/leagues/${ID}`]) {
      assert.deepEqual(parsePlayoffLeagueInput(value), { leagueId: ID, error: null });
    }
  });

  test('reports a wrong-length ID and never repairs it', () => {
    assert.deepEqual(parsePlayoffLeagueInput(ID.slice(0, -1)), { leagueId: null, error: 'incomplete' });
    assert.equal(parsePlayoffLeagueInput(`${ID}0`).error, 'incomplete');
  });

  test('rejects text, empty input, and links to other sites', () => {
    for (const value of ['', 'my league', `https://example.com/leagues/${ID}`, `https://sleeper.com.example.com/leagues/${ID}`]) {
      assert.equal(parsePlayoffLeagueInput(value).error, 'invalid');
    }
  });

  test('detects the mode from playoff_format, not type', () => {
    assert.equal(getPlayoffLeagueMode(league()), 'chopped');
    assert.equal(getPlayoffLeagueMode(league({ settings: { type: 0, playoff_format: 1 } })), 'points');
    assert.equal(getPlayoffLeagueMode(league({ settings: { type: 3 } })), 'unknown');
  });

  test('separates missing, regular, and unreachable leagues', () => {
    assert.throws(() => assertPlayoffLeague(null), { code: 'notFound' });
    assert.throws(() => assertPlayoffLeague(league({ season_type: 'regular' })), { code: 'regular' });
    assert.equal(toPlayoffLeagueError(new Error('Sleeper API error: 404 /league/1')).code, 'notFound');
    assert.equal(toPlayoffLeagueError(new Error('Failed to fetch')).code, 'network');
  });
});

describe('Playoff League route', () => {
  test('round-trips the league and view', () => {
    const route = normalizeAppRoute({ activeTab: 'fantasy', companionView: 'playoff-league', playoffLeagueId: ID, playoffLeagueView: 'draft' });
    const path = buildAppPath(route);
    assert.equal(path, `/fantasy/playoff-league?league=${ID}&view=draft`);
    const url = new URL(path, 'http://localhost');
    assert.ok(isSameAppRoute(route, parseAppRoute(url.pathname, url.search)));
    assert.ok(!isSameAppRoute(route, { ...route, playoffLeagueId: OTHER_ID }));
    assert.ok(!isSameAppRoute(route, { ...route, playoffLeagueView: 'scores' }));
  });

  test('falls back when the ID is not valid and ignores an unknown view', () => {
    assert.equal(parseAppRoute('/fantasy/playoff-league', '?league=abc').companionView, 'matchups');
    assert.equal(parseAppRoute('/fantasy/playoff-league', '').companionView, 'matchups');
    assert.equal(parseAppRoute('/fantasy/playoff-league', `?league=${ID}&view=trade`).playoffLeagueView, null);
  });
});

describe('Saved Playoff Leagues', () => {
  beforeEach(() => {
    const store = new Map();
    globalThis.localStorage = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
    };
  });

  test('saves once, keeps a stable snapshot, and removes', () => {
    savePlayoffLeague(league());
    savePlayoffLeague(league());
    const saved = getSavedPlayoffLeagues();
    assert.equal(saved.leagues.length, 1);
    assert.equal(saved, getSavedPlayoffLeagues());
    setOpenPlayoffLeague(ID);
    assert.equal(getSavedPlayoffLeagues().openId, ID);
    removePlayoffLeague(ID);
    assert.deepEqual(getSavedPlayoffLeagues(), { leagues: [], openId: null });
  });

  test('repairs damaged storage', () => {
    localStorage.setItem(PLAYOFF_LEAGUES_KEY, '{bad');
    assert.deepEqual(getSavedPlayoffLeagues(), { leagues: [], openId: null });
    localStorage.setItem(PLAYOFF_LEAGUES_KEY, JSON.stringify({ leagues: [{ leagueId: 'x' }, { leagueId: ID }, { leagueId: ID }], openId: OTHER_ID }));
    assert.deepEqual(getSavedPlayoffLeagues(), { leagues: [{ leagueId: ID }], openId: null });
  });
});

const users = [
  { user_id: 'u1', display_name: 'Ana', metadata: { team_name: 'Alpha' } },
  { user_id: 'u2', display_name: 'Ben', metadata: {} },
];
const rosters = [
  { roster_id: 2, owner_id: null, players: null, starters: ['0', '0', '0', '0'] },
  { roster_id: 1, owner_id: 'u1', co_owners: ['u2'], players: ['1', '2', '3'], starters: ['1', '0', '2', '0'] },
];

describe('Playoff League model', () => {
  test('builds starters, bench, empty slots, and open spots', () => {
    const [team, open] = buildPlayoffTeams({ league: league(), rosters, users, userId: 'u1' });
    assert.equal(team.name, 'Alpha');
    assert.ok(team.isMine);
    assert.deepEqual(team.starters, [
      { slot: 'SF', playerId: '1' }, { slot: 'RB', playerId: null }, { slot: 'WR', playerId: '2' }, { slot: 'FLEX', playerId: null },
    ]);
    assert.deepEqual(team.bench, ['3']);
    assert.equal(team.playerCount, 3);
    assert.ok(open.isOpen);
    assert.equal(open.name, 'Open spot');
    assert.equal(open.playerCount, 0);
    assert.deepEqual(getStarterSlots(league()), ['SUPER_FLEX', 'RB', 'WR', 'FLEX']);
  });

  test('a co-owner sees the team as their own; a signed-out user has none', () => {
    assert.ok(buildPlayoffTeams({ league: league(), rosters, users, userId: 'u2' })[0].isMine);
    assert.ok(buildPlayoffTeams({ league: league(), rosters, users }).every((team) => !team.isMine));
  });

  test('draft order is null until Sleeper sets it', () => {
    const teams = buildPlayoffTeams({ league: league(), rosters, users });
    assert.equal(buildDraftOrder({ draft_order: null, settings: { teams: 2 } }, teams), null);
    const order = buildDraftOrder({ draft_order: { u1: 2 }, settings: { teams: 2 } }, teams);
    assert.equal(order[0].team, null);
    assert.equal(order[1].team.name, 'Alpha');
  });

  test('groups picks by round in pick order and keeps names without a player record', () => {
    const teams = buildPlayoffTeams({ league: league(), rosters, users });
    const rounds = buildDraftRounds([
      { round: 2, pick_no: 3, player_id: '9', picked_by: 'u1' },
      { round: 1, pick_no: 1, player_id: '1', roster_id: 1, metadata: { first_name: 'Pat', last_name: 'Doe', position: 'QB', team: 'KC' } },
      { round: 2, pick_no: 4, player_id: null },
    ], teams);
    assert.deepEqual(rounds.map((round) => [round.round, round.picks.map((pick) => pick.pickNo)]), [[1, [1]], [2, [3]]]);
    assert.equal(rounds[1].picks[0].team.name, 'Alpha');
    assert.equal(toPlayoffPlayer('1', {}, rounds[0].picks[0].metadata).name, 'Pat Doe');
  });
});

const players = {
  1: { first_name: 'Quinn', last_name: 'One', position: 'QB', team: 'KC', active: true },
  2: { first_name: 'Wes', last_name: 'Two', position: 'WR', team: 'WAS', active: true },
  3: { first_name: 'Rob', last_name: 'Three', position: 'RB', team: 'NYJ', active: true },
  4: { first_name: 'Kit', last_name: 'Four', position: 'K', team: 'KC', active: true },
};
const weeklyStats = {
  1: [{ week: 1, gp: 1, pass_yd: 250, pass_td: 1 }],
  2: [{ week: 1, gp: 1, rec: 5, rec_yd: 50 }, { week: 2, gp: 0 }, { week: 19, gp: 1, rec: 50 }],
  3: [{ week: 1, gp: 1, rush_yd: 100, rush_td: 2 }],
  4: [{ week: 1, gp: 1, fgm: 3 }],
};

describe('Playoff League rankings', () => {
  const rank = (options = {}) => {
    const target = options.league ?? league();
    const teams = buildPlayoffTeams({ league: target, rosters, users });
    return buildPlayoffRankings({ league: target, players, teams, points: buildRegularSeasonPoints({ league: target, weeklyStats, players }), ...options });
  };

  test('uses this league scoring and regular season weeks only', () => {
    const { rows, filters } = rank();
    assert.deepEqual(rows.map((row) => [row.playerId, row.points, row.games]), [['3', 22, 1], ['1', 14, 1], ['2', 10, 1]]);
    assert.deepEqual(filters, ['ALL', 'QB', 'RB', 'WR', 'TE']);
    const noPpr = league({ scoring_settings: { ...league().scoring_settings, rec: 0 } });
    assert.equal(rank({ league: noPpr }).rows.find((row) => row.playerId === '2').points, 5);
  });

  test('keeps the rank after a filter and marks fantasy teams', () => {
    const { rows } = rank();
    assert.deepEqual(filterPlayoffRankings(rows, { position: 'WR' }).map((row) => row.rank), [3]);
    assert.deepEqual(filterPlayoffRankings(rows, { query: 'quinn' }).map((row) => row.rank), [2]);
    assert.equal(rows[0].owner.name, 'Alpha');
    assert.deepEqual(filterPlayoffRankings(rows, { availableOnly: true }), []);
  });

  test('leaves out eliminated teams, then keeps only the final field', () => {
    const status = (teamId, extra) => [teamId, { teamId, seed: null, eliminated: false, ...extra }];
    const open = { marksSupported: true, seasonComplete: false, statusById: new Map([status('KC'), status('WSH'), status('NYJ', { eliminated: true })]) };
    assert.deepEqual(rank({ field: buildPlayoffField(open) }).rows.map((row) => row.playerId), ['1', '2']);
    const seeds = ['KC', 'BUF', 'BAL', 'HOU', 'DEN', 'LAC', 'PIT', 'PHI', 'DET', 'SEA', 'TB', 'GB', 'LAR', 'SF'];
    const done = { marksSupported: true, seasonComplete: true, statusById: new Map([...seeds.map((id, index) => status(id, { seed: index % 7 + 1 })), status('WSH')]) };
    const field = buildPlayoffField(done);
    assert.ok(field.complete);
    assert.deepEqual(rank({ field }).rows.map((row) => row.playerId), ['1']);
    assert.equal(buildPlayoffField({ marksSupported: false, statusById: new Map() }), null);
  });
});
