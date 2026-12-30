// Player matchup drilldown — automated layout and interaction checks.
//
// Runs against tests/drilldown/harness (the real component, fixture data) in
// three viewports and both themes. Each phase is checked for:
//   • every design element present, and none of the removed legacy elements
//   • no horizontal overflow, no overlapping sections, charts fitting their
//     sections, and no colliding SVG labels
//   • hover / tap / keyboard reveals that are fully visible and unobscured
//   • linked filters, scrubbing, disclosures and callbacks working
//
// Run: npm run test:drilldown
import process from 'node:process';
import { test, expect } from '@playwright/test';
import { getLiveConfigStatus } from '../../server/liveHandlers.js';
import { createBalldontlieGateway } from '../../server/balldontlieGateway.js';

const THEMES = ['light', 'dark'];

const LEGACY_TEXT = [
  'What earned the points',
  'Season performance',
  'Full scoring breakdown',
  'by total season fantasy points',
  'Higher projected option',
  'Opponent sample & method',
  'No significant weather impact',
];

const EXPECTED = {
  pregame: {
    overline: 'Projected fantasy points',
    tiles: ['Season rank', 'Status'],
    sections: ['Projected stat line', 'Likely outcome', 'Recent form', 'Vs defense tier', 'Projection build', 'Better bench option'],
    disclosures: ['How projections work', 'Opponent sample'],
    rings: 0,
  },
  live: {
    overline: 'Fantasy points so far',
    tiles: ['Est. finish'],
    sections: ['Scoring pace', 'Scoring plays'],
    disclosures: ['Available estimate · 17.9', 'About play points'],
    rings: 4,
  },
  final: {
    overline: 'Final fantasy points',
    tiles: ['Week 7 finish', 'Season avg'],
    sections: ['Game flow', 'Points vs projection', 'Season trend', 'Usage', 'Next week'],
    disclosures: ['All scoring plays · 8', 'Available estimate · 17.9'],
    rings: 4,
  },
};

async function openDrilldown(page, { phase, theme = 'light', source = 'balldontlie', bdl = true, scores = false, position = null, week = null }) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', (message) => {
    // Remote logos and headshots may be unreachable in CI; everything else is a defect.
    if (message.type() === 'error' && !/Failed to load resource|net::ERR_/.test(message.text())) errors.push(message.text());
  });
  await page.goto(`/?phase=${phase}&theme=${theme}&source=${source}${bdl ? '' : '&bdl=0'}${scores ? '&scores=1' : ''}${position ? `&position=${position}` : ''}${week ? `&week=${week}` : ''}`);
  await expect(page.locator('.pmd-body')).toHaveAttribute('data-game-phase', phase);
  await page.evaluate(() => document.fonts?.ready);
  // Charts redraw once their container width is measured.
  await page.waitForTimeout(250);
  return errors;
}

const section = (page, title) => page.locator('.pdd-sec').filter({ has: page.locator('.pdd-sec__h > span:first-child', { hasText: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });

/** Geometry audit run inside the page; returns a list of human-readable problems. */
async function auditLayout(page) {
  return page.evaluate(() => {
    const problems = [];
    const describe = el => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}${el.textContent ? ` "${el.textContent.trim().slice(0, 40)}"` : ''}`;
    const panel = document.querySelector('.matchup-breakdown-dialog');
    const body = document.querySelector('.pmd-body');
    if (panel.scrollWidth > panel.clientWidth + 1) problems.push(`dialog scrolls horizontally (${panel.scrollWidth} > ${panel.clientWidth})`);
    if (body.scrollWidth > body.clientWidth + 1) problems.push(`body scrolls horizontally (${body.scrollWidth} > ${body.clientWidth})`);
    const bodyRect = body.getBoundingClientRect();

    // Nothing may spill past the dialog body's sides.
    document.querySelectorAll('.pdd-bd *').forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      if (rect.right > bodyRect.right + 1 || rect.left < bodyRect.left - 1) problems.push(`outside the dialog: ${describe(el)}`);
    });

    // Sections never overlap one another.
    const sections = [...document.querySelectorAll('.pdd-sec')];
    const boxes = sections.map(el => ({ el, rect: el.getBoundingClientRect() }));
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i].rect;
        const b = boxes[j].rect;
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (overlapX > 1 && overlapY > 1) problems.push(`sections overlap: ${describe(boxes[i].el.querySelector('.pdd-sec__h'))} / ${describe(boxes[j].el.querySelector('.pdd-sec__h'))}`);
      }
    }

    // Each chart and stat row stays inside its own section (no bleed across the column divider).
    sections.forEach((sec) => {
      const style = getComputedStyle(sec);
      const rect = sec.getBoundingClientRect();
      const left = rect.left + parseFloat(style.paddingLeft) - 1;
      const right = rect.right - parseFloat(style.paddingRight) + 1;
      sec.querySelectorAll('.pdd-chart, .pdd-hbs, .pdd-rings, .pdd-mk, .pdd-ds, .pmd-plays, .pmd-swap__b').forEach((child) => {
        const box = child.getBoundingClientRect();
        if (box.left < left || box.right > right) problems.push(`bleeds out of its section: ${describe(child)}`);
      });
      const heading = sec.querySelector('.pdd-sec__h');
      if (heading && heading.scrollWidth > heading.clientWidth + 1) problems.push(`heading overflows: ${describe(heading)}`);
    });

    // Hero tiles and stat labels never clip their text.
    document.querySelectorAll('.pdd-mk b, .pdd-hb__l, .pdd-rt__l, .pdd-dl, .pmd-big').forEach((el) => {
      if (el.scrollWidth > el.clientWidth + 1) problems.push(`text clipped: ${describe(el)}`);
    });

    // SVG labels never collide inside a chart.
    document.querySelectorAll('.pdd-svg').forEach((svg) => {
      const labels = [...svg.querySelectorAll('text')]
        .filter(text => text.textContent.trim())
        .map(text => ({ text: text.textContent.trim(), rect: text.getBoundingClientRect() }))
        .filter(item => item.rect.width && item.rect.height);
      for (let i = 0; i < labels.length; i += 1) {
        for (let j = i + 1; j < labels.length; j += 1) {
          const a = labels[i].rect;
          const b = labels[j].rect;
          const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (overlapX > 1.5 && overlapY > 1.5) problems.push(`chart labels collide: "${labels[i].text}" / "${labels[j].text}"`);
        }
      }
    });
    return problems;
  });
}

/**
 * Fraction of a revealed element that is actually visible: sample a grid of
 * points across it and hit-test each one. Covered or clipped points (by a
 * scroll container, a sibling or the viewport edge) do not count.
 */
async function visibleFraction(locator) {
  return locator.evaluate((el) => {
    const previous = el.style.getPropertyValue('pointer-events');
    // Reveals ignore the pointer; let hit testing see them for this check.
    el.style.setProperty('pointer-events', 'auto', 'important');
    const rect = el.getBoundingClientRect();
    let hits = 0;
    let total = 0;
    for (let ix = 0; ix < 5; ix += 1) {
      for (let iy = 0; iy < 5; iy += 1) {
        const x = rect.left + 6 + (rect.width - 12) * ix / 4;
        const y = rect.top + 6 + (rect.height - 12) * iy / 4;
        total += 1;
        const hit = document.elementFromPoint(x, y);
        if (hit && (hit === el || el.contains(hit))) hits += 1;
      }
    }
    el.style.setProperty('pointer-events', previous);
    return hits / total;
  });
}

async function expectUnobscured(locator, what) {
  await expect(locator, `${what} is shown`).toBeVisible();
  expect(await visibleFraction(locator), `${what} is fully visible and not covered or clipped`).toBe(1);
}

for (const theme of THEMES) {
  for (const phase of Object.keys(EXPECTED)) {
    test.describe(`${phase} · ${theme}`, () => {
      test('shows every design element and none of the legacy ones', async ({ page }, testInfo) => {
        const errors = await openDrilldown(page, { phase, theme });
        const expected = EXPECTED[phase];
        await expect(page.locator('.pdd-k > .pmd-eyebrow').first()).toHaveText(expected.overline);
        for (const tile of expected.tiles) await expect(page.locator('.pdd-k .pdd-mk .pmd-eyebrow', { hasText: tile }), `tile ${tile}`).toBeVisible();
        for (const title of expected.sections) await expect(section(page, title), `section ${title}`).toHaveCount(1);
        await expect(page.locator('.pmd-disc > details > summary')).toHaveText(expected.disclosures);
        await expect(page.locator('.pdd-bd > .pdd-rings > .pdd-rt')).toHaveCount(expected.rings);
        await expect(page.locator('.pmd-headline')).toHaveCount(0);
        const text = await page.locator('.matchup-breakdown-dialog').innerText();
        for (const legacy of LEGACY_TEXT) expect(text, `legacy element "${legacy}" is gone`).not.toContain(legacy);
        await testInfo.attach(`${phase}-${theme}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
        expect(errors).toEqual([]);
      });

      test('lays out cleanly: no overflow, overlap, bleed or label collisions', async ({ page }) => {
        await openDrilldown(page, { phase, theme });
        expect(await auditLayout(page)).toEqual([]);
      });
    });
  }
}

