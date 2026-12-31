// The push watcher end to end with fake providers: it stays idle without
// subscribers, yields to the provider budget, shares Fantasy Live's cache
// keys, and turns a live play into NFL and fantasy alerts.
// See docs/Push Notifications.md.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { buildLiveGamesParams, createLiveDataReader } from '../../server/liveHandlers.js';
import { createPushStore } from '../../server/pushStore.js';
import { createPushWatcher, WINDOW_SETTLE_MS } from '../../server/pushWatcher.js';

const KICKOFF = Date.parse('2026-12-20T18:00:00.000Z');
const CONFIG = Object.freeze({
  enabled: true,
  dataDir: ':memory:',
  maxSubscriptions: 100,
  minRemainingRpm: 20,
  leagueRefreshMs: 10 * 60_000,
  watchIntervalMs: 8_000,
});

function p256dh() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return ecdh.getPublicKey().toString('base64url');
}

function addSubscription(store, prefs, sleeperUserId = null, endpoint = `https://fcm.googleapis.com/fcm/send/${Math.random()}`) {
  return store.upsertSubscription({
    endpoint,
    keys: { p256dh: p256dh(), auth: 'AAAAAAAAAAAAAAAAAAAAAA' },
    prefs,
    sleeperUserId,
    timeZone: 'America/Chicago',
  }).subscription;
}

function game(status, extra = {}) {
  return {
    id: 7001, season: 2026, week: 16, date: new Date(KICKOFF).toISOString(),
    home_team: { abbreviation: 'ATL' }, visitor_team: { abbreviation: 'NO' },
    home_team_score: 0, visitor_team_score: 0, status, ...extra,
  };
}

const TD_PLAY = {
  id: 'p1', period: 1, clock_display: '9:12', type_slug: 'rushing-touchdown', team: { abbreviation: 'ATL' },
  text: 'B.Robinson up the middle for 30 yards, TOUCHDOWN.', stat_yardage: 30, scoring_play: true,
  home_score: 6, away_score: 0, start_down: 1,
};

function harness({ remaining = 500 } = {}) {
  let now = KICKOFF - 60 * 60_000;
  const store = createPushStore({ config: CONFIG, now: () => now });
  const state = {
    games: [game('Scheduled')], plays: [], remaining, gameReads: 0, playReads: 0, sleeperReads: 0,
    nfl: { season: '2026', week: 16, season_type: 'regular' }, gameQueries: [], leagueReads: [], playSeasonTypes: [],
  };
  const enqueued = [];
  const reader = {
    async getGames(query) { state.gameReads += 1; state.gameQueries.push(query); return { data: state.games }; },
    async getPlays(gameId, seasonType) { state.playReads += 1; state.playSeasonTypes.push(seasonType); return { plays: state.plays }; },
  };
  const gateway = {
    supports: () => true,
    getStatus: () => ({ rateLimit: { remainingRequests: state.remaining, backoffUntil: null } }),
  };
  const sleeper = {
    async getState() { state.sleeperReads += 1; return state.nfl; },
    async getLeague() { state.leagueReads.push('league'); return { league_id: '99', name: 'Dynasty', sport: 'nfl', scoring_settings: { rush_yd: 0.1, rush_td: 6 } }; },
    async getUsers() { state.leagueReads.push('users'); return [{ user_id: '1', display_name: 'Me' }, { user_id: '2', display_name: 'Rival' }]; },
    async getRosters() { state.leagueReads.push('rosters'); return [{ roster_id: 3, owner_id: '1' }, { roster_id: 4, owner_id: '2' }]; },
    async getMatchups(leagueId, week) {
      state.leagueReads.push(`matchups:${week}`);
      return [
        { roster_id: 3, matchup_id: 1, starters: ['9509'], points: 9 },
        { roster_id: 4, matchup_id: 1, starters: ['4034'], points: 4 },
      ];
    },
    async getPlayers() {
      return {
        9509: { full_name: 'Bijan Robinson', team: 'ATL', position: 'RB', injury_status: state.injuryStatus ?? null },
        4034: { full_name: 'Alvin Kamara', team: 'NO', position: 'RB' },
      };
    },
  };
  const dispatcher = {
    enqueue: (subscriptionId, event) => enqueued.push({ subscriptionId, ...event }),
    releaseHeld: async () => {},
  };
  const watcher = createPushWatcher({
    store, dispatcher, reader, gateway, sleeper, config: CONFIG,
    now: () => now, logger: { warn() {}, error() {} },
  });
  return { now: () => now, store, state, enqueued, watcher, advance: (ms) => { now += ms; } };
}

