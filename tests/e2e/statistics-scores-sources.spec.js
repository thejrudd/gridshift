import { expect, test } from '@playwright/test';
import {
  TEST_SEASON,
  league,
  leaguesBySeason,
  persistedSleeperState,
} from '../fixtures/tradeFixtures.js';
import { installTradeFixtures } from './tradeTestHarness.js';

const MOBILE_STATISTICS_VIEWPORTS = [
  { name: 'small phone', width: 320, height: 568 },
  { name: 'common phone', width: 390, height: 844 },
  { name: 'large phone', width: 430, height: 932 },
];

// The app shell hydrates schedule results for every regular-season week that
// has already kicked off (useSeasonScheduleResults → the same
// /api/statistics/scores/espn-week route the ESPN source uses). Pinning the
// clock before the 2026 regular season keeps that hydration silent, so the
// "no provider requests" checks below measure only the Scores data source. The
// developer fixture's week 7 "Now" marker does not depend on the clock.
const BEFORE_REGULAR_SEASON = new Date('2026-08-20T16:00:00.000Z');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('gridshift.statisticsNflPhase')) {
      localStorage.setItem('gridshift.statisticsNflPhase', 'regular');
    }
    localStorage.setItem('gridshift:installedVersion', '8.6.0');
  });
});

test('Statistics Scores switches among local fixture, ESPN, and BALLDONTLIE sources', async ({ page }) => {
  let scoresApiRequests = 0;
  let espnProxyRequests = 0;
  let espnRequests = 0;

  await page.route('**/api/statistics/scores/**', async (route) => {
    scoresApiRequests += 1;
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/espn-week')) {
      espnProxyRequests += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          provider: 'espn',
          season: Number(url.searchParams.get('season')),
          phase: url.searchParams.get('phase'),
          week: Number(url.searchParams.get('week')),
          scoreboard: { events: [], leagues: [{ calendar: [] }] },
          cache: { hit: false, fetchedAt: new Date().toISOString() },
        }),
      });
      return;
    }
    if (url.pathname.endsWith('/status')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          provider: 'balldontlie',
          providerLabel: 'BALLDONTLIE',
          apiKeyReady: false,
          available: false,
          overrideAllowed: true,
          overrideApplied: true,
          requestedSource: 'balldontlie',
          selectionReason: 'developer-override-missing-key',
          message: 'The BALLDONTLIE API developer source requires a server-side API key.',
        }),
      });
      return;
    }
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: false,
        provider: 'balldontlie',
        error: 'Statistics Scores is not configured with a server-side BALLDONTLIE API key.',
      }),
    });
  });

  await page.route('https://site.api.espn.com/**', async (route) => {
    espnRequests += 1;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ events: [], leagues: [{ calendar: [] }] }),
    });
  });

  await page.clock.install({ time: BEFORE_REGULAR_SEASON });
  await page.goto('/statistics/scores');

  const sourceControl = page.getByRole('group', { name: 'Data source' });
  await expect(sourceControl).toBeVisible();
  await expect(sourceControl.getByRole('button', { name: 'Fixture' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Deterministic local data · no provider requests')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Live', exact: true })).toHaveCount(1);
  expect(scoresApiRequests).toBe(0);
  expect(espnRequests).toBe(0);

  await sourceControl.getByRole('button', { name: 'ESPN live' }).click();
  await expect.poll(() => espnRequests).toBeGreaterThan(0);
  await expect.poll(() => espnProxyRequests).toBeGreaterThan(0);
  await expect(sourceControl.getByRole('button', { name: 'ESPN live' })).toHaveAttribute('aria-pressed', 'true');
  expect(scoresApiRequests).toBe(espnProxyRequests);

  const espnCountBeforeBdl = espnRequests;
  await sourceControl.getByRole('button', { name: 'BALLDONTLIE API' }).click();
  await expect.poll(() => scoresApiRequests).toBeGreaterThanOrEqual(2);
  await expect(page.getByText('Statistics Scores is not configured with a server-side BALLDONTLIE API key.')).toBeVisible();
  await expect(sourceControl.getByRole('button', { name: 'BALLDONTLIE API' })).toHaveAttribute('aria-pressed', 'true');
  expect(espnRequests).toBe(espnCountBeforeBdl);
});

test('connected Scores uses the shared live fantasy week for its Now marker', async ({ page }) => {
  const staleLeague = {
    ...league,
    settings: { ...league.settings, last_scored_leg: 1 },
  };
  const staleState = {
    ...persistedSleeperState(),
    league: staleLeague,
    leagues: [staleLeague],
    leaguesBySeason: { ...leaguesBySeason, [TEST_SEASON]: [staleLeague] },
  };

  await installTradeFixtures(page, {
    persistedSleeperState: staleState,
    league: staleLeague,
    leaguesBySeason: { ...leaguesBySeason, [TEST_SEASON]: [staleLeague] },
    nflState: {
      season: TEST_SEASON,
      season_type: 'regular',
      week: 3,
      leg: 3,
      display_week: 2,
      league_season: TEST_SEASON,
    },
  });

  await page.goto('/statistics/scores');

  await expect(page.getByRole('tab', { name: 'W3 Now' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'W2 Week' })).toHaveAttribute('aria-selected', 'false');
});

test('connected Scores ignores the fantasy week during the NFL playoffs', async ({ page }) => {
  await installTradeFixtures(page, {
    persistedSleeperState: persistedSleeperState(),
    league,
    leaguesBySeason,
    nflState: {
      season: TEST_SEASON, season_type: 'post', week: 1, leg: 1, display_week: 1, league_season: TEST_SEASON,
    },
  });

  await page.goto('/statistics/scores');

  // The developer fixture's own current week, not the restarted Week 1.
  await expect(page.getByRole('tab', { name: 'W7 Now' })).toHaveAttribute('aria-selected', 'true');
});