// The entrance must reach the dashboard itself, not only the header: each body
// row and evidence card lifts in on its own beat, and the bars, rings, columns
// and chart marks grow or fade in. Reduced motion turns all of it off.
const ENTRANCE_MARKS = {
  pregame: ['.pdd-hb__t i', '.pdd-pick .v', '.pdd-bar .v', '.pdd-hit .v', '.pdd-svg .pdd-in', '.pdd-ds__c i.is-on'],
  live: ['.pdd-ring .arc', '.pdd-svg .pdd-draw'],
  final: ['.pdd-ring .arc', '.pdd-svg .pdd-draw', '.pdd-hb__t i', '.pdd-pick .v'],
};

async function entranceAnimations(page, marks) {
  return page.evaluate((selectors) => {
    const named = el => getComputedStyle(el).animationName !== 'none';
    const rows = [...document.querySelectorAll('.pdd-bd > *:not(.pdd-cols), .pdd-cols > *:not(.pdd-col), .pdd-col > *')];
    return {
      body: named(document.querySelector('.pmd-body')),
      rows: rows.length,
      animatedRows: rows.filter(named).length,
      marks: Object.fromEntries(selectors.map((selector) => {
        const found = [...document.querySelectorAll(`.matchup-breakdown-dialog ${selector}`)];
        return [selector, found.length ? found.every(named) : 'missing'];
      })),
    };
  }, marks);
}

