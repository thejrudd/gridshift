import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { installTradeFixtures } from './tradeTestHarness.js';

test.setTimeout(60_000);

async function hold(page, control) {
  const { x, y, width, height } = await control.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
}

test('real search button gives feedback and opens search once released', async ({ page }) => {
  await installTradeFixtures(page);
  await page.route('https://site.api.espn.com/**/scoreboard*', (route) => route.abort());
  await page.route('**/api/statistics/scores/espn-week?*', (route) => route.fulfill({ status: 503 }));
  await page.goto('/fantasy/rosters?team=1', { waitUntil: 'domcontentloaded' });
  const search = page.getByRole('button', { name: 'Search GridShift', exact: true });
  await expect(search).toBeVisible({ timeout: 20_000 });
  await hold(page, search);
  await expect(search).toHaveAttribute('data-pressing', 'button');
  await expect(search).toHaveCSS('scale', '0.97');
  const dialog = page.getByRole('dialog', { name: 'Search GridShift' });
  await expect(dialog).toBeHidden();
  await page.mouse.up();
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-pressing]')).toHaveCount(0);
});

test.describe('representative controls', () => {
  test.beforeEach(async ({ page }) => {
    const source = await readFile(new URL('../../src/utils/pressFeedback.js', import.meta.url), 'utf8');
    await page.route('**/press-feedback-fixture.js', (route) => route.fulfill({
      contentType: 'text/javascript',
      body: source + '\ninstallPressFeedback();',
    }));
    await page.route('**/press-feedback-fixture', (route) => route.fulfill({
      contentType: 'text/html',
      body: `
        <!doctype html>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <script type="module" src="/press-feedback-fixture.js"></script>
        <div role="tablist"><button type="button" role="tab" aria-selected="true">Fixture tab</button></div>
        <table><tbody><tr data-clickable="true" tabindex="0">
          <td>Fixture row</td><td><button type="button">Nested action</button></td>
          <td><button type="button" disabled>Disabled action</button></td>
        </tr></tbody></table>
        <button type="button" data-press="none">Opted out</button>
        <input aria-label="Fixture input">
        <div style="height:48px;overflow:auto" aria-label="Fixture scroller">
          <button type="button">Scrolling action</button>
          <div style="height:140px"></div>
        </div>
        <div role="dialog" aria-modal="true" aria-label="Fixture dialog" tabindex="-1" onclick="">
          <p>Dialog text</p>
          <button type="button">Dialog action</button>
        </div>
        <section aria-label="Fixture panel" tabindex="-1" onclick=""><p>Panel text</p></section>
        <button type="button" data-press="none" aria-label="Close fixture menu" style="position:fixed;inset:auto 0 0 auto;width:60px;height:60px;opacity:0"></button>
      `,
    }));
    await page.goto('/press-feedback-fixture');
  });

  test('rows and tabs translate without scaling, and nested actions take precedence', async ({ page }) => {
    const row = page.getByRole('row', { name: /Fixture row/ });
    const tab = page.getByRole('tab', { name: 'Fixture tab' });
    for (const [target, surface] of [[page.getByText('Fixture row'), row], [tab, tab]]) {
      await hold(page, target);
      await expect(surface).toHaveAttribute('data-pressing', 'row');
      await expect(surface).toHaveCSS('translate', '0px 1px');
      await expect(surface).toHaveCSS('scale', 'none');
      await page.mouse.up();
      await expect(page.locator('[data-pressing]')).toHaveCount(0);
    }

    const nested = page.getByRole('button', { name: 'Nested action' });
    await hold(page, nested);
    await expect(nested).toHaveAttribute('data-pressing', 'button');
    await expect(row).not.toHaveAttribute('data-pressing');
    await page.mouse.up();

    for (const control of [
      page.getByRole('button', { name: 'Disabled action' }),
      page.getByRole('button', { name: 'Opted out' }),
      page.getByRole('textbox', { name: 'Fixture input' }),
    ]) {
      await hold(page, control);
      await expect(page.locator('[data-pressing]')).toHaveCount(0);
      await page.mouse.up();
    }
  });

  test('empty space in a dialog or a focus-only panel gets no feedback, and its controls still do', async ({ page }) => {
    // React gives every element with onClick a native onclick, as onclick="" does here.
    for (const text of ['Dialog text', 'Panel text']) {
      await hold(page, page.getByText(text));
      await expect(page.locator('[data-pressing]')).toHaveCount(0);
      await page.mouse.up();
    }
    await hold(page, page.getByRole('button', { name: 'Close fixture menu' }));
    await expect(page.locator('[data-pressing]')).toHaveCount(0);
    await page.mouse.up();
    const action = page.getByRole('button', { name: 'Dialog action' });
    await hold(page, action);
    await expect(action).toHaveAttribute('data-pressing', 'button');
    await expect(page.getByRole('dialog', { name: 'Fixture dialog' })).not.toHaveAttribute('data-pressing');
    await page.mouse.up();
  });

  test('pointer cancellation and scrolling each clear a held press', async ({ page }) => {
    const control = page.getByRole('button', { name: 'Scrolling action' });
    await hold(page, control);
    await expect(control).toHaveAttribute('data-pressing', 'button');
    await control.dispatchEvent('pointercancel', { pointerId: 1, pointerType: 'mouse', isPrimary: true });
    await expect(page.locator('[data-pressing]')).toHaveCount(0);
    await page.mouse.up();

    await hold(page, control);
    await expect(control).toHaveAttribute('data-pressing', 'button');
    await page.mouse.wheel(0, 30);
    const scroller = page.getByLabel('Fixture scroller');
    await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(page.locator('[data-pressing]')).toHaveCount(0);
    await page.mouse.up();
  });

  test('touch movement clears feedback before release', async ({ page, context }, testInfo) => {
    test.skip(!testInfo.project.use.hasTouch, 'Touch emulation is required.');
    const control = page.getByRole('button', { name: 'Scrolling action' });
    const { x, y, width, height } = await control.boundingBox();
    const session = await context.newCDPSession(page);
    const touch = { x: x + width / 2, y: y + height / 2 };
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touch] });
    await expect(control).toHaveAttribute('data-pressing', 'button');
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ ...touch, y: touch.y - 40 }],
    });
    await expect(page.locator('[data-pressing]')).toHaveCount(0);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  });

  test('Space adds feedback while held and preserves native activation', async ({ page }) => {
    const control = page.getByRole('button', { name: 'Nested action' });
    await control.evaluate((element) => {
      element.addEventListener('click', () => {
        element.textContent = 'Activated';
      });
    });
    await control.focus();
    await page.keyboard.down('Space');
    await expect(control).toHaveAttribute('data-pressing', 'button');
    await expect(control).toBeFocused();
    await page.keyboard.up('Space');
    await expect(page.getByRole('button', { name: 'Activated' })).toBeFocused();
    await expect(page.locator('[data-pressing]')).toHaveCount(0);
  });

  test('reduced motion gives shade without moving or scaling', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const control = page.getByRole('button', { name: 'Nested action' });
    await hold(page, control);
    await expect(control).toHaveAttribute('data-pressing', 'button');
    await expect(control).toHaveCSS('box-shadow', /inset/);
    await expect(control).toHaveCSS('translate', 'none');
    await expect(control).toHaveCSS('scale', 'none');
    await page.mouse.up();
    await expect(page.locator('[data-pressing]')).toHaveCount(0);
  });
});
