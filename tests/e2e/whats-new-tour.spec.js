import { expect, test } from '@playwright/test';
import { WHATS_NEW } from '../../src/data/whatsNew.js';
import { buildAppPath, parseAppRoute } from '../../src/utils/appRoutes.js';
import { collapseSupersededFeatures } from '../../src/utils/versionUtils.js';
import { installTradeFixtures } from './tradeTestHarness.js';
import {
  TEST_LEAGUE_ID,
  TEST_SEASON,
  drafts,
  league,
  persistedSleeperState,
} from '../fixtures/tradeFixtures.js';

const effectiveEntries = collapseSupersededFeatures(WHATS_NEW);
const steps = effectiveEntries.flatMap((entry) => entry.features.flatMap((feature) => feature.steps.map((step) => ({
  ...step,
  featureName: feature.name,
  version: entry.version,
}))));

const HISTORICAL_TOUR_TEST = 'historical league year tour names the selected and current seasons';
const HISTORICAL_WAR_ROOM_TEST = 'historical War Room remains selected and revisitable';

function historicalTourOverrides() {
  const historicalSeason = '2025';
  const historicalLeague = { ...league, season: historicalSeason };
  const currentLeague = {
    ...league,
    league_id: 'league-current-2026',
    previous_league_id: TEST_LEAGUE_ID,
  };
  const historicalLeaguesBySeason = {
    [historicalSeason]: [historicalLeague],
    [TEST_SEASON]: [currentLeague],
  };
  return {
    league: historicalLeague,
    leaguesBySeason: historicalLeaguesBySeason,
    drafts: drafts.map((draft) => ({ ...draft, season: historicalSeason, status: 'complete' })),
    persistedSleeperState: {
      ...persistedSleeperState(),
      leagues: [historicalLeague],
      selectedLeagueId: TEST_LEAGUE_ID,
      league: historicalLeague,
      season: historicalSeason,
      availableSeasons: [historicalSeason, TEST_SEASON],
      leaguesBySeason: historicalLeaguesBySeason,
    },
  };
}

function materializeExpectedCopy(copy, replacements) {
  const render = (value) => String(value).replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (token, key) => replacements[key] ?? token);
  return { title: render(copy.title), body: render(copy.body) };
}

test.beforeEach(async ({ page }, testInfo) => {
  await installTradeFixtures(page, {
    // Replays every tour entry from the oldest supported upgrade baseline.
    installedVersion: '8.2.1',
    ...([HISTORICAL_TOUR_TEST, HISTORICAL_WAR_ROOM_TEST].some((title) => testInfo.title.includes(title)) ? historicalTourOverrides() : {}),
  });

  // The push step needs a server that offers push, as the hosted app does.
  await page.route('**/api/push/status', (route) => route.fulfill({
    json: { ok: true, ready: true, publicKey: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U' },
  }));

  // Live score hydration is unrelated to the tour. Avoid holding browser
  // connections open for every past week while a tour view loads its modules.
  await page.route('https://site.api.espn.com/**/scoreboard*', (route) => route.abort());
  await page.route('**/api/statistics/scores/espn-week?*', (route) => route.fulfill({
    json: { ok: true, phase: 'regular', scoreboard: { events: [] } },
  }));

  // The historical Player dashboard step targets Patrick Mahomes. Resolve the
  // profile locally so its tabs exist even when ESPN is unavailable to tests.
  await page.route('https://sports.core.api.espn.com/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.endsWith('/athletes/3139477')) return route.fallback();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: '3139477',
        displayName: 'Patrick Mahomes',
        position: { abbreviation: 'QB', displayName: 'Quarterback' },
      }),
    });
  });
});

