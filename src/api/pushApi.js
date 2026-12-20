// Browser-to-server contract for push notifications (server/pushHandlers.js).

async function parse(response, fallbackMessage) {
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok || payload?.ok === false) {
    const error = new Error(payload?.error || fallbackMessage);
    error.status = response.status;
    throw error;
  }
  return payload ?? {};
}

function authHeaders(credential) {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Authorization: `Bearer ${credential}`,
  };
}

export async function getPushStatus({ signal } = {}) {
  const response = await fetch('/api/push/status', { headers: { Accept: 'application/json' }, signal });
  return parse(response, 'Could not check notifications.');
}

export async function createPushSubscription({ subscription, prefs, sleeperUserId, timeZone }) {
  const response = await fetch('/api/push/subscriptions', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription, prefs, sleeperUserId, timeZone }),
  });
  return parse(response, 'Could not turn on notifications.');
}

export async function getMyPushSubscription(credential) {
  const response = await fetch('/api/push/subscriptions/me', { headers: authHeaders(credential) });
  return parse(response, 'Could not load notification settings.');
}

export async function updateMyPushSubscription(credential, changes) {
  const response = await fetch('/api/push/subscriptions/me', {
    method: 'PUT',
    headers: authHeaders(credential),
    body: JSON.stringify(changes),
  });
  return parse(response, 'Could not save notification settings.');
}

export async function deleteMyPushSubscription(credential) {
  const response = await fetch('/api/push/subscriptions/me', { method: 'DELETE', headers: authHeaders(credential) });
  return parse(response, 'Could not turn off notifications.');
}

export async function sendTestPush(credential) {
  const response = await fetch('/api/push/subscriptions/me/test', { method: 'POST', headers: authHeaders(credential) });
  return parse(response, 'Could not send a test alert.');
}