test.describe('opening entrance', () => {
  for (const phase of Object.keys(ENTRANCE_MARKS)) {
    test(`${phase}: body rows, cards and chart marks animate in`, async ({ page }) => {
      await openDrilldown(page, { phase });
      const result = await entranceAnimations(page, ENTRANCE_MARKS[phase]);
      expect(result.body, 'the body does not arrive as one block').toBe(false);
      expect(result.rows).toBeGreaterThan(3);
      expect(result.animatedRows).toBe(result.rows);
      expect(result.marks).toEqual(Object.fromEntries(ENTRANCE_MARKS[phase].map(selector => [selector, true])));
    });
  }

  test('the entrance runs once: marks that mount later appear at once', async ({ page }) => {
    await openDrilldown(page, { phase: 'pregame' });
    await expect(page.locator('.pdd-bd')).not.toHaveClass(/is-entering/, { timeout: 3_000 });
    const settled = await entranceAnimations(page, ENTRANCE_MARKS.pregame);
    expect(settled.animatedRows).toBe(0);
    expect(settled.marks).toEqual(Object.fromEntries(ENTRANCE_MARKS.pregame.map(selector => [selector, false])));
    // Picking a past game re-mounts the previously picked dot; it must not fade in again.
    const games = section(page, 'Likely outcome').locator('.pdd-hit');
    await games.nth(0).click();
    await games.nth(1).click();
    const dot = games.nth(0).locator('.v');
    await expect(dot).toHaveCount(1);
    expect(await dot.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  });

  test('a slow play timeline holds the body, then the game flow enters with the rest', async ({ page }) => {
    await page.goto('/?phase=final&timelineDelay=700');
    await expect(page.locator('.pmd-hd')).toBeVisible();
    // While the plays load, the body is a static placeholder, not a half-built dashboard.
    await expect(page.locator('.pmd-body .gs-section-skeleton')).toHaveCount(1);
    await expect(page.locator('.pdd-bd.is-entering')).toHaveCount(0);
    await expect(page.locator('.pdd-hero')).toBeHidden();
    await expect(page.locator('.pdd-bd.is-entering')).toHaveCount(1, { timeout: 3_000 });
    const starts = await page.evaluate(() => {
      const start = el => el?.getAnimations()[0]?.startTime ?? null;
      return {
        draw: start(document.querySelector('.pdd-svg .pdd-draw')),
        ring: start(document.querySelector('.pdd-ring .arc')),
        hero: start(document.querySelector('.pdd-bd > .pdd-hero')),
      };
    });
    expect(starts.draw).not.toBeNull();
    // One entrance clock: the game flow line starts on the same frame as the rings and the hero.
    expect(Math.abs(starts.draw - starts.ring)).toBeLessThan(20);
    expect(Math.abs(starts.draw - starts.hero)).toBeLessThan(20);
    // Charts measured while held, so the game flow draws at its real width from the first frame.
    const fit = await page.locator('.pdd-chart:has(.pdd-draw)').evaluate(el => [Math.floor(el.clientWidth), Number(el.querySelector('svg').getAttribute('width'))]);
    expect(fit[1]).toBe(fit[0]);
    // Its play dots ride the line's sweep instead of fading in after it.
    expect(await page.locator('.pdd-draw circle').count()).toBeGreaterThan(0);
    expect(await page.locator('.pdd-draw circle').evaluateAll(els => els.every(el => getComputedStyle(el).animationName === 'none'))).toBe(true);
  });

  test('reduced motion opens without an entrance', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openDrilldown(page, { phase: 'final' });
    const result = await entranceAnimations(page, ENTRANCE_MARKS.final);
    expect(result.animatedRows).toBe(0);
    expect(result.marks).toEqual(Object.fromEntries(ENTRANCE_MARKS.final.map(selector => [selector, false])));
  });
});

test.describe('hero points breakdown', () => {
  // Live and final games show the breakdown in the hero, one tap from the
  // Matchups row; the total is plain text there.
  for (const phase of ['live', 'final']) {
    test(`${phase}: shows the breakdown under the total without a tap`, async ({ page }) => {
      await openDrilldown(page, { phase });
      const breakdown = page.locator('.pdd-pts');
      await expect(page.locator('.pdd-big--btn')).toHaveCount(0);
      // Volume (catches of targets for this receiver) leads the breakdown,
      // and the table ends on its total. On a phone the breakdown sits below
      // the chart, so each part is scrolled to before it is hit-tested.
      const volume = breakdown.locator('.pdd-vol');
      await expect(volume).toContainText('Catches / targets');
      await volume.scrollIntoViewIfNeeded();
      await expectUnobscured(volume, 'volume');
      const totalRow = breakdown.locator('.pdd-bdt__r.is-total');
      await expect(totalRow).toContainText('Total');
      await totalRow.scrollIntoViewIfNeeded();
      await expectUnobscured(totalRow, 'points breakdown total');
    });
  }

  for (const phase of ['live', 'final']) {
    test(`${phase}: the chart and the breakdown share the hero`, async ({ page }, testInfo) => {
      await openDrilldown(page, { phase });
      const box = async (selector) => page.locator(selector).first().boundingBox();
      const score = await box('.pdd-hero > .pdd-k');
      const chart = await box('.pdd-hero > .pdd-sec');
      const breakdown = await box('.pdd-hero > .pdd-pts');
      const hero = await box('.pdd-hero');
      if (testInfo.project.name === 'phone') {
        // One column: score, chart, then a breakdown as wide as the hero.
        expect(chart.y).toBeGreaterThan(score.y + score.height - 1);
        expect(breakdown.y).toBeGreaterThan(chart.y + chart.height - 1);
        expect(Math.abs(breakdown.width - hero.width)).toBeLessThan(2);
      } else {
        // Two columns: the chart runs beside score and breakdown to the
        // breakdown's bottom, and its drawing fills that height.
        expect(chart.x).toBeGreaterThan(breakdown.x + breakdown.width);
        expect(Math.abs((chart.y + chart.height) - (breakdown.y + breakdown.height))).toBeLessThan(2);
        await expect.poll(async () => {
          const drawn = await box('.pdd-hero .pdd-chart.is-fill svg');
          const area = await box('.pdd-hero .pdd-chart.is-fill');
          return Math.abs(drawn.height - area.height);
        }).toBeLessThan(2);
      }
    });
  }

  for (const phase of ['pregame']) {
    test(`${phase}: opens on hover with a mouse and closes on leave`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name === 'phone', 'mouse hover');
      await openDrilldown(page, { phase });
      const big = page.locator('.pdd-big--btn');
      await big.hover();
      const popover = page.locator('.pdd-tip--bd');
      await expectUnobscured(popover, 'points breakdown');
      await expect(popover).toContainText('Total');
      await expect(big).toHaveAttribute('aria-expanded', 'true');
      await page.mouse.move(2, 2);
      await expect(popover).toHaveCount(0);
    });
  }

  test('toggles with a tap on touch screens', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'touch');
    await openDrilldown(page, { phase: 'pregame' });
    const big = page.locator('.pdd-big--btn');
    await big.tap();
    await expectUnobscured(page.locator('.pdd-tip--bd'), 'points breakdown');
    await big.tap();
    await expect(page.locator('.pdd-tip--bd')).toHaveCount(0);
  });

  test('opens on keyboard focus and closes with Escape', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'phone', 'keyboard');
    await openDrilldown(page, { phase: 'pregame' });
    const big = page.locator('.pdd-big--btn');
    await page.keyboard.press('Tab');
    for (let index = 0; index < 8 && !(await big.evaluate(el => el === document.activeElement)); index += 1) await page.keyboard.press('Tab');
    await expect(big).toBeFocused();
    await expectUnobscured(page.locator('.pdd-tip--bd'), 'points breakdown');
    await page.keyboard.press('Escape');
    await expect(page.locator('.pdd-tip--bd')).toHaveCount(0);
  });
});