test('the developer fixture opens the fully populated comparison drilldown without provider requests', async ({ page }) => {
  let providerRequests = 0;

  await page.route('**/api/statistics/scores/**', async (route) => {
    providerRequests += 1;
    await route.fulfill({ status: 500, body: 'The local fixture must not request provider data.' });
  });
  await page.route('https://site.api.espn.com/**', async (route) => {
    providerRequests += 1;
    await route.fulfill({ status: 500, body: 'The local fixture must not request ESPN data.' });
  });

  await page.clock.install({ time: BEFORE_REGULAR_SEASON });
  await page.goto('/statistics/scores');

  const sourceControl = page.getByRole('group', { name: 'Data source' });
  await expect(sourceControl.getByRole('button', { name: 'Fixture' })).toHaveAttribute('aria-pressed', 'true');
  // Scheduled games open a pregame drilldown; only postponed, partial,
  // offline, and unavailable games stay non-interactive (none are in week 7).
  await expect(page.locator('.scores-scorebug.is-scheduled').first()).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('.scores-scorebug[aria-disabled="true"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open Lions at Vikings game details' }).click();

  await expect(page.getByRole('button', { name: 'Back to Scores' })).toBeVisible();
  // Overview carries scoring (the former Scoring tab) and the leaders.
  await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('region', { name: 'Scoring' })).toContainText('A. St. Brown 14-yard reception');
  await expect(page.getByRole('region', { name: 'Leaders' }).getByRole('button', { name: /^Jared Goff .*238 yds · 2 TD/ })).toBeVisible();

  await page.getByRole('tab', { name: 'Team Stats' }).click();
  await expect(page.getByRole('heading', { name: 'Offense' })).toBeVisible();
  await expect(page.getByText('Total yards')).toBeVisible();

  await page.getByRole('tab', { name: 'Players' }).click();
  await expect(page.getByRole('heading', { name: 'Player Statistics' })).toBeVisible();
  await expect(page.locator('.scores-player-stats')).toContainText('Jared Goff');
  // At 760px and below the player tables give way to priority cards (their
  // sorting is covered by the mobile layout test), so table checks run wide.
  const playerTablesShown = (page.viewportSize()?.width ?? 0) > 760;
  if (playerTablesShown) {
    await expect(page.locator('.scores-player-table .scores-player-team-logo-slot img').first()).toHaveAttribute('src', /det\.png/);
    await expect(page.locator('.scores-player-table thead th').nth(2)).toHaveAttribute('aria-sort', 'descending');
    const passingRows = page.locator('.scores-player-table tbody > tr:not(.scores-player-detail-row)');
    await page.getByRole('button', { name: 'Sort Passing by INT descending' }).click();
    await expect(page.locator('.scores-player-table thead th').nth(4)).toHaveAttribute('aria-sort', 'descending');
    await expect(passingRows.locator('.scores-player-row-name > strong')).toHaveText(['J.J. McCarthy', 'Jared Goff']);
    await page.getByRole('button', { name: 'Sort Passing by INT ascending' }).click();
    await expect(page.locator('.scores-player-table thead th').nth(4)).toHaveAttribute('aria-sort', 'ascending');
    await expect(passingRows.locator('.scores-player-row-name > strong')).toHaveText(['Jared Goff', 'J.J. McCarthy']);
    await page.getByRole('button', { name: 'Expand Jared Goff Lions Passing stats' }).click();
    const passingQuarterRows = page.locator('.scores-player-table .scores-player-quarter-row > th:first-child');
    await expect(passingQuarterRows.first()).toHaveText('Period');
    await expect(passingQuarterRows.nth(1)).toHaveText('Q1');
    await expect(passingQuarterRows.last()).toHaveText('Total');
    // Quarter values sit under their column headings, like the full-game row.
    await expect(page.locator('.scores-player-table .scores-player-quarter-row:not(.is-heading) > td').first()).toHaveCSS('text-align', 'right');
    await expect(passingQuarterRows.nth(1)).toHaveCSS('text-align', 'left');
  } else {
    await expect(page.locator('.scores-player-cards')).toContainText('Jared Goff');
  }
  await page.getByRole('tab', { name: 'Rushing' }).click();
  await expect(page.locator('.scores-player-stats')).toContainText('Jahmyr Gibbs');
  if (playerTablesShown) {
    const rushingRows = page.locator('.scores-player-table tbody > tr:not(.scores-player-detail-row)');
    await page.getByRole('button', { name: 'Sort Rushing by AVG descending' }).click();
    await expect(rushingRows.locator('.scores-player-row-name > strong')).toHaveText(['Jahmyr Gibbs', 'David Montgomery', 'Aaron Jones']);
    await page.getByRole('button', { name: 'Sort Rushing by AVG ascending' }).click();
    await expect(rushingRows.locator('.scores-player-row-name > strong')).toHaveText(['Aaron Jones', 'David Montgomery', 'Jahmyr Gibbs']);
    await page.getByRole('button', { name: 'Expand Jahmyr Gibbs Lions Rushing stats' }).click();
    await expect(page.locator('.scores-player-table .scores-player-quarter-row').first()).toBeVisible();
  } else {
    await expect(page.locator('.scores-player-cards > article > header strong').first()).toBeVisible();
    await expect(page.locator('.scores-player-cards')).toContainText('Jahmyr Gibbs');
  }

  await page.getByRole('tab', { name: 'Play-by-Play' }).click();
  await expect(page.getByRole('heading', { name: 'Play Feed' })).toBeVisible();
  await expect(page.locator('.scores-drive')).toHaveCount(5);
  const drives = page.locator('.scores-drive');
  await expect(drives.first()).toContainText('3rd');
  await expect(drives.last()).toContainText('1st');
  await drives.first().getByRole('button').click();
  const latestDrivePlays = drives.first().locator('.scores-drive-plays > div');
  await expect(latestDrivePlays.first()).toContainText('09:11');
  await expect(latestDrivePlays.last()).toContainText('10:02');

  expect(providerRequests).toBe(0);

  await page.getByRole('button', { name: 'Back to Scores' }).click();
  await expect(page.getByRole('tab', { name: 'W7 Now' })).toHaveAttribute('aria-selected', 'true');
  await expect(sourceControl.getByRole('button', { name: 'Fixture' })).toHaveAttribute('aria-pressed', 'true');
});

