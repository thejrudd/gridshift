// Push delivery: preferences, the subscription store, the dispatcher's batch,
// merge, cap and quiet-hour rules, and the HTTP boundary.
// See docs/Push Notifications.md.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { getPushAvailability } from '../../server/pushConfig.js';
import { buildNotifications, createPushDispatcher } from '../../server/pushDispatcher.js';
import { createPushRouter, isAllowedPushEndpoint } from '../../server/pushHandlers.js';
import { createPushStore } from '../../server/pushStore.js';
import {
  isGameFollowed,
  isInQuietHours,
  normalizePushPreferences,
} from '../../src/utils/pushPreferences.js';

const NOW = Date.parse('2026-12-20T19:00:00.000Z');
const CONFIG = Object.freeze({
  enabled: true,
  dataDir: ':memory:',
  vapidPublicKey: 'public',
  vapidPrivateKey: 'private',
  subject: 'https://example.test',
  batchWindowMs: 0,
  dailyCap: 3,
  sendConcurrency: 4,
  maxSubscriptions: 100,
});

function p256dh() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return ecdh.getPublicKey().toString('base64url');
}

function subscriptionBody(endpoint = 'https://fcm.googleapis.com/fcm/send/abc') {
  return { endpoint, keys: { p256dh: p256dh(), auth: 'AAAAAAAAAAAAAAAAAAAAAA' } };
}

function makeStore(now = () => NOW) {
  return createPushStore({ config: CONFIG, now });
}

function fakeSender() {
  const sent = [];
  return {
    sent,
    failWith: null,
    async sendNotification(subscription, payload, options) {
      if (this.failWith) {
        const error = new Error('push failed');
        error.statusCode = this.failWith;
        throw error;
      }
      sent.push({ subscription, payload: JSON.parse(payload), options });
    },
  };
}

test('preferences fill catalog defaults, drop bad values, and expire followed games', () => {
  const prefs = normalizePushPreferences({
    types: { 'nfl.kickoff': true, 'bogus.type': true, 'nfl.score': 'yes' },
    teams: ['atl', 'ATL', 'not-a-team', 'wsh'],
    games: [{ id: '42', until: NOW + 1000 }, { id: '43', until: NOW - 1 }, { id: 'bad' }],
    leagues: { 123: true, 456: false, nope: true },
    quietHours: { start: '22:00', end: '07:30' },
  }, { now: NOW });
  assert.equal(prefs.types['nfl.kickoff'], true);
  assert.equal(prefs.types['nfl.score'], true, 'a non-boolean keeps the default');
  assert.equal(prefs.types['fantasy.opponent'], false);
  assert.equal('bogus.type' in prefs.types, false);
  assert.deepEqual(prefs.teams, ['ATL', 'WSH']);
  assert.deepEqual(prefs.games.map((game) => game.id), ['42']);
  assert.deepEqual(prefs.leagues, { 123: true, 456: false });
  assert.equal(isGameFollowed(prefs, { gameId: '42' }, NOW), true);
  assert.equal(isGameFollowed(prefs, { homeTeam: 'ATL' }, NOW), true);
  assert.equal(isGameFollowed(prefs, { gameId: '43', homeTeam: 'DAL' }, NOW), false);
});

test('quiet hours wrap past midnight in the subscriber time zone', () => {
  const quiet = { start: '22:00', end: '08:00' };
  // 19:00 UTC is 13:00 in Chicago and 04:00 in Tokyo.
  assert.equal(isInQuietHours(quiet, NOW, 'America/Chicago'), false);
  assert.equal(isInQuietHours(quiet, NOW, 'Asia/Tokyo'), true);
  assert.equal(isInQuietHours(null, NOW, 'Asia/Tokyo'), false);
});