test.describe('pregame interactions', () => {
  test('every past game in Likely outcome reveals an unobscured matchup tooltip', async ({ page }, testInfo) => {
    await openDrilldown(page, { phase: 'pregame' });
    const dots = section(page, 'Likely outcome').locator('.pdd-hit');
    await expect(dots).toHaveCount(5);
    for (let index = 0; index < 5; index += 1) {
      const dot = dots.nth(index);
      await dot.scrollIntoViewIfNeeded();
      if (testInfo.project.name === 'phone') await dot.tap(); else await dot.hover();
      const tip = section(page, 'Likely outcome').locator('.pdd-tip');
      await expectUnobscured(tip, `game ${index + 1} tooltip`);
      await expect(tip).toContainText(/W\d · (vs|at) [A-Z]{2,3}/);
      await expect(tip).toContainText('pts');
      if (testInfo.project.name !== 'phone') {
        await page.mouse.move(2, 2);
        await expect(tip).toHaveCount(0);
      }
    }
  });

  test('week columns and stat rows filter each other', async ({ page }) => {
    await openDrilldown(page, { phase: 'pregame' });
    const form = section(page, 'Recent form');
    await expect(form.locator('.pdd-pick')).toHaveCount(6);
    await expect(form.locator('.pdd-sec__m')).toHaveText('last 5 + this week');
    const layers = await form.locator('svg').evaluate(svg => {
      const orderedLayers = [...svg.children];
      const lastColumn = svg.querySelector('.pdd-pick:last-of-type');
      const average = svg.querySelector('line[stroke-dasharray]');
      const firstScore = svg.querySelector('text[data-week]');
      return orderedLayers.indexOf(lastColumn) < orderedLayers.indexOf(average)
        && orderedLayers.indexOf(average) < orderedLayers.indexOf(firstScore)
        && Number(average.getAttribute('opacity')) < 1;
    });
    expect(layers).toBe(true);

    await form.getByRole('button', { name: 'Week 3 vs MIN', exact: true }).click();
    const statLine = section(page, 'Stat line');
    await expect(statLine.locator('.pdd-sec__m')).toContainText('W3 · vs MIN');
    await expect(form.getByRole('button', { name: 'Week 3 vs MIN', exact: true })).toHaveAttribute('aria-pressed', 'true');

    await statLine.getByRole('button', { name: /^Rec Yards/ }).click();
    await expect(form.locator('.pdd-sec__m')).toHaveText('Rec Yards pts by week');
    await expect(statLine.getByRole('button', { name: /^Rec Yards/ })).toHaveAttribute('aria-pressed', 'true');
    // W2 had 91 receiving yards: the column now measures 9.1, not 22.1 total.
    await expect(form.locator('text[data-week="2"]')).toHaveText('9.1');
    await expect(form.getByRole('button', { name: 'Week 2 at JAX', exact: true })).toHaveAccessibleDescription('9.1');

    await statLine.getByRole('button', { name: /^Total/ }).click();
    await expect(form.locator('.pdd-sec__m')).toHaveText('last 5 + this week');

    const ghost = form.getByRole('button', { name: /Week 7 at PIT, projected/ });
    await ghost.focus();
    await page.keyboard.press('Enter');
    await expect(section(page, 'Projected stat line').locator('.pdd-sec__m')).toHaveText('W7 · at PIT');
  });

  test('a past week drives the hero, rank, outcome, tier and build', async ({ page }) => {
    await openDrilldown(page, { phase: 'pregame' });
    const form = section(page, 'Recent form');
    await form.getByRole('button', { name: 'Week 5 vs DET', exact: true }).click();
    const hero = page.locator('.pdd-k');
    await expect(hero).toContainText('Week 5 fantasy points');
    await expect(hero).toContainText('26.0');
    await expect(hero).toContainText('+9.2 vs 16.8 season average');
    await expect(hero).toContainText('Week 5 finish');
    await expect(section(page, 'Likely outcome').getByRole('button', { name: /^Week 5 vs DET:/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(section(page, 'Vs defense tier').locator('text', { hasText: 'Weak · DET' })).toHaveCount(1);
    await expect(section(page, 'Week 5 build').locator('.pdd-sec__m')).toHaveText('season avg → W5 pts');

    // A Likely outcome pick filters everything but the projection build, and picking it again returns to this week.
    const outcomeGame = section(page, 'Likely outcome').getByRole('button', { name: /^Week 2 at JAX:/ });
    await outcomeGame.click();
    await expect(hero).toContainText('Week 2 fantasy points');
    await expect(form.getByRole('button', { name: 'Week 2 at JAX', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(section(page, 'Vs defense tier').locator('text', { hasText: 'Strong · JAX' })).toHaveCount(1);
    await expect(section(page, 'Projection build').locator('.pdd-sec__m')).toHaveText('season avg → projected pts');
    await outcomeGame.click();
    await expect(hero).toContainText('Projected fantasy points');
    await expect(hero).toContainText('Season rank');
    await expect(section(page, 'Vs defense tier').locator('text', { hasText: 'Average · PIT' })).toHaveCount(1);
    expect(await auditLayout(page)).toEqual([]);
  });

  test('a deduction filter draws negative weeks below the zero line', async ({ page }) => {
    await openDrilldown(page, { phase: 'pregame' });
    const form = section(page, 'Recent form');
    await form.getByRole('button', { name: 'Week 3 vs MIN', exact: true }).click();
    await section(page, 'Stat line').getByRole('button', { name: /^Fumble Lost/ }).click();
    await expect(form.locator('.pdd-sec__m')).toHaveText('Fumble Lost pts by week');
    const week3 = form.getByRole('button', { name: 'Week 3 vs MIN', exact: true });
    await expect(form.locator('text[data-week="3"]')).toHaveText('-2.0');
    // Wait out the 500ms bar transition, then compare against the zero line.
    await expect.poll(async () => {
      const zero = await form.locator('svg > line').first().boundingBox();
      const bar = await week3.locator('rect.v').boundingBox();
      return Math.round(bar.y - zero.y) <= 1 && bar.height > 20;
    }).toBe(true);
  });

  test('the projection build compares categories and names only the GridShift model', async ({ page }) => {
    await openDrilldown(page, { phase: 'pregame' });
    const build = section(page, 'Projection build');
    await expect(build.locator('.pdd-sec__m')).toHaveText('season avg → projected pts');
    await expect(build.locator('text.sb')).toHaveText('Total');
    await expect(build.locator('text.b').last()).toHaveText('17.9');

    await openDrilldown(page, { phase: 'pregame', source: 'model' });
    const model = section(page, 'Projection build');
    await expect(model.locator('.pdd-sec__m')).toHaveText('GridShift model');
    const labels = await model.locator('text.s, text.sb').allTextContents();
    expect(labels).toEqual(['Season avg', 'Recent form', 'Sample size', 'Matchup', 'Weather', 'Projection']);
    expect(await auditLayout(page)).toEqual([]);
  });

  test('bench option, close and statistics actions call back', async ({ page }) => {
    await openDrilldown(page, { phase: 'pregame' });
    await section(page, 'Better bench option').getByRole('button', { name: /View Bench Receiver/ }).click();
    await page.getByRole('button', { name: 'Close player matchup breakdown' }).click();
    await page.getByRole('button', { name: /Fantasy Value/ }).click();
    const events = await page.evaluate(() => window.__drilldownEvents.map(event => [event.name, typeof event.args[0] === 'string' ? event.args[0] : null]));
    expect(events).toEqual([['viewBench', 'bench'], ['close', null], ['close', null], ['viewStats', '4362628']]);
  });
});

for (const phase of ['live', 'final']) {
  test(`the ${phase} pace chart draws a negative running total below the zero line`, async ({ page }) => {
    await page.goto(`/?phase=${phase}&dip=1`);
    await expect(page.locator('.pmd-body')).toHaveAttribute('data-game-phase', phase);
    await page.waitForTimeout(250);
    const chart = section(page, phase === 'live' ? 'Scoring pace' : 'Game flow');
    const svg = chart.locator('.pdd-scrub');
    await svg.scrollIntoViewIfNeeded();
    await expect(svg.locator('text', { hasText: /^-10$/ })).toHaveCount(1);
    const zero = await svg.locator('text', { hasText: /^0$/ }).boundingBox();
    const dip = await svg.locator('circle[r="3"]').first().boundingBox();
    expect(dip.y + dip.height / 2).toBeGreaterThan(zero.y + zero.height / 2);
  });

  test.describe(`${phase} interactions`, () => {
    test('the pace chart scrub readout follows the pointer and arrow keys', async ({ page }, testInfo) => {
      await openDrilldown(page, { phase });
      const chart = section(page, phase === 'live' ? 'Scoring pace' : 'Game flow');
      const svg = chart.locator('.pdd-scrub');
      await svg.scrollIntoViewIfNeeded();
      const box = await svg.boundingBox();
      if (testInfo.project.name === 'phone') await page.touchscreen.tap(box.x + box.width * 0.3, box.y + box.height * 0.5);
      else await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
      const readout = chart.locator('.pdd-scrub-read');
      await expectUnobscured(readout, 'scrub readout');
      await expect(readout).toContainText('pts');

      await svg.focus();
      await page.keyboard.press('End');
      await expect(svg).toHaveAttribute('aria-valuetext', phase === 'final' ? /Q4 2:05 · 9-yd catch, 24\.6 points/ : /catch|end-around/);
      await page.keyboard.press('Home');
      await expect(svg).toHaveAttribute('aria-valuetext', /Q1 12:10 · 8-yd catch, 1\.8 points/);
      await expectUnobscured(readout, 'scrub readout at the first play');
      await page.keyboard.press('Escape');
      await expect(readout).toHaveCount(0);
    });

  });
}

for (const phase of Object.keys(EXPECTED)) {
  test.describe(`${phase} disclosures`, () => {
    test('disclosures open and close', async ({ page }) => {
      await openDrilldown(page, { phase });
      const rows = page.locator('.pmd-disc > details');
      const count = await rows.count();
      for (let index = 0; index < count; index += 1) {
        const row = rows.nth(index);
        await row.locator('summary').click();
        await expect(row).toHaveAttribute('open', '');
        await expect(row.locator('.pmd-disc__body')).toBeVisible();
        expect(await row.locator('summary').evaluate(el => getComputedStyle(el, '::after').content)).toBe('"−"');
        await row.locator('summary').click();
        await expect(row).not.toHaveAttribute('open', '');
      }
      expect(await auditLayout(page)).toEqual([]);
    });
  });
}

test.describe('final interactions', () => {
  test('stat line, season trend and usage stay linked', async ({ page }) => {
    await openDrilldown(page, { phase: 'final' });
    const trend = section(page, 'Season trend');
    await expect(trend.locator('.pdd-pick')).toHaveCount(6);
    const statLine = section(page, 'Points vs projection');
    await expect(statLine.locator('.pdd-hb__t u')).not.toHaveCount(0);

    await trend.getByRole('button', { name: 'Week 5 vs DET', exact: true }).click();
    await expect(section(page, 'Points vs season avg').locator('.pdd-sec__m')).toContainText('W5 · vs DET');

    const usage = section(page, 'Usage');
    const snaps = usage.getByRole('button', { name: /^Snaps/ });
    await snaps.click();
    await expect(snaps).toHaveAttribute('aria-pressed', 'true');
    await expect(trend.locator('.pdd-sec__m')).toHaveText('snap share by week');
    await expect(trend.locator('text.pdd-anim').first()).toContainText('%');
    await snaps.click();
    await expect(trend.locator('.pdd-sec__m')).toHaveText('last 6 games');
    expect(await auditLayout(page)).toEqual([]);
  });

  test('next week shows the early estimate and opponent rank', async ({ page }) => {
    await openDrilldown(page, { phase: 'final' });
    const next = section(page, 'Next week');
    await expect(next.locator('.pdd-sec__m')).toHaveText('W8 · vs BAL');
    await expect(next).toContainText('Early estimate');
    await expect(next.locator('.pdd-ds__c i.is-on')).toHaveCount(1);
  });
});

test('touch targets meet the 44px minimum on phones', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'coarse pointer only');
  for (const phase of Object.keys(EXPECTED)) {
    await openDrilldown(page, { phase });
    const small = await page.evaluate(() => [...document.querySelectorAll('.pdd-hb--btn, .pdd-rt--btn, .pmd-disc summary, .pmd-swap__b, .pmd-hd__close, .matchup-header-action')]
      .map(el => ({ label: el.textContent.trim().slice(0, 30), height: el.getBoundingClientRect().height }))
      .filter(item => item.height && item.height < 43.5));
    expect(small, `${phase} targets`).toEqual([]);
  }
});

test.describe('edge states', () => {
  for (const phase of Object.keys(EXPECTED)) {
    for (const source of ['none', 'model', 'sleeper']) {
      test(`${phase} with ${source} projection lays out cleanly`, async ({ page }) => {
        const errors = await openDrilldown(page, { phase, source });
        expect(await auditLayout(page)).toEqual([]);
        await expect(page.locator('.pmd-headline')).toHaveCount(0);
        expect(errors).toEqual([]);
      });
    }
  }

  test('the matchup in the phase strip opens that game on Statistics Schedule', async ({ page }) => {
    for (const phase of Object.keys(EXPECTED)) {
      await openDrilldown(page, { phase });
      await page.getByRole('button', { name: /Open this game in Statistics Schedule/ }).click();
      const events = await page.evaluate(() => window.__drilldownEvents.map(event => [event.name, event.args[0] ?? null]));
      // Week 7, CIN at PIT: the schedule's season-week-away-home id.
      expect(events).toEqual([['close', null], ['viewScheduleGame', { week: 7, gameId: '2026-W7-CIN-PIT' }]]);
    }
  });

  test('from Fantasy Matchups the matchup in the phase strip opens that game on Statistics Scores, with or without a live data key', async ({ page }) => {
    for (const bdl of [true, false]) {
      for (const phase of Object.keys(EXPECTED)) {
        await openDrilldown(page, { phase, bdl, scores: true });
        await page.getByRole('button', { name: /Open this game in Statistics Scores/ }).click();
        const events = await page.evaluate(() => window.__drilldownEvents.map(event => [event.name, event.args[0] ?? null]));
        // Scores finds week 7, CIN at PIT, by week and teams.
        expect(events).toEqual([['close', null], ['viewScoresGame', {
          id: '2026-W7-CIN-PIT', season: '2026', phase: 'regular', week: 7, awayTeamId: 'CIN', homeTeamId: 'PIT', section: 'team',
        }]]);
      }
    }
  });

  test('an injury designation in the Status tile opens the player on Fantasy Injuries', async ({ page }) => {
    // With no designation the tile reads Active and links nowhere.
    await openDrilldown(page, { phase: 'pregame' });
    await expect(page.locator('.pdd-mk__btn')).toHaveCount(0);

    await page.goto('/?phase=pregame&status=Q');
    await expect(page.locator('.pmd-body')).toHaveAttribute('data-game-phase', 'pregame');
    const status = page.getByRole('button', { name: /Status Q\. View .+ in Fantasy Injuries/ });
    await expect(status).toBeVisible();
    expect(await auditLayout(page)).toEqual([]);
    await status.click();
    const events = await page.evaluate(() => window.__drilldownEvents.map(event => [event.name, event.args[0] ?? null]));
    expect(events).toEqual([['close', null], ['openInjuries', 'receiver']]);
  });

  test('a pregame player with no played games or schedule entry shows no empty charts or placeholder date', async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/?phase=pregame&sparse=1');
    await expect(page.locator('.pmd-body')).toHaveAttribute('data-game-phase', 'pregame');
    await page.waitForTimeout(250);
    // No played games and no likely range: the outcome scale and the form chart would only repeat the hero.
    await expect(section(page, 'Likely outcome')).toHaveCount(0);
    await expect(section(page, 'Recent form')).toHaveCount(0);
    // No games against any defense tier, and no opponent rank: no tier section either.
    await expect(section(page, 'Vs defense tier')).toHaveCount(0);
    await expect(section(page, 'Projected stat line')).toBeVisible();
    // The 2025 placeholder date is not shown for a 2026 league, and no empty logo slot indents the line.
    await expect(page.locator('.pmd-strip')).not.toContainText('2025');
    await expect(page.locator('.pmd-strip .pmd-logo')).toHaveCount(0);
    await expect(page.locator('.pmd-strip')).toContainText('Opponent unavailable');
    expect(await auditLayout(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('header actions open statistics', async ({ page }) => {
    await openDrilldown(page, { phase: 'live' });
    await page.getByRole('button', { name: /Game Stats/ }).click();
    const names = await page.evaluate(() => window.__drilldownEvents.map(event => event.name));
    expect(names).toEqual(['close', 'viewStats']);
  });
});

// No BALLDONTLIE key: projections fall back to Sleeper or the GridShift model
// (or none), and the real timeline hook and loader call /api/live/status,
// answered from the server's own keyless configuration.
function keylessLiveStatus() {
  const saved = process.env.GRIDSHIFT_BDL_API_KEY;
  delete process.env.GRIDSHIFT_BDL_API_KEY;
  try {
    return { ok: true, live: { ...getLiveConfigStatus(), ...createBalldontlieGateway({ env: {} }).getStatus(), leagueAllowed: false }, session: { enabled: false } };
  } finally {
    if (saved != null) process.env.GRIDSHIFT_BDL_API_KEY = saved;
  }
}

test.describe('without BALLDONTLIE', () => {
  for (const phase of Object.keys(EXPECTED)) {
    for (const source of ['sleeper', 'model', 'none']) {
      test(`${phase} with ${source} projection works on a server with no API key`, async ({ page }) => {
        const status = keylessLiveStatus();
        expect(status.live.apiKeyReady).toBe(false);
        const requests = [];
        await page.route('**/api/live/**', (route) => {
          requests.push(new URL(route.request().url()).pathname);
          return route.fulfill({ json: status });
        });
        const errors = await openDrilldown(page, { phase, source, bdl: false });
        if (phase !== 'pregame') await expect(page.getByText('Play-by-play isn’t set up on this server, so scoring plays can’t be shown.')).toBeVisible();
        if (phase === 'pregame' && source !== 'none') await expect(section(page, 'Projection build')).toBeVisible();
        await expect(page.locator('.pmd-body')).not.toContainText(/BALLDONTLIE|not matched to a play/i);
        expect(await auditLayout(page)).toEqual([]);
        expect(requests.every(path => path === '/api/live/status'), `only the status check is made (${requests.join(', ')})`).toBe(true);
        expect(errors).toEqual([]);
      });
    }
  }

  test('live view stays usable when the live server cannot be reached', async ({ page }) => {
    await page.route('**/api/live/**', route => route.fulfill({ status: 502, json: { ok: false } }));
    const errors = await openDrilldown(page, { phase: 'live', source: 'sleeper', bdl: false });
    await expect(page.getByText('Could not load GridShift Live status.')).toBeVisible();
    await expect(section(page, 'Scoring pace')).toBeVisible();
    expect(await auditLayout(page)).toEqual([]);
    expect(errors).toEqual([]);
  });
});

// The fixture receiver plays the slot; the play feed answers with one league-wide payload.
const PLAY_CELL = (n, yards) => ({ n, stats: { rec_tgt: n, rec: n / 2, rec_yd: yards } });
const PLAY_INSIGHTS = {
  ok: true,
  available: true,
  teams: Object.fromEntries(['CIN', 'PIT', 'BAL', 'CLE'].map((team, index) => [team, {
    defense: { all: index, pass: index * 2 - 3, run: index },
    allowed: { WR: { shortOutside: PLAY_CELL(80, 300 + index * 50), shortMiddle: PLAY_CELL(40, 200), deep: PLAY_CELL(20, 250 - index * 50) } },
  }])),
  players: [{ id: 1, name: 'Test Receiver Jr.', team: 'CIN', position: 'WR', games: 6, n: 50, cells: { shortOutside: PLAY_CELL(30, 240), shortMiddle: PLAY_CELL(10, 90), deep: PLAY_CELL(10, 180) }, expected: { rec_tgt: 50, rec: 24, rec_yd: 420 } }],
};

test.describe('play profile', () => {
  const open = async (page, { theme = 'light', json, status = 200 }) => {
    await page.route('**/api/statistics/teams/plays*', route => route.fulfill({ status, json }));
    return openDrilldown(page, { phase: 'pregame', theme });
  };

  for (const theme of THEMES) {
    test(`${theme}: shows play types beside what the opponent allows`, async ({ page }) => {
      const errors = await open(page, { theme, json: PLAY_INSIGHTS });
      const profile = section(page, 'Play profile');
      await expect(profile).toContainText('Slot receiver');
      await expect(profile.getByRole('row')).toHaveCount(4);
      await expect(profile.getByRole('row', { name: /^Short outside/ })).toContainText('60%');
      await expect(profile).toContainText('PIT pts to slot WRs');
      await expect(profile).toContainText('PIT pass defense, adjusted');
      await expect(profile).toContainText('Points / expected');
      expect(await auditLayout(page)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  for (const [name, answer] of [['reports none', { json: { ok: true, available: false } }], ['fails', { json: { ok: false }, status: 502 }]]) {
    test(`keeps role and usage when the server ${name}`, async ({ page }) => {
      const errors = await open(page, answer);
      const profile = section(page, 'Play profile');
      await expect(profile).toContainText('PIT pts to slot WRs');
      await expect(profile).toContainText('Snap share');
      await expect(profile.getByRole('table')).toHaveCount(0);
      await expect(profile).not.toContainText(/adjusted|expected/i);
      expect(await auditLayout(page)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

const lineAnswer = ({ graded = true } = {}) => {
  // CIN's line and PIT's front tie for 17th in sack rate, so their markers have to move apart.
  const filler = Array.from({ length: 31 }, (_, index) => ({ id: `T${index}`, r: 1, v: 5, letter: 'C' }));
  const side = (team, pass, run, values) => (graded ? {
    grades: Object.fromEntries(Object.entries({ pass, run }).map(([group, [letter, r]]) => [group, [...filler, { id: team, letter, r }]])),
    metrics: Object.entries(values).map(([key, [v, r]]) => ({ key, vals: [...filler, { id: team, v, r }] })),
  } : { grades: {}, metrics: [] });
  return {
    ok: true, season: 2026, team: 'CIN', complete: true, games: 6,
    starters: [{ id: '1', name: 'Left Tackle', starts: 6, through: 6 }, { id: '2', name: 'Right Guard', starts: 4, through: 4 }],
    ...side('CIN', ['D', 21], ['C', 14], { sackRate: [7, 17], hitRate: [20.3, 29], beforeContact: [2.3, 23], stuffRate: [7.3, 10] }),
    front: side('PIT', ['C', 17], ['F', 29], { sackRate: [6.5, 17], hitRate: [16.8, 15], beforeContact: [3.1, 30], stuffRate: [7, 27] }),
  };
};

test.describe('line matchup', () => {
  const open = async (page, { answer = { json: lineAnswer() }, out = true, ...options } = {}) => {
    await page.route('**/api/statistics/teams/offensive-line?*', route => route.fulfill(answer));
    await page.route('https://site.api.espn.com/**/teams/*/roster*', route => route.fulfill({ json: { athletes: [
      { position: 'offense', items: [{ id: '1', displayName: 'Left Tackle', position: { abbreviation: 'OT' } }] },
      { position: out ? 'injuredReserveOrOut' : 'offense', items: [{ id: '2', displayName: 'Right Guard', position: { abbreviation: 'G' } }] },
    ] } }));
    return openDrilldown(page, { phase: 'pregame', ...options });
  };

  for (const theme of THEMES) {
    for (const [position, labels, stats] of [
      ['RB', ['CIN run blocking', 'PIT run defense'], [['Yards before contact per carry', 'CIN 2.3 · PIT 3.1', '23rd', '30th'], ['Runs stopped for a loss', 'CIN 7.3% · PIT 7.0%', '10th', '27th']]],
      ...['QB', 'WR', 'TE'].map(id => [id, ['CIN pass blocking', 'PIT pass rush'], [['Sacked per dropback', 'CIN 7.0% · PIT 6.5%', '17th', '17th'], ['QB hit per dropback', 'CIN 20.3% · PIT 16.8%', '29th', '15th']]]),
    ]) {
      test(`${theme}: ${position} sees the right blocking, on a server with no API key`, async ({ page }) => {
        const errors = await open(page, { theme, bdl: false, position: position === 'WR' ? null : position });
        const line = section(page, 'Line matchup');
        for (const label of labels) await expect(line).toContainText(label);
        await expect(line.locator('.pdd-lm__track')).toHaveCount(2);
        for (const [name, values, own, front] of stats) {
          const stat = line.getByRole('group', { name });
          await expect(stat).toContainText(values);
          await expect(stat.locator('.pdd-lm__track span')).toHaveText([`CIN ${own}`, `PIT ${front}`]);
          const [a, b, track] = await Promise.all([stat.getByText(`CIN ${own}`), stat.getByText(`PIT ${front}`), stat.locator('.pdd-lm__track')].map(item => item.boundingBox()));
          expect(a.x + a.width <= b.x || b.x + b.width <= a.x, 'the markers do not touch').toBe(true);
          for (const tag of [a, b]) expect(tag.x >= track.x - 1 && tag.x + tag.width <= track.x + track.width + 1, 'the marker is on the track').toBe(true);
        }
        await expect(line.getByRole('heading', { name: 'CIN: 1 of 2 usual starters out' })).toBeVisible();
        await expect(line).toContainText('Right Guard');
        await expect(line).not.toContainText('Left Tackle');
        expect(await auditLayout(page)).toEqual([]);
        expect(errors).toEqual([]);
      });
    }
  }

  test('without grades yet it shows only the starters who are out', async ({ page }) => {
    await open(page, { answer: { json: lineAnswer({ graded: false }) } });
    const line = section(page, 'Line matchup');
    await expect(line.getByRole('heading', { name: 'CIN: 1 of 2 usual starters out' })).toBeVisible();
    await expect(line.locator('.pdd-lm__track, .pdd-lm__grades')).toHaveCount(0);
    expect(await auditLayout(page)).toEqual([]);
  });

  for (const [name, options] of [
    ['nobody is graded or out', { answer: { json: lineAnswer({ graded: false }) }, out: false }],
    ['the server fails', { answer: { status: 502, json: { ok: false } } }],
    ['it is a bye week', { week: 'bye' }],
    ['the opponent is unknown', { week: 'unknown' }],
  ]) {
    test(`is left out when ${name}`, async ({ page }) => {
      const errors = await open(page, options);
      await page.waitForTimeout(300);
      await expect(section(page, 'Line matchup')).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }
});

// Sleeper lists a team defense with a city and a nickname, and no full_name.
test('the header names a team defense', async ({ page }) => {
  await page.goto('/?phase=final&defense=1');
  await expect(page.locator('.pmd-hd__name')).toHaveText('Cincinnati Bengals');
  expect(await auditLayout(page)).toEqual([]);
});

// Team defenses and IDP players: Recent form stacks the points by scoring group.
for (const [defender, group, poolLabel, tiers] of [['returns', 'Kick returns', 'D/STs', 1], ['dst', 'Low score bonus', 'D/STs', 1], ['lb', 'Tackles', 'LBs', 0]]) {
  test(`${defender}: a played week opens its points by scoring group`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`/?phase=pregame&bdl=0&defender=${defender}`);
    const form = section(page, 'Recent form');
    const breakdown = form.locator('.pdd-dw');
    await expect(form.locator('.pdd-lg')).toContainText(group);
    await expect(breakdown).toHaveCount(0);
    // With no week picked, every column shows at full strength.
    await expect(form.locator('.pdd-pick:not(.is-open)')).toHaveCount(0);
    await expect(section(page, 'Scoring vs PIT')).toContainText(group);
    await expect(section(page, 'Vs opponent tier')).toHaveCount(tiers);
    await expect(section(page, 'Vs defense tier')).toHaveCount(0);

    const week = form.getByRole('button', { name: /^Week 4 / });
    await week.click();
    await expect(breakdown).toContainText('Week 4 vs DEN');
    await expect(breakdown).toContainText(new RegExp(`DEN allows the .*(most|fewest) pts to ${poolLabel}`));
    // The groups add up to the total beside the opponent, and to the hero.
    const total = Number(await breakdown.locator('.pdd-dw__t > b').textContent());
    const groups = (await breakdown.locator('.pdd-dw__v').allTextContents()).map(Number);
    expect(Math.abs(groups.reduce((sum, value) => sum + value, 0) - total)).toBeLessThan(0.05 * (groups.length + 1));
    await expect(page.locator('.pmd-big')).toContainText(total.toFixed(1));
    expect(await auditLayout(page)).toEqual([]);

    // Side by side, an open week leaves no gap under Likely outcome.
    const boxes = await Promise.all(['Likely outcome', 'Scoring vs PIT', 'Recent form'].map(title => section(page, title).boundingBox()));
    if (boxes[2].x > boxes[0].x) expect(boxes[1].y - (boxes[0].y + boxes[0].height)).toBeLessThan(60);
    else expect(boxes[2].y).toBeLessThan(boxes[0].y);

    await week.click();
    await expect(breakdown).toHaveCount(0);
    await expect(page.locator('.pmd-big')).not.toContainText(total.toFixed(1));
    expect(errors).toEqual([]);
  });

  test(`${defender}: the season trend opens this week's points once settled`, async ({ page }) => {
    await page.goto(`/?phase=final&bdl=0&defender=${defender}`);
    const form = section(page, 'Season trend');
    await expect(form.locator('.pdd-dw')).toHaveCount(0);
    await form.getByRole('button', { name: /^Week 7 / }).press('Enter');
    await expect(form.locator('.pdd-dw')).toContainText('Week 7 vs PIT');
    expect(await auditLayout(page)).toEqual([]);
  });
}

test('a defender with no games yet shows no empty columns', async ({ page }) => {
  await page.goto('/?phase=pregame&bdl=0&defender=lb&opener=1');
  await expect(section(page, 'Projected stat line')).toHaveCount(1);
  await expect(page.locator('.pdd-cols, .pdd-col')).toHaveCount(0);
  expect(await auditLayout(page)).toEqual([]);
});