test('canonical Scores links restore the selected week, matchup, drilldown tab, and player category', async ({ page }) => {
  const sharedPath = '/statistics/scores?season=2026&phase=regular&week=7&game=fixture-live-favorite&tab=plays';
  await page.goto(sharedPath);

  await expect(page.getByRole('button', { name: 'Back to Scores' })).toBeVisible();
  // The drilldown replaces the week rail; the restored week is checked on the
  // board after Back to Scores and through the canonical URL.
  await expect(page.getByRole('tab', { name: 'Play-by-Play' })).toHaveAttribute('aria-selected', 'true');
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(sharedPath);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Back to Scores' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Play-by-Play' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Play Feed' })).toBeVisible();

  await page.getByRole('tab', { name: 'Players' }).click();
  await page.getByRole('tab', { name: 'Rushing', exact: true }).click();
  await expect(page.locator('.scores-player-stats')).toContainText('Jahmyr Gibbs');
  const playerUrl = new URL(page.url());
  expect(playerUrl.searchParams.get('game')).toBe('fixture-live-favorite');
  expect(playerUrl.searchParams.get('tab')).toBe('players');
  expect(playerUrl.searchParams.get('group')).toBe('rushing');

  await page.reload();
  await expect(page.getByRole('tab', { name: 'Players' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Rushing', exact: true })).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Back to Scores' }).click();
  await expect(page.getByRole('button', { name: 'Back to Scores' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'W7 Now' })).toHaveAttribute('aria-selected', 'true');
  const scoresUrl = new URL(page.url());
  expect(scoresUrl.pathname).toBe('/statistics/scores');
  expect(scoresUrl.searchParams.get('season')).toBe('2026');
  expect(scoresUrl.searchParams.get('week')).toBe('7');
  expect(scoresUrl.searchParams.get('game')).toBeNull();
  expect(scoresUrl.searchParams.get('tab')).toBeNull();
  expect(scoresUrl.searchParams.get('group')).toBeNull();

  // The rail ends at the current week, so step back to an earlier one.
  await expect(page.getByRole('tab', { name: /^W8/ })).toHaveCount(0);
  const weekSix = page.getByRole('tab', { name: /^W6/ });
  await weekSix.scrollIntoViewIfNeeded();
  await weekSix.click();
  await expect(weekSix).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => new URL(page.url()).searchParams.get('week')).toBe('6');
});

test('the local preseason fixture selects Preseason Week 1 on its first calendar day', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-08-13T17:00:00.000Z') });
  await page.goto('/statistics/scores');
  await page.evaluate(() => {
    localStorage.setItem('gridshift.statisticsNflPhase', 'preseason');
  });
  await page.reload();

  const weekRail = page.getByRole('tablist', { name: 'NFL week' });
  await expect(weekRail.getByRole('tab', { name: 'P1 Now' })).toHaveAttribute('aria-selected', 'true');
  await expect(weekRail.getByRole('tab', { name: 'HOF Preseason' })).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByRole('heading', { name: 'Thursday', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /This Week/i })).toHaveCount(0);
  await expect(page.locator('.scores-scorebug').first()).toHaveAttribute('aria-disabled', 'true');
});

