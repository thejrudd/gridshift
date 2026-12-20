// The push watcher end to end with fake providers: it stays idle without
// subscribers, yields to the provider budget, shares Fantasy Live's cache
// keys, and turns a live play into NFL and fantasy alerts.
// See docs/Push Notifications.md.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { createLiveDataReader } from '../../server/liveHandlers.js';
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
  const state = { games: [game('Scheduled')], plays: [], remaining, gameReads: 0, playReads: 0, sleeperReads: 0 };
  const enqueued = [];
  const reader = {
    async getGames() { state.gameReads += 1; return { data: state.games }; },
    async getPlays() { state.playReads += 1; return { plays: state.plays }; },
  };
  const gateway = {
    supports: () => true,
    getStatus: () => ({ rateLimit: { remainingRequests: state.remaining, backoffUntil: null } }),
  };
  const sleeper = {
    async getState() { state.sleeperReads += 1; return { season: '2026', week: 16, season_type: 'regular' }; },
    async getLeague() { return { league_id: '99', name: 'Dynasty', sport: 'nfl', scoring_settings: { rush_yd: 0.1, rush_td: 6 } }; },
    async getUsers() { return [{ user_id: '1', display_name: 'Me' }, { user_id: '2', display_name: 'Rival' }]; },
    async getRosters() { return [{ roster_id: 3, owner_id: '1' }, { roster_id: 4, owner_id: '2' }]; },
    async getMatchups() {
      return [
        { roster_id: 3, matchup_id: 1, starters: ['9509'], points: 9 },
        { roster_id: 4, matchup_id: 1, starters: ['4034'], points: 4 },
      ];
    },
    async getPlayers() {
      return {
        9509: { full_name: 'Bijan Robinson', team: 'ATL', position: 'RB' },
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
  return { store, state, enqueued, watcher, advance: (ms) => { now += ms; } };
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