test('full upgrade history replays every tour step', async ({ page, isMobile }) => {
  await page.goto('/companion/roster');

  const whatsNew = page.getByRole('dialog', { name: "What's new in GridShift" });
  await expect(whatsNew).toBeVisible();
  for (const entry of effectiveEntries) {
    await expect(whatsNew).toContainText(`v${entry.version}`);
  }
  await expect(whatsNew).not.toContainText('Draft outcome insights');
  await expect(whatsNew).toContainText('Draft Picks and Results');
  await whatsNew.getByRole('button', { name: 'Show me' }).click();

  const tour = page.getByRole('dialog', { name: 'Feature tour' });
  await expect(tour).toBeVisible({ timeout: 60_000 });

  for (const [index, step] of steps.entries()) {
    const selector = isMobile && step.anchorMobile ? step.anchorMobile : step.anchor;
    await expect(tour).toContainText(`${step.featureName} · Step ${index + 1} of ${steps.length}`);
    if (step.route) {
      const expectedPathname = buildAppPath(step.route).split('?')[0];
      await expect(page).toHaveURL(new RegExp(`${expectedPathname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\?.*)?$`));
      await expect.poll(async () => {
        const url = new URL(page.url());
        const currentRoute = parseAppRoute(url.pathname, url.search);
        return Object.entries(step.route).every(([key, value]) => currentRoute[key] === value);
      }).toBe(true);
    }
    await expect(page.locator(`${selector}:visible`).first()).toBeVisible();
    if (step.link?.href === '/lite/') {
      const opened = page.context().waitForEvent('page');
      await tour.getByRole('link', { name: step.link.label }).click();
      const lite = await opened;
      await expect(lite).toHaveURL(/\/lite\/$/);
      await expect(lite).toHaveTitle('GridShift Lite');
      await lite.close();
      await expect(tour).toBeVisible();
    }
    if (step.heatmapExample === 'upcoming') {
      const gameLog = tour.getByRole('table', { name: 'Jayden Reed game log' });
      await expect(gameLog).toBeVisible();
      await expect(gameLog.getByRole('columnheader', { name: 'Snap %' })).toBeVisible();
      await expect(gameLog.getByText('DNP')).toBeVisible();
    }
    if (step.heatmapExample === 'completed') {
      await expect(tour.getByLabel('Jayden Reed scoring breakdown')).toContainText('Receiving Yards');
      await expect(tour.getByRole('table', { name: 'Jayden Reed game log' })).toHaveCount(0);
    }

    const copyOptions = (step.contextKey ? Object.values(step.copyByContext) : [step])
      .map((copy) => materializeExpectedCopy(copy, {
        selectedLeagueSeason: TEST_SEASON,
        currentLeagueSeason: TEST_SEASON,
      }));
    await expect.poll(async () => {
      const tooltipText = await tour.textContent();
      return copyOptions.some((copy) => tooltipText.includes(copy.title) && tooltipText.includes(copy.body));
    }).toBe(true);

    const advance = tour.getByRole('button', { name: index === steps.length - 1 ? 'Finish' : 'Next' });
    await expect(advance).toBeVisible();
    await advance.click();
  }

  await expect(tour).toHaveCount(0);
});

test(HISTORICAL_TOUR_TEST, async ({ page }) => {
  await page.goto('/companion/roster');

  const whatsNew = page.getByRole('dialog', { name: "What's new in GridShift" });
  await whatsNew.getByRole('button', { name: 'Show me' }).click();

  const tour = page.getByRole('dialog', { name: 'Feature tour' });
  await expect(page).toHaveURL(/\/fantasy\/defenses$/);
  // Trade surfaces are current-season only. When this historical fixture
  // reaches the old Trade History content step, the tour skips its unavailable
  // anchor before continuing to the draft-history copy.
  await expect(tour).toContainText('Defense rankings');
  await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour).toContainText('Trade History');
  await tour.getByRole('button', { name: 'Next' }).click();
  // Trade is current-season only, but that is known only once the current
  // league season loads. If the tour gets there first, History renders and its
  // "Browse Every Linked Season" step shows; otherwise the step's anchor never
  // appears and the tour skips it after its 10s anchor timeout. Accept either.
  const isDraftCopy = (text) => text?.includes('2025 Historical Draft Results') || text?.includes('Review 2025 Draft History');
  // Keep the text the poll accepted: the tooltip can redraw while the season
  // loads, so a second read could miss the step and never click past it.
  let shownText = '';
  await expect.poll(async () => {
    shownText = (await tour.textContent()) ?? '';
    return isDraftCopy(shownText) || shownText.includes('Browse Every Linked Season');
  }, { timeout: 25_000 }).toBe(true);
  if (shownText.includes('Browse Every Linked Season')) {
    await tour.getByRole('button', { name: 'Next' }).click();
  }
  await expect.poll(async () => isDraftCopy(await tour.textContent()), { timeout: 25_000 }).toBe(true);
  if ((await tour.textContent())?.includes('2025 Historical Draft Results')) {
    await expect(tour).toContainText('You are viewing 2025 league history, not the current 2026 league year.');
    await expect(tour).toContainText('Results shows the selections recorded for this past season.');
    await tour.getByRole('button', { name: 'Next' }).click();
  }
  await expect(tour).toContainText('Review 2025 Draft History');
  await expect(tour).toContainText('These are the recorded selections for the historical 2025 league year.');
  await expect(tour).toContainText('Switch to 2026 at the top of the page to return to your current league year.');
});

test(HISTORICAL_WAR_ROOM_TEST, async ({ page }) => {
  await page.goto('/draft/war-room');

  const whatsNew = page.getByRole('dialog', { name: "What's new in GridShift" });
  await whatsNew.getByRole('button', { name: 'Dismiss' }).click();

  const warRoomTab = page.getByRole('tab', { name: 'War Room' });
  await expect(warRoomTab).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/\/draft\/war-room$/);
  await expect(page.getByText('War Room is unavailable for the 2025 league year.')).toBeVisible();
  await expect(page.getByText('The 2025 draft has already finished.')).toBeVisible();

  await page.getByRole('tab', { name: 'Results' }).click();
  await expect(page).toHaveURL(/\/draft\/results$/);
  await page.getByRole('tab', { name: 'War Room' }).click();

  await expect(page).toHaveURL(/\/draft\/war-room$/);
  await expect(warRoomTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('War Room is unavailable for the 2025 league year.')).toBeVisible();
});
