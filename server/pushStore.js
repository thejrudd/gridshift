import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizePushPreferences } from '../src/utils/pushPreferences.js';

const DATABASE_FILENAME = 'push.sqlite';
const SENT_EVENT_TTL_MS = 14 * 24 * 60 * 60 * 1_000;
const WATCH_STATE_TTL_MS = 3 * 24 * 60 * 60 * 1_000;
// A subscription that has not delivered for this long is gone in practice.
const STALE_SUBSCRIPTION_MS = 60 * 24 * 60 * 60 * 1_000;
const MAX_FAILURES = 20;

export function hashSecret(value) {
  return crypto.createHash('sha256').update(String(value ?? '')).digest('hex');
}

function hashEndpoint(endpoint) {
  return hashSecret(`endpoint:${endpoint}`);
}

function safeTimingEqual(left, right) {
  const a = Buffer.from(String(left ?? ''), 'utf8');
  const b = Buffer.from(String(right ?? ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function parseJson(value, fallback) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function rowToSubscription(row, now) {
  if (!row) return null;
  return {
    id: row.id,
    endpoint: row.endpoint,
    keys: { p256dh: row.p256dh, auth: row.auth },
    prefs: normalizePushPreferences(parseJson(row.prefs_json, {}), { now: now() }),
    sleeperUserId: row.sleeper_user_id ?? null,
    timeZone: row.time_zone ?? 'UTC',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastSuccessAt: row.last_success_at ?? null,
    failureCount: row.failure_count ?? 0,
    capDay: row.cap_day ?? null,
    capCount: row.cap_count ?? 0,
    capNotified: row.cap_notified === 1,
  };
}

/**
 * SQLite store for push subscriptions, sent-event dedupe keys, and the
 * watcher's per-game progress. The device secret is stored only as a hash.
 */
export function createPushStore({ config, now = () => Date.now(), Database = DatabaseSync, randomBytes = crypto.randomBytes } = {}) {
  if (!config?.enabled) throw new Error('Push store cannot be created while push is disabled.');
  let db;
  if (config.dataDir === ':memory:') {
    db = new Database(':memory:');
  } else {
    fs.mkdirSync(config.dataDir, { recursive: true });
    db = new Database(path.join(config.dataDir, DATABASE_FILENAME));
  }
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY,
      endpoint_hash TEXT NOT NULL UNIQUE,
      endpoint TEXT NOT NULL,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      secret_hash TEXT NOT NULL,
      prefs_json TEXT NOT NULL,
      sleeper_user_id TEXT,
      time_zone TEXT NOT NULL DEFAULT 'UTC',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_success_at INTEGER,
      failure_count INTEGER NOT NULL DEFAULT 0,
      cap_day TEXT,
      cap_count INTEGER NOT NULL DEFAULT 0,
      cap_notified INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sent_events (
      subscription_id TEXT NOT NULL,
      event_key TEXT NOT NULL,
      sent_at INTEGER NOT NULL,
      PRIMARY KEY (subscription_id, event_key)
    );
    CREATE INDEX IF NOT EXISTS sent_events_time_idx ON sent_events (sent_at);
    CREATE TABLE IF NOT EXISTS watch_state (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  const statements = {
    byEndpoint: db.prepare('SELECT * FROM subscriptions WHERE endpoint_hash = ?'),
    byId: db.prepare('SELECT * FROM subscriptions WHERE id = ?'),
    all: db.prepare('SELECT * FROM subscriptions'),
    count: db.prepare('SELECT COUNT(*) AS total FROM subscriptions'),
    insert: db.prepare(`INSERT INTO subscriptions
      (id, endpoint_hash, endpoint, p256dh, auth, secret_hash, prefs_json, sleeper_user_id, time_zone, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    replaceKeys: db.prepare(`UPDATE subscriptions
      SET p256dh = ?, auth = ?, secret_hash = ?, prefs_json = ?, sleeper_user_id = ?, time_zone = ?, updated_at = ?, failure_count = 0
      WHERE id = ?`),
    update: db.prepare(`UPDATE subscriptions
      SET prefs_json = ?, sleeper_user_id = ?, time_zone = ?, updated_at = ? WHERE id = ?`),
    moveEndpoint: db.prepare(`UPDATE subscriptions
      SET endpoint_hash = ?, endpoint = ?, p256dh = ?, auth = ?, updated_at = ?, failure_count = 0 WHERE id = ?`),
    remove: db.prepare('DELETE FROM subscriptions WHERE id = ?'),
    removeSent: db.prepare('DELETE FROM sent_events WHERE subscription_id = ?'),
    success: db.prepare('UPDATE subscriptions SET last_success_at = ?, failure_count = 0 WHERE id = ?'),
    failure: db.prepare('UPDATE subscriptions SET failure_count = failure_count + 1 WHERE id = ?'),
    cap: db.prepare('UPDATE subscriptions SET cap_day = ?, cap_count = ?, cap_notified = ? WHERE id = ?'),
    hasSent: db.prepare('SELECT 1 FROM sent_events WHERE subscription_id = ? AND event_key = ?'),
    markSent: db.prepare('INSERT OR IGNORE INTO sent_events (subscription_id, event_key, sent_at) VALUES (?, ?, ?)'),
    pruneSent: db.prepare('DELETE FROM sent_events WHERE sent_at < ?'),
    pruneStale: db.prepare(`DELETE FROM subscriptions
      WHERE failure_count >= ? OR COALESCE(last_success_at, created_at) < ?`),
    getState: db.prepare('SELECT value_json FROM watch_state WHERE key = ?'),
    setState: db.prepare(`INSERT INTO watch_state (key, value_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`),
    pruneState: db.prepare('DELETE FROM watch_state WHERE updated_at < ?'),
  };

  function newSecret() {
    return randomBytes(32).toString('base64url');
  }

  /**
   * Create a subscription, or take over the row for an endpoint this browser
   * already registered. The endpoint itself is a capability only its browser
   * holds, so re-registering rotates the device secret.
   */
  function upsertSubscription({ endpoint, keys, prefs, sleeperUserId = null, timeZone = 'UTC' }) {
    const timestamp = now();
    const secret = newSecret();
    const prefsJson = JSON.stringify(normalizePushPreferences(prefs, { now: timestamp }));
    const existing = statements.byEndpoint.get(hashEndpoint(endpoint));
    if (existing) {
      statements.replaceKeys.run(keys.p256dh, keys.auth, hashSecret(secret), prefsJson, sleeperUserId, timeZone, timestamp, existing.id);
      return { subscription: rowToSubscription(statements.byId.get(existing.id), now), secret, created: false };
    }
    if (Number(statements.count.get()?.total ?? 0) >= config.maxSubscriptions) {
      const error = new Error('This server has reached its notification limit.');
      error.statusCode = 503;
      throw error;
    }
    const id = randomBytes(16).toString('base64url');
    statements.insert.run(id, hashEndpoint(endpoint), endpoint, keys.p256dh, keys.auth, hashSecret(secret), prefsJson, sleeperUserId, timeZone, timestamp, timestamp);
    return { subscription: rowToSubscription(statements.byId.get(id), now), secret, created: true };
  }

  /** Resolve "<id>.<secret>" to a subscription, or null. */
  function authenticate(credential) {
    const value = String(credential ?? '');
    const dot = value.indexOf('.');
    if (dot <= 0) return null;
    const id = value.slice(0, dot);
    const secret = value.slice(dot + 1);
    const row = statements.byId.get(id);
    if (!row || !safeTimingEqual(row.secret_hash, hashSecret(secret))) return null;
    return rowToSubscription(row, now);
  }

  function updateSubscription(id, { prefs, sleeperUserId, timeZone, endpoint = null, keys = null }) {
    const current = rowToSubscription(statements.byId.get(id), now);
    if (!current) return null;
    const timestamp = now();
    if (endpoint && keys && endpoint !== current.endpoint) {
      const taken = statements.byEndpoint.get(hashEndpoint(endpoint));
      if (taken && taken.id !== id) {
        statements.removeSent.run(taken.id);
        statements.remove.run(taken.id);
      }
      statements.moveEndpoint.run(hashEndpoint(endpoint), endpoint, keys.p256dh, keys.auth, timestamp, id);
    }
    statements.update.run(
      JSON.stringify(normalizePushPreferences(prefs ?? current.prefs, { now: timestamp })),
      sleeperUserId === undefined ? current.sleeperUserId : sleeperUserId,
      timeZone ?? current.timeZone,
      timestamp,
      id,
    );
    return rowToSubscription(statements.byId.get(id), now);
  }

  function removeSubscription(id) {
    statements.removeSent.run(id);
    return Number(statements.remove.run(id)?.changes ?? 0) > 0;
  }

  function listSubscriptions() {
    return statements.all.all().map((row) => rowToSubscription(row, now));
  }

  function getSubscription(id) {
    return rowToSubscription(statements.byId.get(id), now);
  }

  function recordDelivery(id, ok) {
    if (ok) statements.success.run(now(), id);
    else statements.failure.run(id);
  }

  function setCap(id, { day, count, notified }) {
    statements.cap.run(day, count, notified ? 1 : 0, id);
  }

  function hasSent(id, eventKey) {
    return Boolean(statements.hasSent.get(id, eventKey));
  }

  function markSent(id, eventKeys = []) {
    const timestamp = now();
    eventKeys.forEach((key) => statements.markSent.run(id, key, timestamp));
  }

  function getWatchState(key) {
    return parseJson(statements.getState.get(key)?.value_json, null);
  }

  function setWatchState(key, value) {
    statements.setState.run(key, JSON.stringify(value), now());
  }

  function prune() {
    const timestamp = now();
    statements.pruneSent.run(timestamp - SENT_EVENT_TTL_MS);
    statements.pruneState.run(timestamp - WATCH_STATE_TTL_MS);
    statements.pruneStale.run(MAX_FAILURES, timestamp - STALE_SUBSCRIPTION_MS);
  }

  function getStats() {
    return { subscriptions: Number(statements.count.get()?.total ?? 0) };
  }

  function close() {
    db.close();
  }

  return {
    upsertSubscription,
    authenticate,
    updateSubscription,
    removeSubscription,
    listSubscriptions,
    getSubscription,
    recordDelivery,
    setCap,
    hasSent,
    markSent,
    getWatchState,
    setWatchState,
    prune,
    getStats,
    close,
  };
}
