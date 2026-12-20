import webpush from 'web-push';
import {
  PUSH_TYPE_BY_ID,
  getLocalDay,
  isInQuietHours,
  isPushTypeEnabled,
} from '../src/utils/pushPreferences.js';

const MAX_BODY_LINES = 4;
const MAX_LINE_LENGTH = 160;
const HELD_MAX_AGE_MS = 12 * 60 * 60 * 1_000;
const LIVE_TTL_SECONDS = 15 * 60;
const SUMMARY_TTL_SECONDS = 12 * 60 * 60;

function clip(value, max = MAX_LINE_LENGTH) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Push service "Topic" header: at most 32 URL-safe characters. */
export function toPushTopic(tag) {
  return String(tag ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined;
}

function isSummaryType(type) {
  return /\.(final|matchupFinal|windowUpdate|quarter|starterOut)$/.test(type);
}

/**
 * Turn one subscription's buffered events into notifications: one per collapse
 * tag. A fantasy line for a play that also produced an NFL alert joins the NFL
 * notification instead of sending its own (overlap merge).
 */
export function buildNotifications(events = []) {
  const groups = new Map();
  const nflPlayGroups = new Map();
  const ordered = [...events].sort((left, right) => (left.at ?? 0) - (right.at ?? 0));

  ordered.forEach((event) => {
    if (event.type.startsWith('nfl.') && event.playKey) nflPlayGroups.set(event.playKey, event.tag);
  });

  ordered.forEach((event) => {
    const mergedTag = event.type.startsWith('fantasy.') && event.playKey ? nflPlayGroups.get(event.playKey) : null;
    const tag = mergedTag ?? event.tag;
    const group = groups.get(tag) ?? { tag, events: [], lines: [] };
    group.events.push(event);
    if (event.line && !group.lines.includes(event.line)) group.lines.push(event.line);
    groups.set(tag, group);
  });

  return [...groups.values()].map((group) => {
    const anchor = group.events.find((event) => event.tag === group.tag) ?? group.events.at(-1);
    const latestTitled = [...group.events].reverse().find((event) => event.tag === group.tag && event.title) ?? anchor;
    const lines = group.lines.map((line) => clip(line));
    const shown = lines.slice(-MAX_BODY_LINES);
    const hidden = lines.length - shown.length;
    const summary = group.events.every((event) => isSummaryType(event.type));
    return {
      tag: group.tag,
      title: clip(latestTitled.title, 80),
      body: [...(hidden > 0 ? [`+${hidden} earlier`] : []), ...shown].join('\n'),
      url: latestTitled.url ?? anchor.url ?? '/',
      keys: group.events.map((event) => event.key),
      types: [...new Set(group.events.map((event) => event.type))],
      summary,
      capExempt: group.events.every((event) => PUSH_TYPE_BY_ID.get(event.type)?.capExempt),
    };
  });
}

export function createPushDispatcher({
  store,
  config,
  sender = webpush,
  now = () => Date.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  logger = console,
} = {}) {
  if (!store) throw new Error('A push store is required.');
  const vapidDetails = {
    subject: config.subject,
    publicKey: config.vapidPublicKey,
    privateKey: config.vapidPrivateKey,
  };
  const buffers = new Map();
  const held = new Map();
  const stats = { sent: 0, failed: 0, removed: 0, dropped: 0 };
  let active = 0;
  const waiting = [];

  async function withSlot(task) {
    if (active >= config.sendConcurrency) await new Promise((resolve) => waiting.push(resolve));
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  }

  async function deliver(subscription, notification) {
    const payload = JSON.stringify({
      title: notification.title,
      body: notification.body,
      tag: notification.tag,
      url: notification.url,
      ts: now(),
    });
    return withSlot(async () => {
      try {
        await sender.sendNotification(
          { endpoint: subscription.endpoint, keys: subscription.keys },
          payload,
          {
            vapidDetails,
            TTL: notification.summary ? SUMMARY_TTL_SECONDS : LIVE_TTL_SECONDS,
            urgency: notification.summary ? 'normal' : 'high',
            topic: toPushTopic(notification.tag),
          },
        );
        stats.sent += 1;
        store.recordDelivery(subscription.id, true);
        return true;
      } catch (error) {
        const status = Number(error?.statusCode);
        if (status === 404 || status === 410) {
          // The browser unsubscribed or the push service expired it.
          stats.removed += 1;
          store.removeSubscription(subscription.id);
        } else {
          stats.failed += 1;
          store.recordDelivery(subscription.id, false);
          logger.warn?.(`Push delivery failed (${Number.isFinite(status) ? status : 'network'}).`);
        }
        return false;
      }
    });
  }

  /** Apply the daily cap. Returns the notifications that may send, plus a cap notice when the cap is first reached. */
  function applyCap(subscription, notifications) {
    const day = getLocalDay(now(), subscription.timeZone);
    let count = subscription.capDay === day ? subscription.capCount : 0;
    let notified = subscription.capDay === day ? subscription.capNotified : false;
    const allowed = [];
    notifications.forEach((notification) => {
      if (notification.capExempt) {
        allowed.push(notification);
        return;
      }
      if (count < config.dailyCap) {
        count += 1;
        allowed.push(notification);
        return;
      }
      stats.dropped += 1;
      if (!notified) {
        notified = true;
        allowed.push({
          tag: 'daily-limit',
          title: 'Daily alert limit reached',
          body: 'You still get quarter results, matchup updates, and final scores today.',
          url: '/',
          keys: [],
          types: [],
          summary: true,
          capExempt: true,
        });
      }
    });
    store.setCap(subscription.id, { day, count, notified });
    return allowed;
  }

  async function flush(subscriptionId) {
    const buffer = buffers.get(subscriptionId);
    buffers.delete(subscriptionId);
    if (!buffer?.events.length) return [];
    const subscription = store.getSubscription(subscriptionId);
    if (!subscription) return [];

    let events = buffer.events.filter((event) => isPushTypeEnabled(subscription.prefs, event.type)
      && !store.hasSent(subscription.id, event.key));
    if (!events.length) return [];

    if (isInQuietHours(subscription.prefs.quietHours, now(), subscription.timeZone)) {
      const keep = events.filter((event) => PUSH_TYPE_BY_ID.get(event.type)?.holdInQuietHours);
      stats.dropped += events.length - keep.length;
      store.markSent(subscription.id, events.filter((event) => !keep.includes(event)).map((event) => event.key));
      if (keep.length) held.set(subscription.id, [...(held.get(subscription.id) ?? []), ...keep]);
      return [];
    }

    const notifications = applyCap(subscription, buildNotifications(events));
    store.markSent(subscription.id, events.map((event) => event.key));
    const results = await Promise.all(notifications.map((notification) => deliver(subscription, notification)));
    return notifications.map((notification, index) => ({ ...notification, delivered: results[index] }));
  }

  /** Queue an event for one subscription. Events inside one batch window merge. */
  function enqueue(subscriptionId, event) {
    if (!event?.key || !event.type) return;
    const buffer = buffers.get(subscriptionId) ?? { events: [], timer: null };
    if (buffer.events.some((queued) => queued.key === event.key)) return;
    buffer.events.push({ ...event, at: event.at ?? now() });
    if (!buffer.timer) {
      buffer.timer = config.batchWindowMs > 0
        ? setTimer(() => { flush(subscriptionId).catch((error) => logger.error?.('Push flush failed:', error?.message ?? error)); }, config.batchWindowMs)
        : null;
      buffer.timer?.unref?.();
    }
    buffers.set(subscriptionId, buffer);
    if (config.batchWindowMs <= 0) {
      flush(subscriptionId).catch((error) => logger.error?.('Push flush failed:', error?.message ?? error));
    }
  }

  /** Release held summaries once a subscriber's quiet hours end. */
  async function releaseHeld() {
    const tasks = [];
    for (const [subscriptionId, events] of held) {
      const subscription = store.getSubscription(subscriptionId);
      if (!subscription) {
        held.delete(subscriptionId);
        continue;
      }
      if (isInQuietHours(subscription.prefs.quietHours, now(), subscription.timeZone)) continue;
      held.delete(subscriptionId);
      const fresh = events.filter((event) => now() - (event.at ?? 0) <= HELD_MAX_AGE_MS);
      if (!fresh.length) continue;
      const notifications = applyCap(subscription, buildNotifications(fresh));
      tasks.push(...notifications.map((notification) => deliver(subscription, notification)));
    }
    await Promise.all(tasks);
  }

  async function flushAll() {
    const ids = [...buffers.keys()];
    ids.forEach((id) => clearTimer(buffers.get(id)?.timer));
    return (await Promise.all(ids.map((id) => flush(id)))).flat();
  }

  async function sendTest(subscription) {
    return deliver(subscription, {
      tag: 'test',
      title: 'GridShift notifications are on',
      body: 'This is a test alert.',
      url: '/',
      summary: true,
    });
  }

  return {
    enqueue,
    flush,
    flushAll,
    releaseHeld,
    sendTest,
    getStats: () => ({ ...stats, buffered: buffers.size, held: held.size }),
  };
}
