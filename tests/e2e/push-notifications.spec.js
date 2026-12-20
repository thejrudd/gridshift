import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const APP_VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

// Push notifications (docs/Push Notifications.md). The browser push stack is
// replaced with a fake: the real one needs a service worker and a push
// service, which a dev server does not have.

const PUBLIC_KEY = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';

async function dismissWhatsNewIfPresent(page) {
  const dismiss = page.getByRole('button', { name: 'Dismiss' });
  try {
    await dismiss.waitFor({ state: 'visible', timeout: 4_000 });
    await dismiss.click();
  } catch {
    // Not shown for every profile.
  }
}

async function openAction(page, name) {
  const action = page.getByRole('button', { name, exact: true });
  const menu = page.getByRole('button', { name: 'Open menu' });
  await expect(action.or(menu).first()).toBeVisible();
  if (!(await action.isVisible()) && (await menu.isVisible())) await menu.click();
  await action.click();
}

test.beforeEach(async ({ page }) => {
  // Skip first-run onboarding and the What's New sheet.
  await page.addInitScript((version) => {
    localStorage.setItem('gridshift:onboardingTour', 'complete');
    localStorage.setItem('gridshift:installedVersion', version);
  }, APP_VERSION);
});

async function installFakePush(page) {
  await page.addInitScript(() => {
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/test-endpoint',
      toJSON() {
        return { endpoint: this.endpoint, keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) } };
      },
      unsubscribe: async () => true,
    };
    let subscribed = false;
    const pushManager = {
      getSubscription: async () => (subscribed ? subscription : null),
      subscribe: async () => { subscribed = true; return subscription; },
    };
    const registration = { pushManager };
    window.PushManager = function PushManager() {};
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        ready: Promise.resolve(registration),
        getRegistration: async () => registration,
        register: async () => registration,
        addEventListener() {},
        removeEventListener() {},
        controller: null,
      },
    });
    let permission = 'default';
    window.Notification = {
      get permission() { return permission; },
      requestPermission: async () => { permission = 'granted'; return permission; },
    };
  });
}

function serverPrefs(body = {}) {
  return {
    enabled: true,
    types: {},
    teams: [],
    games: [],
    leagues: {},
    quietHours: null,
    ...body,
  };
}

test('Notifications stay hidden when the server does not offer push', async ({ page }) => {
  await page.route('**/api/push/status', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ready: false, publicKey: null }),
  }));
  await page.goto('/statistics/scores');
  await dismissWhatsNewIfPresent(page);
  const menu = page.getByRole('button', { name: 'Open menu' });
  if (await menu.isVisible()) await menu.click();
  await expect(page.getByRole('button', { name: 'Guide', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Notifications', exact: true })).toHaveCount(0);
});

test('turning notifications on shows team, fantasy and quiet-hour controls', async ({ page }) => {
  await installFakePush(page);
  let saved = null;
  await page.route('**/api/push/status', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ready: true, publicKey: PUBLIC_KEY }),
  }));
  await page.route('**/api/push/subscriptions', (route) => {
    const body = route.request().postDataJSON();
    saved = body;
    return route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, credential: 'id.secret', prefs: serverPrefs(body.prefs), sleeperUserId: null, timeZone: body.timeZone }),
    });
  });
  await page.route('**/api/push/subscriptions/me', (route) => {
    const body = route.request().postDataJSON() ?? {};
    return route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, prefs: serverPrefs(body.prefs) }),
    });
  });

  await page.goto('/statistics/scores');
  await dismissWhatsNewIfPresent(page);
  await openAction(page, 'Notifications');
  const dialog = page.getByRole('dialog', { name: 'Notifications' });
  await expect(dialog).toBeVisible();

  const master = dialog.getByRole('switch', { name: 'Notifications' });
  await expect(master).toHaveAttribute('aria-checked', 'false');
  await master.click();
  await expect(master).toHaveAttribute('aria-checked', 'true');
  expect(saved.subscription.endpoint).toContain('fcm.googleapis.com');

  await expect(dialog.getByRole('switch', { name: 'Scores', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByRole('switch', { name: 'Kickoffs' })).toHaveAttribute('aria-checked', 'false');
  const falcons = dialog.getByRole('button', { name: 'Atlanta Falcons' });
  await falcons.click();
  await expect(falcons).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByText('Connect Sleeper to get alerts for your starters.')).toBeVisible();

  await dialog.getByRole('switch', { name: 'Quiet hours' }).click();
  const from = dialog.getByLabel('From');
  await expect(from).toBeVisible();
  expect(await from.evaluate((input) => Number.parseFloat(getComputedStyle(input).fontSize))).toBeGreaterThanOrEqual(16);
  await expect(dialog.getByRole('button', { name: 'Send test' })).toBeVisible();
});

test.describe('iPhone Safari tab', () => {
  test.use({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  });

  test('asks the user to add GridShift to the Home Screen first', async ({ page }) => {
    await page.addInitScript(() => {
      delete window.PushManager;
    });
    await page.route('**/api/push/status', (route) => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ready: true, publicKey: PUBLIC_KEY }),
    }));
    await page.goto('/statistics/scores');
    await dismissWhatsNewIfPresent(page);
    await openAction(page, 'Notifications');
    const dialog = page.getByRole('dialog', { name: 'Notifications' });
    await expect(dialog.getByText('Add GridShift to your Home Screen')).toBeVisible();
    await expect(dialog.getByRole('switch', { name: 'Notifications' })).toHaveCount(0);
  });
});