test.describe('in a non-US browser timezone', () => {
  test.use({ timezoneId: 'Pacific/Auckland' });

  test('scheduled scorebugs use the browser timezone for upcoming kickoffs', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-08-13T17:00:00.000Z') });
    await page.goto('/statistics/scores');
    await page.evaluate(() => {
      localStorage.setItem('gridshift.statisticsNflPhase', 'preseason');
    });
    await page.reload();

    await expect(page.getByRole('tab', { name: 'P1 Now' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.scores-scorebug').first().locator('.scores-status')).toHaveText('Scheduled');
    await expect(page.locator('.scores-scorebug').first().locator('.scores-scorebug-topline > span').nth(1))
      .toContainText(/Fri, Aug 14, 11:00 AM (GMT\+12|NZST)/);
  });
});

for (const viewport of MOBILE_STATISTICS_VIEWPORTS) {
  test(`Statistics mobile layouts fit ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });

    await page.goto('/statistics/scores');
    await page.getByRole('group', { name: 'Data source' }).getByRole('button', { name: 'Fixture' }).click();
    const weekSeven = page.getByRole('tab', { name: /^W7/ });
    await weekSeven.scrollIntoViewIfNeeded();
    await weekSeven.click();
    await page.getByRole('button', { name: 'Open Lions at Vikings game details' }).click();
    await expect(page.getByRole('button', { name: 'Back to Scores' })).toBeVisible();

    for (const tab of ['Overview', 'Team Stats', 'Players', 'Play-by-Play']) {
      const detailTab = page.getByRole('tab', { name: tab, exact: true });
      await detailTab.click();
      await expect(detailTab).toHaveAttribute('aria-selected', 'true');
      // A tab panel can render several sections after the tab shell (e.g.
      // Play-by-Play's current drive and play feed); every one keeps the gutter.
      // Query and measure in one synchronous pass so an outgoing panel that
      // React detaches mid-measurement cannot be read.
      await expect(page.locator('.statistics-scores-detail > .scores-detail-tabs-shell ~ *').first()).toBeVisible();
      const geometry = await page.evaluate(() => ({
        gutters: [...document.querySelectorAll('.statistics-scores-detail > .scores-detail-tabs-shell ~ *')]
          .map((section) => {
            const style = getComputedStyle(section);
            return {
              name: section.className,
              left: Number.parseFloat(style.paddingLeft),
              right: Number.parseFloat(style.paddingRight),
            };
          }),
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
      }));
      expect(geometry.gutters.length, tab).toBeGreaterThan(0);
      for (const gutter of geometry.gutters) {
        expect(gutter.left, `${tab} ${gutter.name}`).toBeGreaterThanOrEqual(15);
        expect(gutter.right, `${tab} ${gutter.name}`).toBeGreaterThanOrEqual(15);
      }
      expect(geometry.documentWidth, tab).toBeLessThanOrEqual(geometry.viewportWidth + 1);
    }

    await page.getByRole('tab', { name: 'Players', exact: true }).click();
    const rail = page.getByRole('tablist', { name: 'Player statistic categories' });
    const railGeometry = await rail.evaluate((element) => {
      const buttons = [...element.querySelectorAll('button')];
      const tops = buttons.map((button) => button.getBoundingClientRect().top);
      return {
        flexWrap: getComputedStyle(element).flexWrap,
        topSpread: Math.max(...tops) - Math.min(...tops),
      };
    });
    expect(railGeometry.flexWrap).toBe('nowrap');
    expect(railGeometry.topSpread).toBeLessThanOrEqual(1);

    await page.getByRole('tab', { name: 'Rushing', exact: true }).click();
    const sortSelect = page.locator('#scores-player-sort-rushing');
    await expect(sortSelect).toBeVisible();
    await sortSelect.selectOption('2');
    const mobilePlayerNames = page.locator('.scores-player-cards > article > header strong');
    await expect(mobilePlayerNames).toHaveText(['Jahmyr Gibbs', 'David Montgomery', 'Aaron Jones']);
    await page.getByRole('button', { name: 'Sort Rushing by AVG ascending' }).click();
    await expect(mobilePlayerNames).toHaveText(['Aaron Jones', 'David Montgomery', 'Jahmyr Gibbs']);

    await page.goto('/statistics/schedule?mode=team');
    const option = page.locator('.statistics-schedule-team-option').first();
    await expect(option).toBeAttached();
    const teamOptionGeometry = await option.evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      backgroundImage: getComputedStyle(element).backgroundImage,
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
    }));
    expect(teamOptionGeometry.height).toBeGreaterThanOrEqual(56);
    expect(teamOptionGeometry.backgroundImage).toContain('linear-gradient');
    expect(teamOptionGeometry.documentWidth).toBeLessThanOrEqual(teamOptionGeometry.viewportWidth + 1);

    await page.goto('/statistics/standings');
    // Standings is a div grid with ARIA table roles and no horizontal
    // scrollport: on a phone every column must fit inside the table itself.
    const standingsTable = page.getByRole('table', { name: 'Division standings' });
    await expect(standingsTable).toBeVisible();
    const standingsGeometry = await standingsTable.evaluate((element) => {
      const headers = element.querySelectorAll('.statistics-standings-thead-row > [role="columnheader"]');
      const cells = element.querySelector('.statistics-standings-row').querySelectorAll('[role="cell"]');
      const tableRect = element.getBoundingClientRect();
      const finalCellRect = cells[cells.length - 1].getBoundingClientRect();
      return {
        columnCount: headers.length,
        rowColumnCount: cells.length,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        finalCellRight: finalCellRect.right,
        tableRight: tableRect.right,
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
      };
    });
    expect(standingsGeometry.columnCount).toBe(7);
    expect(standingsGeometry.rowColumnCount).toBe(7);
    expect(standingsGeometry.scrollWidth).toBeLessThanOrEqual(standingsGeometry.clientWidth + 1);
    expect(standingsGeometry.finalCellRight).toBeLessThanOrEqual(standingsGeometry.tableRight + 1);
    expect(standingsGeometry.documentWidth).toBeLessThanOrEqual(standingsGeometry.viewportWidth + 1);
    await expect(standingsTable.locator('.statistics-standings-team-name')).toHaveCount(0);
  });
}

test('a live ESPN week refreshes through the shared proxy after eight seconds', async ({ page }) => {
  const season = new Date().getFullYear();
  let espnProxyRequests = 0;
  let providerBaseTime = new Date(`${season}-08-13T23:30:00.000Z`);
  const calendar = [{
    value: '1',
    entries: [
      { label: 'Hall of Fame Weekend', alternateLabel: 'HOF' },
      { label: 'Preseason Week 1', alternateLabel: 'Pre Wk 1' },
      { label: 'Preseason Week 2', alternateLabel: 'Pre Wk 2' },
      { label: 'Preseason Week 3', alternateLabel: 'Pre Wk 3' },
    ],
  }];
  const makeLivePayload = (clock) => ({
    leagues: [{ calendar }],
    events: [{
      id: '401-live',
      date: `${season}-08-13T23:00:00.000Z`,
      status: {
        period: 1,
        displayClock: clock,
        type: {
          name: 'STATUS_IN_PROGRESS',
          state: 'in',
          completed: false,
          description: 'In Progress',
          shortDetail: `${clock} - 1st`,
        },
      },
      competitions: [{
        venue: { fullName: 'Paycor Stadium', address: { city: 'Cincinnati', state: 'OH', country: 'USA' } },
        broadcasts: [{ names: ['NFL Network'] }],
        competitors: [
          { homeAway: 'away', score: '3', possession: true, team: { abbreviation: 'DET', shortDisplayName: 'Lions' } },
          { homeAway: 'home', score: '0', team: { abbreviation: 'CIN', shortDisplayName: 'Bengals' } },
        ],
      }],
    }],
  });

  await page.clock.install({ time: new Date(`${season}-08-13T23:30:00.000Z`) });
  await page.route('https://site.api.espn.com/**', async (route) => {
    const url = new URL(route.request().url());
    const payload = url.searchParams.get('week') === '2'
      ? makeLivePayload('4:12')
      : { leagues: [{ calendar }], events: [] };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });
  await page.route('**/api/statistics/scores/espn-week**', async (route) => {
    espnProxyRequests += 1;
    const url = new URL(route.request().url());
    const clock = espnProxyRequests > 1 ? '4:04' : '4:12';
    const providerFetchedAt = new Date(
      providerBaseTime.getTime() + Math.max(0, espnProxyRequests - 1) * 8_000,
    ).toISOString();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        provider: 'espn',
        season,
        phase: url.searchParams.get('phase'),
        week: Number(url.searchParams.get('week')),
        scoreboard: makeLivePayload(clock),
        cache: { hit: false, fetchedAt: providerFetchedAt },
      }),
    });
  });

  await page.goto('/statistics/scores');
  await expect(page.getByRole('group', { name: 'Data source' })).toBeVisible();
  const loadedAt = await page.evaluate(() => Date.now() + 5_000);
  providerBaseTime = new Date(loadedAt);
  await page.clock.pauseAt(loadedAt);
  await page.getByRole('button', { name: 'Preseason', exact: true }).click();
  await page.getByRole('group', { name: 'Data source' })
    .getByRole('button', { name: 'ESPN live' })
    .click();

  await expect(page.locator('.scores-status.is-live')).toContainText('4:12');
  await expect.poll(() => espnProxyRequests).toBeGreaterThan(0);
  await page.clock.fastForward(1_000);
  await expect(page.locator('.scores-status.is-live')).toContainText('4:12');
  const espnScorebug = page.locator('.scores-scorebug').first();
  await expect(espnScorebug.locator('.scores-possession')).toHaveCount(1);
  await expect(espnScorebug.locator('.scores-possession')).toHaveAttribute('aria-label', 'Lions possession');
  await expect(espnScorebug).toHaveAttribute('aria-disabled', 'true');
  await expect(espnScorebug).toHaveAttribute('aria-label', 'Lions at Bengals');
  await espnScorebug.click({ force: true });
  await expect(page.getByRole('button', { name: 'Back to Scores' })).toHaveCount(0);
  const initialProxyRequests = espnProxyRequests;
  await page.clock.fastForward(7_000);
  await expect.poll(() => espnProxyRequests).toBeGreaterThan(initialProxyRequests);
  await expect(page.locator('.scores-status.is-live')).toContainText('4:04');
});

test('the canonical BALLDONTLIE snapshot keeps the scorecard clock and latest play together', async ({ page }) => {
  const season = new Date().getFullYear();
  const now = new Date(`${season}-08-13T23:30:00.000Z`);
  let providerAnchorTime = now.toISOString();
  let liveWeekRequests = 0;
  let serveUpdatedPlay = false;
  let laterPlay = null;
  let awayTimeouts = 1;
  let drilldownOpened = false;
  let updatedProviderAnchorTime = null;
  await page.clock.install({ time: now });
  const liveGame = {
    id: 1393553,
    visitor_team: { abbreviation: 'TEN', full_name: 'Tennessee Titans' },
    home_team: { abbreviation: 'SF', full_name: 'San Francisco 49ers' },
    venue: "Levi's Stadium",
    week: 2,
    date: `${season}-08-13T23:00:00.000Z`,
    season,
    season_type: 1,
    status_state: 'in_progress',
    status: '4:12 - 1st',
    visitor_team_score: 3,
    home_team_score: 7,
  };
  const capabilities = { games: true, stats: true, teamStats: true, plays: true, liveScores: true };
  const cadence = { scoresLiveEnabled: true, scoresLiveMs: 8000, scoresIdleMs: 30000, maxBackoffMs: 120000 };

  await page.route('**/api/statistics/scores/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/status')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          provider: 'balldontlie',
          apiKeyReady: true,
          available: true,
          capabilities,
          cadence,
        }),
      });
      return;
    }
    if (url.pathname.endsWith('/espn-week')) {
      await route.fulfill({ json: { ok: true, phase: url.searchParams.get('phase'), scoreboard: { events: [{
        id: '401772002',
        date: liveGame.date,
        status: { period: 1, displayClock: '4:12', type: { state: 'in' } },
        competitions: [{
          competitors: [
            { homeAway: 'away', team: { id: '10', abbreviation: 'TEN' }, records: [{ type: 'total', summary: '2-1' }] },
            { homeAway: 'home', team: { id: '25', abbreviation: 'SF' }, records: [{ type: 'total', summary: '1-2' }] },
          ],
          situation: { possession: '10', awayTimeouts, homeTimeouts: 2 },
        }],
      }] } } });
      return;
    }
    const isLiveWeek = url.pathname.endsWith('/live-week');
    if (isLiveWeek) liveWeekRequests += 1;
    const playUpdated = isLiveWeek && serveUpdatedPlay;
    const providerFetchedAt = isLiveWeek && drilldownOpened
      ? updatedProviderAnchorTime ?? providerAnchorTime
      : providerAnchorTime;
    const currentGame = isLiveWeek && drilldownOpened
      ? { ...liveGame, status: '3:42 - 1st', visitor_team_score: 10 }
      : liveGame;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        provider: 'balldontlie',
        season,
        phase: url.searchParams.get('phase') ?? 'preseason',
        week: Number(url.searchParams.get('week') ?? 2),
        games: [playUpdated && !drilldownOpened
          ? { ...currentGame, status: '3:52 - 1st', visitor_team_score: 10 }
          : currentGame],
        ...(url.pathname.endsWith('/detail') && laterPlay?.id === 'latest-review' ? { plays: [laterPlay] } : {}),
        liveGameSnapshots: isLiveWeek ? [{
          gameId: String(liveGame.id),
          latestPlay: {
            id: playUpdated ? 'latest-penalty' : 'latest-completion',
            text: playUpdated ? 'PENALTY on SF, Defensive Holding' : 'Pass complete to TEN 18 for 12 yards',
            type_slug: playUpdated ? 'penalty' : 'pass-complete',
            period: 1,
            clock_display: playUpdated ? '03:52' : '04:12',
            start_down: 1,
            start_distance: 10,
            start_yard_line: 42,
            end_yard_line: playUpdated ? 42 : 30,
            end_down_distance_text: '2nd & 4 at TEN 42',
            team: { abbreviation: 'TEN' },
            scoring_play: false,
            ...(playUpdated ? { away_score: 10, home_score: 7 } : {}),
            ...laterPlay,
          },
          freshness: {
            providerFetchedAt,
            receivedAt: providerFetchedAt,
            ageMs: 0,
            stale: false,
            refreshAfterMs: 8_000,
          },
          cache: { hit: false, coalesced: false, stale: false, ageMs: 0, fetchedAt: providerFetchedAt },
        }] : [],
        capabilities,
        cadence,
        freshness: {
          providerFetchedAt,
          receivedAt: providerFetchedAt,
          ageMs: 0,
          stale: false,
          refreshAfterMs: 8000,
          nextRefreshAt: new Date(Date.parse(providerFetchedAt) + 8000).toISOString(),
        },
        cache: { hit: false, coalesced: false, stale: false, ageMs: 0, fetchedAt: providerFetchedAt },
      }),
    });
  });

  await page.goto('/statistics/scores');
  await expect(page.getByRole('group', { name: 'Data source' })).toBeVisible();
  const loadedAt = await page.evaluate(() => Date.now() + 5_000);
  providerAnchorTime = new Date(loadedAt).toISOString();
  await page.clock.pauseAt(loadedAt);
  await page.getByRole('group', { name: 'Data source' })
    .getByRole('button', { name: 'BALLDONTLIE API' })
    .click();
  await page.getByRole('button', { name: 'Preseason', exact: true }).click();

  const status = page.locator('.scores-status.is-live');
  await expect(status).toContainText('4:12');
  await expect(page.locator('.scores-latest-play')).toContainText('Latest play');
  await expect(page.locator('.scores-latest-play')).toContainText('Pass complete');
  await expect(page.locator('.scores-possession')).toHaveCount(1);
  await expect(page.locator('.scores-possession')).toHaveAttribute('aria-label', 'Tennessee Titans possession');
  await expect(page.locator('.scores-scorebug-situation')).toContainText('1st & 10');
  // A completed pass in bounds keeps the clock running: the shared clock ticks
  // down from the provider sample, with no held reason.
  await page.clock.fastForward(3_000);
  await expect(status).toContainText('Q1 · 4:09');
  await expect(status.locator('.live-game-clock__reason')).toHaveCount(0);
  const liveWeekRequestsBeforeRepeat = liveWeekRequests;
  await page.clock.fastForward(5_000);
  await expect.poll(() => liveWeekRequests).toBeGreaterThan(liveWeekRequestsBeforeRepeat);
  await page.clock.fastForward(4_000);
  await expect(status).toContainText('Q1 · 4:00');
  const liveWeekRequestsBeforePlay = liveWeekRequests;
  serveUpdatedPlay = true;
  await page.clock.fastForward(8_000);
  await expect.poll(() => liveWeekRequests).toBeGreaterThan(liveWeekRequestsBeforePlay);
  await expect(page.locator('.scores-latest-play')).toContainText('Penalty');
  // The flag's sample is authoritative: the display moves to it and holds.
  await expect(status).toContainText('3:52');
  await expect(status.locator('.live-game-clock__reason')).toHaveText('Flag');
  await expect(page.locator('.scores-scorebug-team').nth(0).locator('b')).toHaveText('10');
  await expect(page.locator('.scores-scorebug-team').nth(1).locator('b')).toHaveText('7');
  await page.clock.fastForward(5_000);
  await expect(status).toContainText('3:52');
  await expect(status).not.toContainText('Clock held');

  drilldownOpened = true;
  updatedProviderAnchorTime = await page.evaluate(() => new Date(Date.now() + 30_000).toISOString());
  await page.getByRole('button', {
    name: 'Open Tennessee Titans at San Francisco 49ers game details',
  }).click();
  // The drilldown hero reads the same shared clock as the scorecard.
  const hero = page.locator('.scores-detail-hero');
  const heroClock = hero.locator('.scores-detail-status > strong');
  const heroTime = heroClock.locator('.live-game-clock__time');
  const heroReason = heroClock.locator('.live-game-clock__reason');
  const expectCenteredUnderClock = async () => {
    const clock = await heroTime.boundingBox();
    const reason = await heroReason.boundingBox();
    expect(reason.y).toBeGreaterThanOrEqual(clock.y + clock.height);
    expect(Math.abs(reason.x + reason.width / 2 - (clock.x + clock.width / 2))).toBeLessThan(1);
  };
  await expect(heroClock).toContainText('3:52');
  await expect(heroReason).toHaveText('Flag');
  await expect(heroReason).toHaveCSS('background-color', 'rgb(245, 183, 0)');
  await expectCenteredUnderClock();
  await expect(hero.locator('.scores-detail-team.is-away b')).toHaveText('TEN · 2-1');
  await expect(hero.locator('.scores-detail-team.is-home b')).toHaveText('SF · 1-2');
  const awayTimeoutMarkers = hero.locator('.scores-detail-team.is-away .scores-timeouts');
  const homeTimeoutMarkers = hero.getByRole('img', { name: 'San Francisco 49ers 2 timeouts remaining' });
  await expect(awayTimeoutMarkers).toHaveAccessibleName('Tennessee Titans 1 timeout remaining');
  await expect(awayTimeoutMarkers.locator('span')).toHaveCount(3);
  await expect(awayTimeoutMarkers.locator('.is-available')).toHaveCount(1);
  await expect(homeTimeoutMarkers).toBeVisible();
  await expect(homeTimeoutMarkers.locator('.is-available')).toHaveCount(2);
  await expect(hero.getByRole('img', { name: 'Tennessee Titans possession' })).toBeVisible();
  await expect(hero.getByText('2nd & 4 · TEN 42')).toBeVisible();
  await expect(page.locator('.scores-detail-latest')).toContainText('1st & 10');
  await expect(page.locator('.scores-detail-team.is-away > em')).toHaveText('10');
  await expect(page.locator('.scores-detail-team.is-home > em')).toHaveText('7');

  const liveWeekRequestsBeforeUpdate = liveWeekRequests;
  await page.clock.fastForward(30_000);
  await expect.poll(() => liveWeekRequests).toBeGreaterThan(liveWeekRequestsBeforeUpdate);
  // The new sample sits ten seconds below the held 3:52, so the display eases
  // down to it (never upward) and then runs: the game clock has moved past the
  // flag, so the flag no longer explains a held clock and no reason shows.
  await expect(heroClock).toContainText('Q1 · 3:47');
  await page.clock.fastForward(1_000);
  await expect(heroClock).toContainText(/Q1 · 3:4[12]/);
  await expect(heroReason).toHaveCount(0);
  await expect(page.locator('.scores-detail-team.is-away > em')).toHaveText('10');
  await expect(page.locator('.scores-detail-team.is-home > em')).toHaveText('7');

  awayTimeouts = 0;
  laterPlay = { id: 'latest-timeout', text: 'Timeout #3 by TEN', type_slug: 'timeout', clock_display: '3:40' };
  await page.clock.fastForward(8_000);
  await expect(heroReason).toHaveText('TEN timeout');
  await expect(heroTime).toHaveText('Q1 · 3:40');
  // A stoppage is part of the game's sequence: the latest-play row follows it.
  await expect(page.locator('.scores-detail-latest')).toContainText('Timeout');
  await expectCenteredUnderClock();
  await expect(awayTimeoutMarkers).toHaveAccessibleName('Tennessee Titans 0 timeouts remaining');
  await expect(awayTimeoutMarkers.locator('span')).toHaveCount(3);
  await expect(awayTimeoutMarkers.locator('.is-available')).toHaveCount(0);
  await expect(hero.getByRole('img', { name: 'Tennessee Titans possession' })).toBeVisible();

  const playByPlay = page.getByRole('tab', { name: 'Play-by-Play' });
  await playByPlay.click();
  await expect(playByPlay).toHaveAttribute('aria-selected', 'true');
  for (const play of [
    { id: 'incomplete', text: 'Pass incomplete.', type_slug: 'pass-incompletion', clock_display: '3:36' },
    { id: 'bounds', text: 'Runner pushed out of bounds.', type_slug: 'rush', clock_display: '3:30' },
  ]) {
    laterPlay = play;
    await page.clock.fastForward(8_000);
    await expect(heroTime).toHaveText(`Q1 · ${play.clock_display}`);
    await expect(heroReason).toHaveCount(0);
    await expect(page.locator('.scores-detail-latest')).toContainText(play.text);
    await page.clock.fastForward(3_000);
    await expect(heroTime).toHaveText(`Q1 · ${play.clock_display}`);
  }

  laterPlay = {
    id: 'latest-review',
    text: 'T.Spears right end to TEN 48 for 6 yards (F.Warner). The Replay Official reviewed the play. The ruling on the field stands.',
    short_text: 'Tyjae Spears 6 Yd Rush',
    type_slug: 'rush',
    clock_display: '3:25',
    period: 1,
    start_down: 1,
    start_distance: 10,
    team: { abbreviation: 'TEN' },
  };
  await page.clock.fastForward(8_000);
  await expect(heroReason).toHaveText('Review');
  await expect(page.locator('.scores-detail-latest')).toContainText('Ruling stands.');
  await page.locator('.scores-drive-header').click();
  await expect(page.locator('.scores-play__text')).toContainText('Ruling stands.');
});

test('forced local BALLDONTLIE loads preseason rows and refreshes the narrow live-week route', async ({ page }) => {
  const season = new Date().getFullYear();
  let espnRequests = 0;
  let espnProxyRequests = 0;
  let liveWeekRequests = 0;
  let requestedDetailGameId = null;
  let requestedDetailPhase = null;
  const scoresPhases = [];

  await page.route('**/api/statistics/scores/**', async (route) => {
    const url = new URL(route.request().url());
    const status = {
      provider: 'balldontlie',
      providerLabel: 'BALLDONTLIE',
      apiKeyReady: true,
      available: true,
      overrideAllowed: true,
      overrideApplied: true,
      requestedSource: 'balldontlie',
      selectionReason: 'developer-override',
      message: 'Statistics Scores is using the BALLDONTLIE API developer source.',
    };
    if (url.pathname.endsWith('/status')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ...status }) });
      return;
    }
    if (url.pathname.endsWith('/espn-week')) {
      espnProxyRequests += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          provider: 'espn',
          season,
          phase: url.searchParams.get('phase'),
          week: Number(url.searchParams.get('week')),
          scoreboard: {
            events: [{
              id: 'espn-det-cin',
              date: `${season}-08-13T23:00:00.000Z`,
              status: {
                type: {
                  name: 'STATUS_FINAL',
                  state: 'post',
                  completed: true,
                  shortDetail: 'Final',
                },
              },
              competitions: [{
                broadcasts: [{ names: ['NFL Network'] }],
                competitors: [
                  { homeAway: 'away', score: '17', team: { abbreviation: 'DET', shortDisplayName: 'Lions' } },
                  { homeAway: 'home', score: '24', team: { abbreviation: 'CIN', shortDisplayName: 'Bengals' } },
                ],
              }],
            }],
            leagues: [{ calendar: [] }],
          },
          cache: { hit: false, fetchedAt: new Date().toISOString() },
        }),
      });
      return;
    }
    if (url.pathname.endsWith('/live-week')) {
      liveWeekRequests += 1;
      const providerFetchedAt = new Date().toISOString();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          provider: 'balldontlie',
          season,
          phase: url.searchParams.get('phase'),
          week: Number(url.searchParams.get('week')),
          games: [{
            id: 1393548,
            visitor_team: { abbreviation: 'DET', full_name: 'Detroit Lions' },
            home_team: { abbreviation: 'CIN', full_name: 'Cincinnati Bengals' },
            venue: 'Paycor Stadium',
            week: 2,
            date: `${season}-08-13T23:00:00.000Z`,
            season,
            season_type: 1,
            status_state: 'completed',
            status: 'Final',
            visitor_team_score: 17,
            home_team_score: 24,
          }],
          capabilities: { games: true, stats: true, teamStats: true, plays: true, liveScores: true },
          cadence: { scoresLiveEnabled: true, scoresLiveMs: 1000, scoresIdleMs: 30000, maxBackoffMs: 120000 },
          freshness: {
            providerFetchedAt,
            receivedAt: providerFetchedAt,
            ageMs: 0,
            stale: false,
            refreshAfterMs: 30000,
            nextRefreshAt: new Date(Date.now() + 30000).toISOString(),
          },
          cache: { hit: false, coalesced: false, stale: false, ageMs: 0, fetchedAt: providerFetchedAt },
        }),
      });
      return;
    }
    scoresPhases.push(url.searchParams.get('phase'));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        ...status,
        season,
        phase: url.searchParams.get('phase') ?? 'regular',
        games: [{
          id: 1393547,
          visitor_team: { abbreviation: 'CAR', full_name: 'Carolina Panthers' },
          home_team: { abbreviation: 'ARI', full_name: 'Arizona Cardinals' },
          venue: 'Tom Benson Hall of Fame Stadium',
          week: 1,
          date: `${season}-08-07T00:00:00.000Z`,
          season,
          postseason: false,
          status: 'Final',
        }, {
          id: 1393548,
          visitor_team: { abbreviation: 'DET', full_name: 'Detroit Lions' },
          home_team: { abbreviation: 'CIN', full_name: 'Cincinnati Bengals' },
          venue: 'Paycor Stadium',
          week: 2,
          date: `${season}-08-13T23:00:00.000Z`,
          season,
          postseason: false,
          status: 'Final',
          visitor_team_score: 17,
          home_team_score: 24,
        }],
      }),
    });
  });
  await page.route('https://site.api.espn.com/**', async (route) => {
    espnRequests += 1;
    await route.fulfill({ status: 500, body: 'ESPN should not be requested in forced BALLDONTLIE mode.' });
  });
  await page.route('**/api/statistics/scores/game/*/detail*', async (route) => {
    const url = new URL(route.request().url());
    requestedDetailGameId = url.pathname.split('/').at(-2);
    requestedDetailPhase = url.searchParams.get('phase');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        provider: 'balldontlie',
        gameId: 1393548,
        phase: 'preseason',
        seasonType: 1,
        game: {
          id: 1393548,
          visitor_team: { abbreviation: 'DET', full_name: 'Detroit Lions' },
          home_team: { abbreviation: 'CIN', full_name: 'Cincinnati Bengals' },
          venue: 'Paycor Stadium',
          status: 'Final',
          visitor_team_score: 17,
          home_team_score: 24,
        },
        teamStats: [
          { team: { abbreviation: 'DET' }, total_yards: 80, net_passing_yards: 69, rushing_yards: 11 },
          { team: { abbreviation: 'CIN' }, total_yards: 94, net_passing_yards: 69, rushing_yards: 25 },
        ],
        playerStats: [
          {
            player: { first_name: 'Luke', last_name: 'Altmyer' }, team: { abbreviation: 'DET' },
            passing_completions: 6, passing_attempts: 10, passing_yards: 69, passing_interceptions: 1,
          },
          {
            player: { first_name: 'Joe', last_name: 'Flacco' }, team: { abbreviation: 'CIN' },
            passing_completions: 5, passing_attempts: 8, passing_yards: 51, passing_touchdowns: 1,
          },
        ],
        plays: [{
          id: 'p1', text: 'Touchdown pass.', type_text: 'Passing Touchdown', period: 1,
          clock_display: '9:35', team: { abbreviation: 'CIN' }, scoring_play: true,
          start_down: 2, start_distance: 4, start_yards_to_endzone: 4, away_score: 0, home_score: 6,
        },
        { id: 'q1', text: 'END QUARTER 1', period: 1, clock_display: '0:00' },
        { id: 'half', type_text: 'End of Half', period: 2, clock_display: '0:00' },
        { id: 'q3', text: 'END OF QUARTER 3', period: 3, clock_display: '0:00' },
        {
          id: 'warning', text: 'Two-Minute Warning', type_slug: 'two-minute-warning', period: 4,
          clock_display: '2:00', wallclock: `${season}-08-14T02:26:29.000Z`, team: { abbreviation: 'DET' },
        },
        {
          id: 'game-end', text: 'END GAME', type_slug: 'end-of-game', period: 4,
          clock_display: '0:00', wallclock: `${season}-08-14T02:26:29.000Z`,
        }],
        scoringPlays: [],
        coverage: { game: true, teamStats: true, playerStats: true, plays: true, scoring: true },
        meta: {},
      }),
    });
  });

  await page.goto('/statistics/scores');
  await page.getByRole('group', { name: 'Data source' })
    .getByRole('button', { name: 'BALLDONTLIE API' })
    .click();
  await page.getByRole('button', { name: 'Preseason', exact: true }).click();

  const weekRail = page.getByRole('tablist', { name: 'NFL week' });
  await expect(weekRail).toBeVisible();
  await expect(weekRail.getByRole('tab', { name: /Pre Wk 1/ })).toBeVisible();
  const completedBdlGame = page.getByRole('button', {
    name: 'Open Detroit Lions at Cincinnati Bengals game details',
  });
  await expect(completedBdlGame).toBeVisible();
  expect(scoresPhases).toContain('preseason');
  await expect.poll(() => liveWeekRequests).toBeGreaterThan(0);
  await expect(completedBdlGame).toContainText('NFL Network');
  await expect(completedBdlGame).not.toContainText('TV TBD');
  expect(espnProxyRequests).toBeGreaterThan(0);
  expect(espnRequests).toBe(0);

  await completedBdlGame.click();
  await expect(page.getByRole('button', { name: 'Back to Scores' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.scores-detail-hero > footer')).toContainText('NFL Network');
  await expect(page.locator('.scores-detail-hero > footer')).not.toContainText('TV TBD');
  const detailTeamText = await page.locator('.scores-detail-team').allTextContents();
  expect(detailTeamText.join(' ')).not.toContain('Ball');
  await expect.poll(() => requestedDetailGameId).toBe('1393548');
  expect(requestedDetailPhase).toBe('preseason');
  await expect(page.getByRole('region', { name: 'Leaders' }).getByRole('button', { name: /Luke Altmyer .*69 yds/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Team Stats' }).click();
  await expect(page.getByText('Total yards')).toBeVisible();
  await page.getByRole('tab', { name: 'Play-by-Play' }).click();
  await expect(page.getByText('END QUARTER 1')).toHaveCount(0);
  await expect(page.locator('.scores-drive-header')).not.toContainText('provider sequence');
  await expect(page.locator('.scores-drive-header').first()).toContainText('1 play');
  await expect(page.getByRole('status', { name: 'End of game' })).toContainText('End of game');
  await expect(page.getByRole('status', { name: 'End of game' })).toContainText('Game ended with 2:00 remaining');

  await page.getByRole('button', { name: 'Back to Scores' }).click();
  await expect(weekRail.getByRole('tab', { name: /Pre Wk 1/ })).toHaveAttribute('aria-selected', 'true');
  await expect(completedBdlGame).toBeVisible();
});

test('the developer source control remains contained on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/statistics/scores');

  const control = page.locator('.scores-developer-source');
  await expect(control).toBeVisible();
  const geometry = await control.evaluate((element) => ({
    left: element.getBoundingClientRect().left,
    right: element.getBoundingClientRect().right,
    viewportWidth: document.documentElement.clientWidth,
    documentWidth: document.documentElement.scrollWidth,
  }));
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth + 1);
  expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewportWidth + 1);
});