test('no subscribers: the watcher makes no provider or Sleeper reads', async () => {
  const { state, watcher } = harness();
  await watcher.tick();
  assert.equal(state.gameReads + state.playReads + state.sleeperReads, 0);
  assert.equal(watcher.getStatus().idle, true);
});

test('low provider headroom: the watcher waits instead of reading games', async () => {
  const { store, state, watcher } = harness({ remaining: 5 });
  addSubscription(store, { teams: ['ATL'] });
  await watcher.tick();
  assert.equal(state.gameReads, 0);
});

test('a live touchdown reaches team followers and the starter on both sides of the matchup', async () => {
  const { store, state, enqueued, watcher, advance } = harness();
  const follower = addSubscription(store, { teams: ['ATL'], types: { 'nfl.kickoff': true } });
  const manager = addSubscription(store, { leagues: { 99: true } }, '1');
  const rival = addSubscription(store, { leagues: { 99: true }, types: { 'fantasy.opponent': true } }, '2');
  const unrelated = addSubscription(store, { teams: ['DAL'] });

  await watcher.tick();
  assert.equal(enqueued.length, 0, 'a scheduled game sends nothing');

  state.games = [game('9:12 - 1st', { period: 1, home_team_score: 6 })];
  state.plays = [TD_PLAY];
  advance(65 * 60_000);
  await watcher.tick();

  const forSub = (sub) => enqueued.filter((event) => event.subscriptionId === sub.id).map((event) => event.type);
  assert.deepEqual(forSub(follower), ['nfl.kickoff', 'nfl.score']);
  assert.deepEqual(forSub(manager), ['fantasy.starterScore']);
  assert.deepEqual(forSub(rival), ['fantasy.opponent']);
  assert.deepEqual(forSub(unrelated), []);
  const starter = enqueued.find((event) => event.type === 'fantasy.starterScore');
  assert.match(starter.line, /^Bijan Robinson \+9 pts/);
  assert.equal(starter.playKey, '7001:p1', 'the starter line can merge into the NFL alert for the same play');

  await watcher.tick();
  assert.equal(enqueued.length, 4, 'a play is processed once');
});

test('a game first seen mid-game treats earlier plays as history', async () => {
  const { store, state, enqueued, watcher } = harness();
  addSubscription(store, { teams: ['ATL'] });
  state.games = [game('9:12 - 1st', { period: 1, home_team_score: 6 })];
  state.plays = [TD_PLAY];
  await watcher.tick();
  assert.deepEqual(enqueued.map((event) => event.type), []);
  state.plays = [TD_PLAY, { ...TD_PLAY, id: 'p2', home_score: 12, text: 'B.Robinson left end for 5 yards, TOUCHDOWN.', stat_yardage: 5 }];
  await watcher.tick();
  assert.deepEqual(enqueued.map((event) => event.type), ['nfl.score']);
});

test('the matchup result follows the last window, after the settle delay', async () => {
  const { store, state, enqueued, watcher, advance } = harness();
  addSubscription(store, { leagues: { 99: true } }, '1');
  await watcher.tick();
  state.games = [game('Final', { period: 4, home_team_score: 24, visitor_team_score: 17 })];
  state.plays = [];
  advance(4 * 60 * 60_000);
  await watcher.tick();
  assert.equal(enqueued.filter((event) => event.type === 'fantasy.matchupFinal').length, 0, 'waits for official points');
  advance(WINDOW_SETTLE_MS);
  await watcher.tick();
  const [result] = enqueued.filter((event) => event.type === 'fantasy.matchupFinal');
  assert.match(result.line, /^Win 9\.00–4\.00 vs Rival$/);
});

// A playoff game from kickoff to its settled final, with a starter on each side.
async function playPlayoffGame({ state, watcher, advance, now }, week) {
  const kickoff = new Date(now() + 60 * 60_000).toISOString();
  const playoff = (status, extra) => game(status, { id: 8000 + week, week, postseason: true, date: kickoff, ...extra });
  state.plays = [];
  state.games = [playoff('Scheduled')];
  await watcher.tick();
  state.games = [playoff('9:12 - 1st', { period: 1, home_team_score: 6 })];
  state.plays = [TD_PLAY];
  advance(65 * 60_000);
  await watcher.tick();
  state.games = [playoff('Final', { period: 4, home_team_score: 24, visitor_team_score: 17 })];
  advance(3 * 60 * 60_000);
  await watcher.tick();
  advance(WINDOW_SETTLE_MS);
  await watcher.tick();
}