test('only browser push services are accepted as endpoints', () => {
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/x'), true);
  assert.equal(isAllowedPushEndpoint('https://web.push.apple.com/QH8'), true);
  assert.equal(isAllowedPushEndpoint('https://wns2-by3p.notify.windows.com/w/?token=1'), true);
  assert.equal(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x'), true);
  assert.equal(isAllowedPushEndpoint('http://fcm.googleapis.com/fcm/send/x'), false);
  assert.equal(isAllowedPushEndpoint('https://169.254.169.254/latest'), false);
  assert.equal(isAllowedPushEndpoint('https://evil.example/fcm.googleapis.com'), false);
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com.evil.example/x'), false);
});

test('the store hashes the device secret and re-registering an endpoint rotates it', () => {
  const store = makeStore();
  const body = subscriptionBody();
  const first = store.upsertSubscription({ ...body, prefs: { teams: ['ATL'] }, timeZone: 'America/Chicago' });
  assert.ok(store.authenticate(`${first.subscription.id}.${first.secret}`));
  assert.equal(store.authenticate(`${first.subscription.id}.wrong`), null);
  const second = store.upsertSubscription({ ...body, prefs: {} });
  assert.equal(second.subscription.id, first.subscription.id);
  assert.equal(store.authenticate(`${first.subscription.id}.${first.secret}`), null, 'the old secret stops working');
  assert.ok(store.authenticate(`${second.subscription.id}.${second.secret}`));
  store.markSent(first.subscription.id, ['k1']);
  assert.equal(store.hasSent(first.subscription.id, 'k1'), true);
  assert.equal(store.removeSubscription(first.subscription.id), true);
  assert.equal(store.getStats().subscriptions, 0);
});

test('one batch becomes one notification per game, and a starter line joins its play', () => {
  const notifications = buildNotifications([
    { key: 'a', type: 'nfl.score', tag: 'game-1', title: 'NO 0, ATL 7', line: 'Touchdown, ATL.', url: '/g1', playKey: '1:p2', at: 1 },
    { key: 'b', type: 'fantasy.starterScore', tag: 'mu-9-3', title: 'Week 16', line: 'Bijan +9 pts', url: '/m', playKey: '1:p2', at: 2 },
    { key: 'c', type: 'fantasy.starterScore', tag: 'mu-9-3', title: 'Week 16', line: 'Drake London +4 pts', url: '/m', playKey: '2:p9', at: 3 },
    { key: 'd', type: 'nfl.score', tag: 'game-2', title: 'DAL 3, PHI 0', line: 'Field goal, DAL.', url: '/g2', playKey: '2:p8', at: 4 },
  ]);
  assert.equal(notifications.length, 3);
  const game1 = notifications.find((notification) => notification.tag === 'game-1');
  assert.equal(game1.body, 'Touchdown, ATL.\nBijan +9 pts');
  assert.deepEqual(game1.keys, ['a', 'b']);
  assert.equal(notifications.find((notification) => notification.tag === 'mu-9-3').body, 'Drake London +4 pts');
});

test('the dispatcher dedupes, caps non-summary alerts, and removes a gone subscription', async () => {
  const store = makeStore();
  const sender = fakeSender();
  const dispatcher = createPushDispatcher({ store, config: CONFIG, sender, now: () => NOW, logger: { warn() {}, error() {} } });
  const { subscription } = store.upsertSubscription({ ...subscriptionBody(), prefs: {}, timeZone: 'America/Chicago' });
  const score = (n) => ({ key: `nfl.score:${n}`, type: 'nfl.score', tag: `game-${n}`, title: `Game ${n}`, line: `Score ${n}`, url: '/' });

  for (let n = 1; n <= 4; n += 1) {
    dispatcher.enqueue(subscription.id, score(n));
    await dispatcher.flush(subscription.id);
  }
  dispatcher.enqueue(subscription.id, score(1));
  await dispatcher.flush(subscription.id);
  dispatcher.enqueue(subscription.id, { key: 'nfl.final:9', type: 'nfl.final', tag: 'game-9', title: 'Final', line: 'Final', url: '/' });
  await dispatcher.flush(subscription.id);

  const titles = sender.sent.map((entry) => entry.payload.title);
  assert.deepEqual(titles, ['Game 1', 'Game 2', 'Game 3', 'Daily alert limit reached', 'Final']);
  assert.equal(sender.sent[0].options.urgency, 'high');
  assert.equal(sender.sent[0].options.topic, 'game-1');
  assert.equal(sender.sent.at(-1).options.urgency, 'normal');

  sender.failWith = 410;
  dispatcher.enqueue(subscription.id, { key: 'nfl.final:10', type: 'nfl.final', tag: 'game-10', title: 'Final', line: 'Final', url: '/' });
  await dispatcher.flush(subscription.id);
  assert.equal(store.getSubscription(subscription.id), null);
});

test('quiet hours drop live alerts and hold finals until they end', async () => {
  let now = NOW; // 04:00 in Tokyo
  const store = makeStore(() => now);
  const sender = fakeSender();
  const dispatcher = createPushDispatcher({ store, config: CONFIG, sender, now: () => now, logger: { warn() {}, error() {} } });
  const { subscription } = store.upsertSubscription({
    ...subscriptionBody(),
    prefs: { quietHours: { start: '22:00', end: '08:00' } },
    timeZone: 'Asia/Tokyo',
  });
  dispatcher.enqueue(subscription.id, { key: 's', type: 'nfl.score', tag: 'game-1', title: 'Score', line: 'TD', url: '/' });
  dispatcher.enqueue(subscription.id, { key: 'f', type: 'nfl.final', tag: 'game-1', title: 'Final', line: 'Final', url: '/' });
  await dispatcher.flush(subscription.id);
  assert.equal(sender.sent.length, 0);
  now = NOW + 5 * 60 * 60 * 1000; // 09:00 in Tokyo
  await dispatcher.releaseHeld();
  assert.deepEqual(sender.sent.map((entry) => entry.payload.title), ['Final']);
});

test('push is offered only with keys, a store, and a play-by-play provider', () => {
  const store = makeStore();
  const plays = { supports: (capability) => ['games', 'plays'].includes(capability) };
  const noPlays = { supports: (capability) => capability === 'games' };
  assert.equal(getPushAvailability({ config: CONFIG, gateway: plays, store }).ready, true);
  assert.equal(getPushAvailability({ config: CONFIG, gateway: noPlays, store }).ready, false);
  assert.equal(getPushAvailability({ config: CONFIG, gateway: null, store }).ready, false);
  assert.equal(getPushAvailability({ config: { ...CONFIG, enabled: false }, gateway: plays, store }).ready, false);
});

function getRouteHandler(router, routePath, method) {
  return router.stack.find((layer) => layer.route?.path === routePath && layer.route.methods?.[method])
    .route.stack.find((layer) => layer.method === method).handle;
}

async function invoke(router, routePath, method, { body = {}, headers = {} } = {}) {
  const captured = { statusCode: 200, body: null };
  const response = {
    set() { return response; },
    status(code) { captured.statusCode = code; return response; },
    json(payload) { captured.body = payload; return response; },
  };
  const request = { body, ip: '127.0.0.1', get: (name) => headers[name.toLowerCase()] };
  await getRouteHandler(router, routePath, method)(request, response);
  return captured;
}

test('the routes hide push without a play-by-play provider (no-key server)', async () => {
  const router = createPushRouter({ config: CONFIG, store: makeStore(), gateway: { supports: () => false }, now: () => NOW });
  const status = await invoke(router, '/status', 'get');
  assert.deepEqual(status.body, { ok: true, ready: false, publicKey: null });
  const create = await invoke(router, '/subscriptions', 'post', { body: { subscription: subscriptionBody() } });
  assert.equal(create.statusCode, 503);
});

test('subscribe, read, update, and delete through the routes', async () => {
  const store = makeStore();
  let changes = 0;
  const router = createPushRouter({
    config: CONFIG,
    store,
    gateway: { supports: () => true },
    onSubscriptionsChanged: () => { changes += 1; },
    now: () => NOW,
  });
  const status = await invoke(router, '/status', 'get');
  assert.equal(status.body.publicKey, 'public');

  const bad = await invoke(router, '/subscriptions', 'post', { body: { subscription: subscriptionBody('https://example.test/push') } });
  assert.equal(bad.statusCode, 400);

  const created = await invoke(router, '/subscriptions', 'post', {
    body: { subscription: subscriptionBody(), prefs: { teams: ['ATL'] }, sleeperUserId: '123456', timeZone: 'America/Chicago' },
  });
  assert.equal(created.statusCode, 201);
  const auth = { authorization: `Bearer ${created.body.credential}` };
  const read = await invoke(router, '/subscriptions/me', 'get', { headers: auth });
  assert.deepEqual(read.body.prefs.teams, ['ATL']);
  assert.equal(read.body.sleeperUserId, '123456');

  const updated = await invoke(router, '/subscriptions/me', 'put', {
    headers: auth,
    body: { prefs: { ...read.body.prefs, teams: ['DAL'], leagues: { 99: true } } },
  });
  assert.deepEqual(updated.body.prefs.teams, ['DAL']);
  assert.deepEqual(updated.body.prefs.leagues, { 99: true });

  const denied = await invoke(router, '/subscriptions/me', 'put', { headers: { authorization: 'Bearer nope.nope' }, body: {} });
  assert.equal(denied.statusCode, 401);

  const removed = await invoke(router, '/subscriptions/me', 'delete', { headers: auth });
  assert.equal(removed.body.ok, true);
  assert.equal(store.getStats().subscriptions, 0);
  assert.equal(changes, 3);
});
