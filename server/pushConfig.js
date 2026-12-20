import process from 'node:process';
import { PUSH_LIMITS } from '../src/utils/pushPreferences.js';

const DEFAULT_DATA_DIR = '/data';
// Apple's push service rejects a VAPID subject that is not a mailto: or
// https: URL. The project page is a valid default for self-hosters.
const DEFAULT_SUBJECT = 'https://github.com/thejrudd/gridshift';

function hasValue(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function parseIntBounded(value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function normalizeSubject(value) {
  const subject = String(value ?? '').trim();
  return /^(mailto:|https:\/\/)/i.test(subject) ? subject : DEFAULT_SUBJECT;
}

/**
 * Push needs VAPID keys. Whether it is *offered* also needs a play-by-play
 * provider key: see `getPushAvailability`.
 */
export function getPushConfig({ env = process.env } = {}) {
  const vapidPublicKey = hasValue(env.GRIDSHIFT_PUSH_VAPID_PUBLIC_KEY) ? env.GRIDSHIFT_PUSH_VAPID_PUBLIC_KEY.trim() : null;
  const vapidPrivateKey = hasValue(env.GRIDSHIFT_PUSH_VAPID_PRIVATE_KEY) ? env.GRIDSHIFT_PUSH_VAPID_PRIVATE_KEY.trim() : null;
  const disabled = String(env.GRIDSHIFT_PUSH_ENABLED ?? 'true').trim().toLowerCase() === 'false';
  return Object.freeze({
    enabled: !disabled && Boolean(vapidPublicKey && vapidPrivateKey),
    vapidPublicKey,
    vapidPrivateKey,
    subject: normalizeSubject(env.GRIDSHIFT_PUSH_SUBJECT),
    dataDir: String(env.GRIDSHIFT_PUSH_DATA_DIR ?? env.GRIDSHIFT_STATS_DATA_DIR ?? DEFAULT_DATA_DIR).trim() || DEFAULT_DATA_DIR,
    batchWindowMs: parseIntBounded(env.GRIDSHIFT_PUSH_BATCH_WINDOW_MS, 45_000, { min: 0, max: 5 * 60_000 }),
    dailyCap: parseIntBounded(env.GRIDSHIFT_PUSH_DAILY_CAP, PUSH_LIMITS.dailyCapDefault, { min: 5, max: 1_000 }),
    watchIntervalMs: parseIntBounded(env.GRIDSHIFT_PUSH_WATCH_INTERVAL_MS, 8_000, { min: 3_000, max: 120_000 }),
    leagueRefreshMs: parseIntBounded(env.GRIDSHIFT_PUSH_LEAGUE_REFRESH_MS, 10 * 60_000, { min: 60_000, max: 6 * 60 * 60_000 }),
    minRemainingRpm: parseIntBounded(env.GRIDSHIFT_PUSH_MIN_REMAINING_RPM, 20, { min: 1 }),
    sendConcurrency: parseIntBounded(env.GRIDSHIFT_PUSH_SEND_CONCURRENCY, 8, { min: 1, max: 64 }),
    maxSubscriptions: parseIntBounded(env.GRIDSHIFT_PUSH_MAX_SUBSCRIPTIONS, 20_000, { min: 1 }),
  });
}

/**
 * Push is offered only with VAPID keys, a working store, and a provider key
 * that includes play-by-play. Without play-by-play the alerts this feature
 * promises (turnovers, big plays, starters' plays) cannot be produced, so the
 * whole feature hides instead of degrading.
 */
export function getPushAvailability({ config, gateway, store } = {}) {
  const playsReady = Boolean(gateway?.supports?.('plays') && gateway?.supports?.('games'));
  return {
    ready: Boolean(config?.enabled && store && playsReady),
    keysConfigured: Boolean(config?.enabled),
    storeReady: Boolean(store),
    playsReady,
  };
}
