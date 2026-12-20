/* GridShift push handlers, loaded into the generated service worker through
 * workbox importScripts (vite.config.js). See docs/Push Notifications.md.
 *
 * Every push shows a notification: browsers revoke permission from sites that
 * receive pushes without showing one, so the server decides what to send.
 */
/* global clients */

const PUSH_DB = 'gridshift-push';
const PUSH_STORE = 'kv';
const ICON = '/icons/pwa-192x192.png';

function openPushDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PUSH_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(PUSH_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readPushValue(key) {
  const db = await openPushDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(PUSH_STORE, 'readonly').objectStore(PUSH_STORE).get(key);
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);
  });
}

function readPayload(event) {
  try {
    return event.data ? event.data.json() : null;
  } catch {
    return { title: 'GridShift', body: event.data ? event.data.text() : '' };
  }
}

function sameOriginUrl(value) {
  try {
    const url = new URL(value || '/', self.location.origin);
    return url.origin === self.location.origin ? url.href : self.location.origin + '/';
  } catch {
    return self.location.origin + '/';
  }
}

async function updateBadge() {
  if (!('setAppBadge' in self.navigator)) return;
  try {
    const open = await self.registration.getNotifications();
    if (open.length) await self.navigator.setAppBadge(open.length);
    else await self.navigator.clearAppBadge();
  } catch {
    // Badging is decoration; a failure must not block the notification.
  }
}

self.addEventListener('push', (event) => {
  const payload = readPayload(event) || {};
  const title = payload.title || 'GridShift';
  const options = {
    body: payload.body || '',
    tag: payload.tag || undefined,
    // A newer alert for the same game or matchup replaces the older one
    // quietly instead of buzzing again for every line.
    renotify: Boolean(payload.tag),
    icon: ICON,
    timestamp: Number(payload.ts) || Date.now(),
    data: { url: sameOriginUrl(payload.url) },
  };
  event.waitUntil(self.registration.showNotification(title, options).then(updateBadge));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data?.url || self.location.origin + '/';
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find((client) => client.url.startsWith(self.location.origin));
    if (existing) {
      await existing.focus();
      if ('navigate' in existing) {
        try {
          await existing.navigate(target);
        } catch {
          existing.postMessage({ type: 'gridshift:navigate', url: target });
        }
      }
    } else {
      await clients.openWindow(target);
    }
    await updateBadge();
  })());
});

self.addEventListener('notificationclose', (event) => {
  event.waitUntil(updateBadge());
});

// The push service rotated this browser's subscription. Re-register it with
// the same device credential so alerts keep arriving without a visit.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const credential = await readPushValue('credential');
    const publicKey = await readPushValue('publicKey');
    if (!credential || !publicKey) return;
    const padding = '='.repeat((4 - (publicKey.length % 4)) % 4);
    const raw = atob((publicKey + padding).replace(/-/g, '+').replace(/_/g, '/'));
    const applicationServerKey = Uint8Array.from(raw, (character) => character.charCodeAt(0));
    const subscription = event.newSubscription
      || await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
    await fetch('/api/push/subscriptions/me', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${credential}` },
      body: JSON.stringify({ subscription: subscription.toJSON() }),
    });
  })());
});