const PLAYOFF_NFL_ALERTS = ['nfl.score', 'nfl.final'];

[1, 2, 3, 4, 19].forEach((week) => {
  test(`NFL playoffs, Sleeper week ${week}: NFL alerts go out and fantasy stays silent`, async () => {
    const run = harness();
    const { store, state, enqueued } = run;
    state.nfl = { season: '2026', week, leg: week, season_type: 'post' };
    state.injuryStatus = 'Out';
    const follower = addSubscription(store, { teams: ['ATL'] });
    addSubscription(store, { leagues: { 99: true }, types: { 'fantasy.opponent': true } }, '1');
    await playPlayoffGame(run, week);
    assert.deepEqual(enqueued.map((event) => event.type), PLAYOFF_NFL_ALERTS);
    assert.ok(enqueued.every((event) => event.subscriptionId === follower.id));
    assert.deepEqual(state.leagueReads, [], 'no league or matchup reads');
    assert.deepEqual([...new Set(state.playSeasonTypes)], [3], 'plays are read as postseason plays');
  });
});

test('league data left from the last regular week sends nothing in the playoffs', async () => {
  const run = harness();
  const { store, state, enqueued, watcher, advance } = run;
  addSubscription(store, { teams: ['ATL'], leagues: { 99: true }, types: { 'fantasy.opponent': true } }, '1');
  await watcher.tick();
  assert.equal(watcher.getStatus().leagues, 1, 'the league is loaded in the regular season');
  const readsBefore = state.leagueReads.length;

  state.nfl = { season: '2026', week: 1, leg: 1, season_type: 'post' };
  state.injuryStatus = 'Out';
  advance(21 * 24 * 60 * 60_000);
  await playPlayoffGame(run, 1);
  assert.equal(watcher.getStatus().leagues, 0);
  assert.equal(state.leagueReads.length, readsBefore);
  assert.deepEqual(enqueued.map((event) => event.type), PLAYOFF_NFL_ALERTS);
});

test('the offseason reads no games or leagues and sends nothing', async () => {
  const { store, state, enqueued, watcher } = harness();
  addSubscription(store, { teams: ['ATL'], leagues: { 99: true } }, '1');
  state.nfl = { season: '2026', week: 1, season_type: 'off' };
  await watcher.tick();
  assert.equal(state.gameReads + state.leagueReads.length + enqueued.length, 0);
});

test('playoff games are read by date, because the provider and Sleeper number playoff weeks differently', async () => {
  const { store, state, watcher, now } = harness();
  addSubscription(store, { teams: ['ATL'] });
  state.nfl = { season: '2026', week: 4, season_type: 'post' }; // Super Bowl: week 4 in Sleeper, can be 5 at the provider
  await watcher.tick();
  const [query] = state.gameQueries;
  assert.equal(query.week, undefined);
  const day = (offset) => new Date(now() + offset * 24 * 60 * 60_000).toISOString().slice(0, 10);
  const params = buildLiveGamesParams(query);
  assert.deepEqual(params.getAll('dates[]'), [day(-1), day(0), day(1)]);
  assert.deepEqual(params.getAll('weeks[]'), []);
  assert.deepEqual(params.getAll('seasons[]'), ['2026']);
});

test('the watcher and Fantasy Live viewers build the same provider request', async () => {
  const calls = [];
  const gateway = {
    async request(args) {
      calls.push({ path: args.path, params: String(args.params), freshnessKey: args.freshnessKey, lane: args.lane });
      return { payload: { data: [] }, cache: {}, freshness: { ageMs: 0 }, accounting: {} };
    },
  };
  const reader = createLiveDataReader({ gateway, snapshotStore: { getPlays: async () => ({}), refreshMs: 8000 } });
  await reader.getGames({ season: '2026', week: '16' }); // a viewer's query string
  await reader.getGames({ season: 2026, week: 16 }); // the watcher's numbers
  await reader.getGameStats(7001);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[2].path, '/nfl/v1/stats');
});
