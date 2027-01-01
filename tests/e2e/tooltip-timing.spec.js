import { expect, test } from '@playwright/test';
import { installTradeFixtures } from './tradeTestHarness.js';

const tooltip = (page) => page.locator('#gridshift-title-tooltip[role="tooltip"]');

async function moveMouseTo(page, testId) {
  const { x, y, width, height } = await page.getByTestId(testId).boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
}

test.beforeEach(async ({ page }) => {
  await installTradeFixtures(page);
  await page.route('https://site.api.espn.com/**/scoreboard*', (route) => route.abort());
  await page.route('**/api/statistics/scores/espn-week?*', (route) => route.fulfill({ status: 503 }));
  await page.goto('/fantasy/rosters?team=1', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Search GridShift', exact: true })).toBeVisible();
  await page.evaluate(() => {
    const fixture = document.createElement('div');
    fixture.style.cssText = 'position:fixed;top:20%;left:10px;z-index:1000;background:white;color:black;padding:8px';
    fixture.innerHTML = `
      <button type="button" data-testid="fixture-start">Fixture start</button>
      <div data-tooltip-group>
        <button type="button" data-testid="first" title="First tip">First</button>
        <button type="button" data-testid="second" title="Second tip">Second</button>
        <div title="Outer tip">
          <button type="button" data-testid="inner" title="Inner tip"><span>Nested label</span></button>
        </div>
      </div>
      <div style="height:60px;overflow:auto" data-testid="fixture-scroll">
        <span data-tooltip-standalone data-testid="standalone" title="Help tip">Help</span>
        <button type="button" data-tooltip-standalone data-testid="action" title="Action tip">Action</button>
        <div style="height:160px"></div>
      </div>
    `;
    document.body.append(fixture);
    const action = fixture.querySelector('[data-testid="action"]');
    action.addEventListener('click', () => { action.textContent = 'Activated'; });
  });
  const clockStart = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time: clockStart });
  await page.clock.pauseAt(new Date(clockStart.getTime() + 1000));
});

test.describe('mouse and keyboard tooltips', () => {
  test.skip(({ hasTouch }) => hasTouch, 'Requires the desktop pointer and keyboard project');

  test('each neighbor waits a full 500 ms, even after a tooltip appears', async ({ page }) => {
    await moveMouseTo(page, 'first');
    await page.clock.runFor(499);
    await expect(tooltip(page)).toBeHidden();

    await moveMouseTo(page, 'second');
    await page.clock.runFor(499);
    await expect(tooltip(page)).toBeHidden();
    await page.clock.runFor(1);
    await expect(tooltip(page)).toHaveText('Second tip');

    await moveMouseTo(page, 'first');
    await expect(tooltip(page)).toBeHidden();
    await page.clock.runFor(499);
    await expect(tooltip(page)).toBeHidden();
    await page.clock.runFor(1);
    await expect(tooltip(page)).toHaveText('First tip');

    await moveMouseTo(page, 'inner');
    await page.clock.runFor(500);
    await expect(tooltip(page)).toHaveText('Inner tip');
  });

  test('nearby titles form a group and scrolling cancels a pending reveal', async ({ page }) => {
    await page.evaluate(() => document.querySelector('[data-tooltip-group]').removeAttribute('data-tooltip-group'));
    await moveMouseTo(page, 'first');
    await page.clock.runFor(499);
    await expect(tooltip(page)).toBeHidden();
    await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
    await page.clock.runFor(1);
    await expect(tooltip(page)).toBeHidden();
    await expect(page.getByTestId('first')).toHaveAttribute('title', 'First tip');
    await moveMouseTo(page, 'second');
    await page.clock.runFor(500);
    await expect(tooltip(page)).toHaveText('Second tip');
  });

  test('standalone hover and keyboard focus show immediately and dismissal clears the tooltip', async ({ page }) => {
    await moveMouseTo(page, 'standalone');
    await expect(tooltip(page)).toHaveText('Help tip');

    await page.getByTestId('fixture-scroll').evaluate((scroller) => {
      scroller.scrollTop = 20;
      scroller.dispatchEvent(new Event('scroll'));
    });
    await expect(tooltip(page)).toBeHidden();

    await moveMouseTo(page, 'fixture-start');
    await page.getByTestId('fixture-start').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('first')).toBeFocused();
    await expect(tooltip(page)).toHaveText('First tip');
    await page.keyboard.press('Escape');
    await expect(tooltip(page)).toBeHidden();
    await page.keyboard.press('Tab');
    await expect(tooltip(page)).toHaveText('Second tip');
  });

  test('removed targets cancel pending tips and title changes cannot leave stale text', async ({ page }) => {
    await moveMouseTo(page, 'first');
    await page.clock.runFor(499);
    await page.getByTestId('first').evaluate((target) => target.remove());
    await page.clock.runFor(1);
    await expect(tooltip(page)).toBeHidden();

    await moveMouseTo(page, 'fixture-start');
    await moveMouseTo(page, 'second');
    await page.clock.runFor(499);
    await page.getByTestId('second').evaluate((target) => { target.title = 'Updated tip'; });
    await page.clock.runFor(1);
    await expect(tooltip(page).filter({ hasText: 'Second tip' })).toBeHidden();

    await moveMouseTo(page, 'fixture-start');
    await moveMouseTo(page, 'second');
    await page.clock.runFor(500);
    await expect(tooltip(page)).toHaveText('Updated tip');
    await page.getByTestId('second').evaluate((target) => target.remove());
    await expect(tooltip(page)).toBeHidden();
  });
});

test('touch shows help for a label and activates a button on the first tap', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'Requires the mobile touch project');
  await page.getByTestId('standalone').tap();
  await expect(tooltip(page)).toHaveText('Help tip');

  const action = page.getByTestId('action');
  await action.tap();
  await expect(action).toHaveText('Activated');
  await expect(tooltip(page)).toBeHidden();
});
