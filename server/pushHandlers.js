import express from 'express';
import { isValidTimeZone, normalizePushPreferences } from '../src/utils/pushPreferences.js';
import { getPushAvailability } from './pushConfig.js';

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 30;
const MAX_ENDPOINT_LENGTH = 2_048;
const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;
const SLEEPER_USER_ID = /^\d{1,24}$/;

// The server POSTs to the subscription endpoint, so an arbitrary URL would be
// a request-forgery hole. Only the browsers' own push services are accepted.
const PUSH_SERVICE_HOSTS = Object.freeze([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
]);
const PUSH_SERVICE_SUFFIXES = Object.freeze([
  '.push.apple.com',
  '.notify.windows.com',
  '.push.services.mozilla.com',
]);

function httpError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export function isAllowedPushEndpoint(value) {
  if (typeof value !== 'string' || value.length > MAX_ENDPOINT_LENGTH) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_SERVICE_HOSTS.includes(host) || PUSH_SERVICE_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export function parsePushSubscription(raw) {
  const endpoint = raw?.endpoint;
  const p256dh = raw?.keys?.p256dh;
  const auth = raw?.keys?.auth;
  if (!isAllowedPushEndpoint(endpoint)) throw httpError('This browser push service is not supported.');
  if (typeof p256dh !== 'string' || !BASE64URL.test(p256dh) || p256dh.length < 80 || p256dh.length > 100) {
    throw httpError('The push subscription key is invalid.');
  }
  if (typeof auth !== 'string' || !BASE64URL.test(auth) || auth.length < 16 || auth.length > 32) {
    throw httpError('The push subscription key is invalid.');
  }
  return { endpoint, keys: { p256dh, auth } };
}

function parseSleeperUserId(value) {
  if (value == null || value === '') return null;
  const id = String(value).trim();
  if (!SLEEPER_USER_ID.test(id)) throw httpError('The Sleeper user ID is invalid.');
  return id;
}

function parseTimeZone(value) {
  return isValidTimeZone(value) ? value : 'UTC';
}

function readCredential(req) {
  const header = String(req.get('authorization') ?? '');
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : null;
}

function publicSubscription(subscription) {
  return {
    prefs: subscription.prefs,
    sleeperUserId: subscription.sleeperUserId,
    timeZone: subscription.timeZone,
  };
}

export function createPushRouter({
  config,
  store = null,
  dispatcher = null,
  gateway = null,
  onSubscriptionsChanged = () => {},
  now = () => Date.now(),
} = {}) {
  const router = express.Router();
  const buckets = new Map();

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  function availability() {
    return getPushAvailability({ config, gateway, store });
  }

  function requireReady() {
    if (!availability().ready) throw httpError('Notifications are not available on this server.', 503);
  }

  function rateLimit(req) {
    const timestamp = now();
    const key = req.ip ?? 'unknown';
    const bucket = buckets.get(key);
    if (!bucket || timestamp - bucket.startedAt >= RATE_WINDOW_MS) {
      buckets.set(key, { startedAt: timestamp, count: 1 });
      if (buckets.size > 10_000) {
        for (const [bucketKey, value] of buckets) {
          if (timestamp - value.startedAt >= RATE_WINDOW_MS) buckets.delete(bucketKey);
        }
      }
      return;
    }
    bucket.count += 1;
    if (bucket.count > RATE_MAX_REQUESTS) throw httpError('Too many notification requests. Try again in a minute.', 429);
  }

  function authenticate(req) {
    const subscription = store.authenticate(readCredential(req));
    if (!subscription) throw httpError('This browser is not subscribed.', 401);
    return subscription;
  }

  function send(res, error, fallback) {
    const status = Number(error?.statusCode) || 500;
    if (status >= 500 && status !== 503) console.error('Push route failed:', error?.message ?? error);
    res.status(status).json({ ok: false, error: status >= 500 && status !== 503 ? fallback : error?.message ?? fallback });
  }

  router.get('/status', (_req, res) => {
    const status = availability();
    res.json({
      ok: true,
      ready: status.ready,
      publicKey: status.ready ? config.vapidPublicKey : null,
    });
  });

  router.post('/subscriptions', (req, res) => {
    try {
      requireReady();
      rateLimit(req);
      const parsed = parsePushSubscription(req.body?.subscription);
      const { subscription, secret } = store.upsertSubscription({
        ...parsed,
        prefs: normalizePushPreferences(req.body?.prefs, { now: now() }),
        sleeperUserId: parseSleeperUserId(req.body?.sleeperUserId),
        timeZone: parseTimeZone(req.body?.timeZone),
      });
      onSubscriptionsChanged();
      res.status(201).json({ ok: true, credential: `${subscription.id}.${secret}`, ...publicSubscription(subscription) });
    } catch (error) {
      send(res, error, 'Could not turn on notifications.');
    }
  });

  router.get('/subscriptions/me', (req, res) => {
    try {
      requireReady();
      rateLimit(req);
      res.json({ ok: true, ...publicSubscription(authenticate(req)) });
    } catch (error) {
      send(res, error, 'Could not load notification settings.');
    }
  });

  router.put('/subscriptions/me', (req, res) => {
    try {
      requireReady();
      rateLimit(req);
      const current = authenticate(req);
      const moved = req.body?.subscription ? parsePushSubscription(req.body.subscription) : null;
      const updated = store.updateSubscription(current.id, {
        prefs: req.body?.prefs === undefined ? undefined : normalizePushPreferences(req.body.prefs, { now: now() }),
        sleeperUserId: req.body?.sleeperUserId === undefined ? undefined : parseSleeperUserId(req.body.sleeperUserId),
        timeZone: req.body?.timeZone === undefined ? undefined : parseTimeZone(req.body.timeZone),
        endpoint: moved?.endpoint ?? null,
        keys: moved?.keys ?? null,
      });
      if (!updated) throw httpError('This browser is not subscribed.', 401);
      onSubscriptionsChanged();
      res.json({ ok: true, ...publicSubscription(updated) });
    } catch (error) {
      send(res, error, 'Could not save notification settings.');
    }
  });

  router.delete('/subscriptions/me', (req, res) => {
    try {
      rateLimit(req);
      if (!store) throw httpError('Notifications are not available on this server.', 503);
      const current = authenticate(req);
      store.removeSubscription(current.id);
      onSubscriptionsChanged();
      res.json({ ok: true });
    } catch (error) {
      send(res, error, 'Could not turn off notifications.');
    }
  });

  router.post('/subscriptions/me/test', async (req, res) => {
    try {
      requireReady();
      rateLimit(req);
      const current = authenticate(req);
      const delivered = await dispatcher.sendTest(current);
      res.status(delivered ? 200 : 502).json(delivered
        ? { ok: true }
        : { ok: false, error: 'The test alert could not be delivered. Turn notifications off and on again.' });
    } catch (error) {
      send(res, error, 'Could not send a test alert.');
    }
  });

  return router;
}
