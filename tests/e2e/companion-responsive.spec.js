import { expect, test } from '@playwright/test';
import {
  TEST_LEAGUE_ID,
  TEST_SEASON,
  drafts,
  league,
  leagueUsers,
  leaguesBySeason,
  matchupsForWeek,
  persistedSleeperState,
  players,
  rosters,
  tradedPicks,
  weeklyStatsForWeek,
} from '../fixtures/tradeFixtures.js';
import { installTradeFixtures } from './tradeTestHarness.js';
import { baselineScope, MATCHUP_PROJECTION_BASELINE_STORAGE_KEY, scoringFingerprint } from '../../src/utils/matchupProjectionBaseline.js';

// Live matchup reads may add a cache-busting query, so match the week with or
// without one (and without also catching weeks 10-18).
function sleeperMatchupsUrl(week) {
  return new RegExp(`/v1/league/${TEST_LEAGUE_ID}/matchups/${week}(?:\\?.*)?$`);
}

const MOBILE_VIEWPORTS = [
  { name: 'small-phone', width: 320, height: 568 },
  { name: 'common-phone', width: 390, height: 844 },
  { name: 'large-phone', width: 430, height: 932 },
  { name: 'phone-landscape', width: 568, height: 320 },
  { name: 'tablet-portrait', width: 768, height: 1024 },
];

const RESPONSIVE_ROUTES = [
  '/fantasy/rosters',
  '/fantasy/rankings',
  '/fantasy/matchups',
  '/fantasy/waivers',
  '/fantasy/rosters?sub=picks',
  '/league/standings',
  '/league/history',
  '/league/activity',
  '/fantasy/heatmap',
  '/fantasy/scoring',
];

test.beforeEach(async ({ page }) => {
  await installTradeFixtures(page, responsiveFixtureOverrides());
});

test('Fantasy Matchups returns without a skeleton or entrance and still animates a new week', async ({ page }) => {
  await page.goto('/fantasy/matchups');
  const frame = page.locator('.companion-matchup');
  const masthead = page.locator('.companion-matchup-masthead');
  await expect(masthead).toBeVisible();
  await expect(frame).toHaveAttribute('data-matchup-entrance', 'animate');
  await expect(masthead).toHaveClass(/gridshift-reveal/);
  const weekLabel = (await page.getByRole('button', { name: /^Choose matchup week\. Week \d+ selected\.$/ }).getAttribute('aria-label')) ?? '';
  const currentWeek = Number(/Week (\d+)/.exec(weekLabel)?.[1]);
  expect(currentWeek).toBeGreaterThan(2);

  const fantasyTabs = page.getByRole('tablist', { name: 'Fantasy views' });
  await fantasyTabs.getByRole('tab', { name: 'Rankings', exact: true }).click();
  await expect(masthead).not.toBeVisible();
  // Slow the return refresh so the retained content is checked while it is
  // pending as well as after it settles. Other fixture routes stay intact.
  await page.route(`**/matchups/${currentWeek}*`, async (route) => {
    await new Promise(resolve => setTimeout(resolve, 700));
    await route.fallback();
  });
  await page.evaluate(() => {
    window.matchupReturnFrames = [];
    window.matchupReturnObserver = new MutationObserver(() => {
      window.matchupReturnFrames.push({
        skeleton: [...document.querySelectorAll('[aria-label="Preparing matchup"]')].some(node => node.checkVisibility()),
        animated: [...document.querySelectorAll('.companion-matchup-masthead.gridshift-reveal')].some(node => node.checkVisibility()),
      });
    });
    window.matchupReturnObserver.observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  await fantasyTabs.getByRole('tab', { name: 'Matchups', exact: true }).click();
  await expect(masthead).toBeVisible();
  await expect(frame).toHaveAttribute('data-matchup-entrance', 'static');
  await expect(page.getByRole('button', { name: `Refresh Week ${currentWeek} matchup`, exact: true })).toBeEnabled();
  await expect(masthead).not.toHaveClass(/gridshift-reveal/);
  const frames = await page.evaluate(() => {
    window.matchupReturnObserver.disconnect();
    return window.matchupReturnFrames;
  });
  expect(frames.length).toBeGreaterThan(0);
  expect(frames.some(frame => frame.skeleton || frame.animated)).toBe(false);

  // Main-section navigation also retains visited Fantasy views.
  await page.getByRole('button', { name: 'League', exact: true }).click();
  await page.getByRole('button', { name: 'Fantasy', exact: true }).click();
  await expect(masthead).toBeVisible();
  await expect(frame).toHaveAttribute('data-matchup-entrance', 'static');
  await expect(masthead).not.toHaveClass(/gridshift-reveal/);

  await page.getByRole('button', { name: `Choose matchup week. Week ${currentWeek} selected.` }).click();
  await page.getByRole('button', { name: 'Week 2', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Choose matchup week. Week 2 selected.' })).toBeVisible();
  await expect(frame).toHaveAttribute('data-matchup-entrance', 'animate');
  await expect(masthead).toHaveClass(/gridshift-reveal/);

  await page.reload();
  await expect(masthead).toBeVisible();
  await expect(frame).toHaveAttribute('data-matchup-entrance', 'animate');
});

for (const [route, label] of [
  ['rosters', 'Rosters'],
  ['rankings', 'Rankings'],
  ['schedule', 'Schedule Beta'],
  ['injuries', 'Injuries Beta'],
  ['heatmap', 'Heatmap'],
  ['defenses', 'Defenses'],
]) {
  test(`Fantasy ${label} enters once and returns without replaying or flashing placeholders`, async ({ page }) => {
    if (route === 'rankings') {
      await page.addInitScript(() => {
        window.fantasyIntervals = new Map();
        const originalSet = window.setInterval;
        const originalClear = window.clearInterval;
        window.setInterval = (...args) => {
          const id = originalSet(...args);
          window.fantasyIntervals.set(id, new Error().stack);
          return id;
        };
        window.clearInterval = (id) => {
          window.fantasyIntervals.delete(id);
          originalClear(id);
        };
      });
    }
    if (route === 'injuries') {
      const fixtures = responsiveFixtureOverrides();
      await installTradeFixtures(page, {
        ...fixtures,
        players: { ...fixtures.players, 101: { ...fixtures.players[101], injury_status: 'Out' } },
      });
    }
    // Optional enrichment unavailable: the Sleeper report must remain usable.
    await page.route('**/api/fantasy/player-designations**', route => route.fulfill({
      status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Unavailable' }),
    }));
    await page.goto(`/fantasy/${route}`);
    const content = page.locator('.gs-loadswap__content');
    await expect(content).toBeVisible({ timeout: 15000 });
    await expect(content).toHaveClass(/gridshift-reveal/);
    await content.evaluate(node => { window.retainedFantasyContent = node; window.retainedFantasyRow = node.querySelector('.companion-player-row'); });
    const rankingsTimers = () => page.evaluate(() => [...window.fantasyIntervals.values()].filter(stack => stack.includes('CompanionRankings.jsx')).length);
    if (route === 'rankings') await expect.poll(rankingsTimers).toBe(1);
    const tabs = page.getByRole('tablist', { name: 'Fantasy views' });
    await tabs.getByRole('tab', { name: 'Scoring', exact: true }).click();
    await expect(content).toBeHidden();
    if (route === 'rankings') await expect.poll(rankingsTimers).toBe(0);
    await page.evaluate(() => {
      window.fantasyReturnFrames = [];
      window.fantasyReturnObserver = new MutationObserver(() => {
        window.fantasyReturnFrames.push({
          animated: [...document.querySelectorAll('.gs-loadswap__content.gridshift-reveal')].some(node => node.checkVisibility()),
          skeleton: [...document.querySelectorAll('.gs-loadswap__skeleton')].some(node => node.checkVisibility()),
        });
      });
      window.fantasyReturnObserver.observe(document.body, { childList: true, subtree: true, attributes: true });
    });
    await tabs.getByRole('tab', { name: label, exact: true }).click();
    await expect(content).toBeVisible();
    await expect(content).not.toHaveClass(/gridshift-reveal/);
    expect(await content.evaluate(node => node === window.retainedFantasyContent)).toBe(true);
    if (route === 'rankings') {
      expect(await content.evaluate(node => node.querySelector('.companion-player-row') === window.retainedFantasyRow)).toBe(true);
    }
    if (route === 'rankings') await expect.poll(rankingsTimers).toBe(1);
    const frames = await page.evaluate(() => {
      window.fantasyReturnObserver.disconnect();
      return window.fantasyReturnFrames;
    });
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.filter(frame => frame.animated || frame.skeleton)).toEqual([]);
    await page.reload();
    await expect(content).toBeVisible({ timeout: 15000 });
    await expect(content).toHaveClass(/gridshift-reveal/);
  });
}

test('Fantasy Schedule still animates an explicit view change after a static tab return', async ({ page }) => {
  await page.goto('/fantasy/schedule');
  const content = page.locator('.gs-loadswap__content');
  await expect(content).toBeVisible();
  const tabs = page.getByRole('tablist', { name: 'Fantasy views' });
  await tabs.getByRole('tab', { name: 'Scoring', exact: true }).click();
  await tabs.getByRole('tab', { name: 'Schedule Beta', exact: true }).click();
  await expect(content).not.toHaveClass(/gridshift-reveal/);
  await page.getByRole('button', { name: 'All Teams', exact: true }).click();
  await expect(content).toHaveClass(/gridshift-reveal/);
});

test('Fantasy retained Schedule restores its selected view across tab and sidebar navigation', async ({ page }) => {
  await page.goto('/fantasy/schedule');
  const content = page.locator('.gs-loadswap__content').filter({ visible: true });
  await expect(content).toBeVisible();
  await page.getByRole('button', { name: 'All Teams', exact: true }).click();
  await expect(page).toHaveURL(/mode=league/);
  const tabs = page.getByRole('tablist', { name: 'Fantasy views' });
  await tabs.getByRole('tab', { name: 'Rankings', exact: true }).click();
  await tabs.getByRole('tab', { name: 'Schedule Beta', exact: true }).click();
  await expect(page).toHaveURL(/mode=league/);
  await expect(content).not.toHaveClass(/gridshift-reveal/);
  await page.getByRole('button', { name: 'League', exact: true }).click();
  await page.getByRole('button', { name: 'Fantasy', exact: true }).click();
  await tabs.getByRole('tab', { name: 'Schedule Beta', exact: true }).click();
  await expect(page).toHaveURL(/mode=league/);
  await expect(page.getByRole('button', { name: 'All Teams', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('Fantasy retained tabs reset their DOM when switching leagues', async ({ page }) => {
  const fixtures = responsiveFixtureOverrides();
  await page.route('**/v1/league/league-half-ppr-preview/**', route => {
    const path = new URL(route.request().url()).pathname;
    const payload = path.endsWith('/users') ? fixtures.leagueUsers
      : path.endsWith('/rosters') ? fixtures.rosters
      : path.includes('/matchups/') ? matchupsForWeek(Number(path.split('/').at(-1)))
      : [];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });
  await page.goto('/fantasy/rankings');
  const content = page.locator('.gs-loadswap__content').filter({ visible: true });
  await expect(content).toBeVisible();
  await content.evaluate(node => { window.previousLeagueContent = node; });
  if (page.viewportSize().width < 1024) {
    await page.getByRole('button', { name: 'Open menu', exact: true }).click();
    await page.getByRole('button', { name: 'Switch League', exact: true }).click();
  } else {
    await page.getByRole('button', { name: 'Switch league', exact: true }).click();
  }
  const updateNotice = page.getByRole('button', { name: 'Dismiss update notice', exact: true });
  if (await updateNotice.isVisible()) await updateNotice.click();
  await page.getByRole('button', { name: 'View GridShift Half PPR Preview League', exact: true }).click();
  const tabs = page.getByRole('tablist', { name: 'Fantasy views' });
  await tabs.getByRole('tab', { name: 'Rankings', exact: true }).click();
  await expect(content).toBeVisible();
  expect(await content.evaluate(node => node !== window.previousLeagueContent)).toBe(true);
  await expect(content).toHaveClass(/gridshift-reveal/);
});

test('Fantasy final-score confirmation resumes after hiding a pending request', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-09-08T12:00:00.000Z') });
  const games = [['BUF', 'MIA'], ['KC', 'LAC'], ['DET', 'CHI'], ['DAL', 'CIN'], ['SF', 'BAL']].map(([away, home], index) => ({
    id: `retained-final-${index}`, date: '2026-09-07T10:00:00.000Z', week: { number: 1 },
    competitions: [{ status: { type: { completed: true } }, competitors: [
      { homeAway: 'away', team: { abbreviation: away, id: `${index * 2 + 1}` }, score: '24' },
      { homeAway: 'home', team: { abbreviation: home, id: `${index * 2 + 2}` }, score: '17' },
    ] }],
  }));
  await page.route('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard*', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ events: games }),
  }));
  let freshRequests = 0;
  let releaseConfirmation;
  const confirmationGate = new Promise(resolve => { releaseConfirmation = resolve; });
  await page.route(`https://api.sleeper.app/v1/league/${TEST_LEAGUE_ID}/matchups/1*`, async route => {
    const fresh = new URL(route.request().url()).searchParams.has('_gridshift');
    if (fresh) freshRequests += 1;
    if (fresh && freshRequests > 1) await confirmationGate;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(matchupsForWeek(1)) });
  });
  await page.goto('/fantasy/matchups?week=1&liveSandbox=off');
  try {
    await expect.poll(() => freshRequests).toBeGreaterThan(1);
    const tabs = page.getByRole('tablist', { name: 'Fantasy views' });
    await tabs.getByRole('tab', { name: 'Scoring', exact: true }).click();
    const beforeResume = freshRequests;
    await tabs.getByRole('tab', { name: 'Matchups', exact: true }).click();
    await expect.poll(() => freshRequests).toBeGreaterThan(beforeResume);
  } finally {
    releaseConfirmation();
  }
  await expect(page.locator('.companion-matchup-masthead')).toContainText('Final score locked', { timeout: 15000 });
});

test('Fantasy Injuries preserves optional details during return refresh and clears them on failure', async ({ page }) => {
  await installTradeFixtures(page, { players: {
    ...players,
    101: { ...players[101], injury_status: 'Out' },
    102: { ...players[102], team: 'BUF' },
  } });
  let requests = 0;
  let finishRefresh;
  let unavailable = false;
  let holdRefresh = false;
  const refreshGate = new Promise(resolve => { finishRefresh = resolve; });
  await page.route('**/api/fantasy/player-designations**', async route => {
    requests += 1;
    if (holdRefresh) await refreshGate;
    await route.fulfill({ status: unavailable ? 503 : 200, contentType: 'application/json', body: JSON.stringify(unavailable
      ? { ok: false, error: 'Unavailable' }
      : { ok: true, season: Number(TEST_SEASON), week: 7, data: [{
        season: Number(TEST_SEASON), week: 7,
        player: { id: 101, first_name: 'Pocket', last_name: 'Commander', position_abbreviation: 'QB' },
        team: { abbreviation: 'BUF' }, game_status: 'Out', injury: 'Knee',
        practice_reports: [{ date: '2026-10-09', status: 'Limited Participation' }],
      }] }) });
  });
  await page.goto('/fantasy/injuries');
  const optionalConcern = page.locator('.fantasy-injuries-practice-status');
  await expect(optionalConcern).toBeVisible();
  const initialRequests = requests;
  holdRefresh = true;
  const tabs = page.getByRole('tablist', { name: 'Fantasy views' });
  await tabs.getByRole('tab', { name: 'Scoring', exact: true }).click();
  await tabs.getByRole('tab', { name: 'Injuries Beta', exact: true }).click();
  try {
    await expect.poll(() => requests).toBeGreaterThan(initialRequests);
    await expect(optionalConcern).toBeVisible();
    await expect(page.locator('.gs-loadswap__content')).not.toHaveClass(/gridshift-reveal/);
    await expect(page.locator('.gs-loadswap__skeleton')).toHaveCount(0);
  } finally {
    finishRefresh();
  }
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled();
  unavailable = true;
  await tabs.getByRole('tab', { name: 'Scoring', exact: true }).click();
  await tabs.getByRole('tab', { name: 'Injuries Beta', exact: true }).click();
  await expect.poll(() => requests).toBeGreaterThan(initialRequests + 1);
  await expect(optionalConcern).toHaveCount(0);
  await expect(page.getByTestId('fantasy-injury-player-101')).toBeVisible();
});

test('Fantasy ADP Rankings keeps rows during a delayed return revalidation', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-08-23T12:00:00-05:00') });
  let requests = 0;
  let finishRefresh;
  const refreshGate = new Promise(resolve => { finishRefresh = resolve; });
  await page.route('**/api/fantasy/adp*', async route => {
    requests += 1;
    if (requests > 1) await refreshGate;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      ok: true, season: 2026, data: [{
        player: { first_name: 'Christopher', last_name: 'Pocket Commander-Supercalifragilistic', position_abbreviation: 'QB' },
        team: { abbreviation: 'BUF' }, position: 'QB', average_draft_position: 42.5,
      }],
    }) });
  });
  await page.goto('/fantasy/rankings');
  const content = page.locator('.gs-loadswap__content');
  await expect(page.getByText('Christopher Pocket Commander-Supercalifragilistic', { exact: true })).toBeVisible();
  const tabs = page.getByRole('tablist', { name: 'Fantasy views' });
  await tabs.getByRole('tab', { name: 'Scoring', exact: true }).click();
  await expect(content).toBeHidden();
  await tabs.getByRole('tab', { name: 'Rankings', exact: true }).click();
  try {
    await expect.poll(() => requests).toBe(2);
    await expect(page.getByText('Christopher Pocket Commander-Supercalifragilistic', { exact: true })).toBeVisible();
    await expect(content).not.toHaveClass(/gridshift-reveal/);
    await expect(page.locator('.gs-loadswap__skeleton')).toHaveCount(0);
  } finally {
    finishRefresh();
  }
  await expect(content).toBeVisible();
});

test('Fantasy Matchups cold load follows the live Sleeper leg instead of last_scored_leg', async ({ page }) => {
  const weekOneLeagueSnapshot = {
    ...league,
    settings: { ...league.settings, last_scored_leg: 1 },
  };
  const weekTwoState = {
    season: TEST_SEASON,
    season_type: 'regular',
    week: 2,
    leg: 2,
    display_week: 2,
    league_season: TEST_SEASON,
  };
  const matchupWeeksRequested = [];
  const nflStateRequests = [];

  await page.unroute('https://api.sleeper.app/v1/**');
  await installTradeFixtures(page, {
    league: weekOneLeagueSnapshot,
    leaguesBySeason: { ...leaguesBySeason, [TEST_SEASON]: [weekOneLeagueSnapshot] },
    nflState: weekTwoState,
  });
  await page.route('**/v1/state/nfl*', async (route) => {
    nflStateRequests.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(weekTwoState),
    });
  });
  page.on('request', (request) => {
    const match = new URL(request.url()).pathname.match(/\/matchups\/(\d+)$/);
    if (match) matchupWeeksRequested.push(Number(match[1]));
  });

  await page.goto('/fantasy/matchups');

  // React StrictMode double-runs the provider effect in development, so the
  // dev server may issue a duplicate state read; the week choice is what counts.
  await expect.poll(() => nflStateRequests.length).toBeGreaterThan(0);
  await expect.poll(() => matchupWeeksRequested).toContain(2);
  expect(matchupWeeksRequested).not.toContain(1);
  await expect(page.getByRole('button', { name: 'Choose matchup week. Week 2 selected.' })).toBeVisible();
});

test('preseason Fantasy Rankings keeps shared ADP rows and team logos visible', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeDate = Date;
    const fixedNow = new NativeDate('2026-08-23T12:00:00-05:00').getTime();
    class FixedDate extends NativeDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }

      static now() {
        return fixedNow;
      }
    }
    globalThis.Date = FixedDate;
  });
  await page.route('**/api/fantasy/adp*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        season: 2026,
        data: [{
          player: {
            first_name: 'Christopher',
            last_name: 'Pocket Commander-Supercalifragilistic',
            position_abbreviation: 'QB',
          },
          team: { abbreviation: 'BUF' },
          position: 'QB',
          average_draft_position: 42.5,
        }],
      }),
    });
  });
  await page.route('https://a.espncdn.com/i/teamlogos/nfl/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: globalThis.Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
    });
  });

  await page.goto('/fantasy/rankings');

  await expect(page.getByText('Christopher Pocket Commander-Supercalifragilistic', { exact: true })).toBeVisible();
  await expect(page.getByText('No matched ADP rankings are available.', { exact: true })).toHaveCount(0);

  const dismissTour = page.getByRole('button', { name: 'Dismiss' });
  if (await dismissTour.count()) await dismissTour.click();
  await page.getByRole('button', { name: /open rankings filters/i }).click();
  await page.getByRole('button', { name: /NFL Team All NFL Teams/ }).click();
  const teamMenu = page.getByRole('menu', { name: 'NFL team filter' });
  await expect(teamMenu.getByTestId('companion-menu-team-logo')).toHaveCount(1);
  await expect(teamMenu.getByTestId('companion-menu-team-logo')).toHaveAttribute('src', /teamlogos\/nfl\/500\/buf\.png$/);
});

test('Fantasy Rankings keeps filters and search behind the Filters chip', async ({ page }) => {
  await page.goto('/fantasy/rankings');

  const filterToggle = page.getByRole('button', { name: /rankings filters/i });
  await expect(filterToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByPlaceholder('Search players...')).toHaveCount(0);

  await filterToggle.click();
  await expect(filterToggle).toHaveAttribute('aria-expanded', 'true');
  const search = page.getByPlaceholder('Search players...');
  await expect(search).toBeVisible();
  await search.fill('Pocket');

  await filterToggle.click();
  await expect(search).toHaveCount(0);
  await filterToggle.click();
  await expect(page.getByPlaceholder('Search players...')).toHaveValue('Pocket');
});

test('legacy Fantasy Waivers opens projected Rankings filtered to available players', async ({ page }) => {
  const waiverPlayerId = '401';
  const responsiveFixtures = responsiveFixtureOverrides();
  const idpLeague = {
    ...responsiveFixtures.league,
    scoring_settings: {
      ...responsiveFixtures.league.scoring_settings,
      idp_tkl_solo: 2,
      idp_sack: 4,
    },
  };
  const idpFixtureState = {
    ...responsiveFixtures.persistedSleeperState,
    league: idpLeague,
    leagues: [idpLeague],
    leaguesBySeason: { ...responsiveFixtures.leaguesBySeason, [TEST_SEASON]: [idpLeague] },
  };
  const fixturePlayers = {
    ...responsiveFixtures.players,
    [waiverPlayerId]: {
      ...responsiveFixtures.players[101],
      player_id: waiverPlayerId,
      full_name: 'Pocket Free Agent',
      first_name: 'Pocket',
      last_name: 'Free Agent',
      position: 'DE',
      fantasy_positions: ['DE'],
    },
  };
  await page.unroute('https://api.sleeper.app/v1/**');
  await installTradeFixtures(page, {
    ...responsiveFixtures,
    league: idpLeague,
    leaguesBySeason: idpFixtureState.leaguesBySeason,
    persistedSleeperState: idpFixtureState,
    players: fixturePlayers,
  });
  await page.route(`https://api.sleeper.app/v1/stats/nfl/regular/${TEST_SEASON}/**`, async (route) => {
    const week = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    const stats = weeklyStatsForWeek(week);
    stats[waiverPlayerId] = { week, gp: 1, idp_tkl_solo: 5, idp_sack: 1 };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(stats),
    });
  });
  await page.goto('/fantasy/waivers?position=DL');
  await page.getByRole('button', { name: 'Dismiss' }).click({ timeout: 3000 }).catch(() => {});

  await expect(page).toHaveURL(/\/fantasy\/rankings\?pos=DL&sort=projected&unrostered=1$/);
  await expect(page.getByRole('tab', { name: 'Waivers' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Rankings' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(/Week \d+ projections · League scoring · Matchup context where available/)).toBeVisible();

  const freeAgentRow = page.locator('.companion-player-row').filter({ hasText: 'Pocket Free Agent' });
  await expect(freeAgentRow).toBeVisible();
  await expect(freeAgentRow.locator('.companion-player-row__metric-value').first()).not.toHaveText('—');
  await expect(freeAgentRow.locator('.companion-player-row__metric-value').last()).not.toHaveText('—');

  const filterToggle = page.getByRole('button', { name: /rankings filters/i });
  await expect(filterToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByPlaceholder('Search players...')).toBeHidden();

  await filterToggle.click();
  await expect(filterToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Showing unrostered players only. Show all players' })).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    await expect(page.getByRole('group', { name: 'Rankings sort options' }).getByRole('button', { name: 'Projected', exact: true }))
      .toHaveAttribute('aria-pressed', 'true');
  } else {
    await expect(page.getByRole('button', { name: 'Sort rankings by Projected Points' })).toBeVisible();
  }

  const search = page.getByPlaceholder('Search players...');
  await search.fill('Pocket');
  await filterToggle.click();
  await expect(filterToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(search).toBeHidden();

  await filterToggle.click();
  await expect(search).toHaveValue('Pocket');
});

test('Fantasy player rows keep their hover glow when the accent rail is hidden', async ({ page }) => {
  await page.goto('/fantasy/rankings');

  const row = page.locator('.companion-player-row.is-interactive').first();
  await expect(row).toBeVisible();
  const dismissTour = page.getByRole('button', { name: 'Dismiss' });
  if (await dismissTour.count()) await dismissTour.click();
  await expect.poll(() => row.evaluate((element) => getComputedStyle(element).borderLeftWidth)).toBe('0px');

  await row.hover({ position: { x: 12, y: 12 } });
  await expect.poll(() => row.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe('none');
});

test('Trade values an IDP player from a short current-season sample', async ({ page }) => {
  const idpPlayerId = 'idp-401';
  const priorSeason = String(Number(TEST_SEASON) - 1);
  const preseasonLeague = {
    ...league,
    settings: { ...league.settings, last_scored_leg: 0 },
    scoring_settings: { ...league.scoring_settings, idp_tkl: 1.5, idp_sack: 4 },
    roster_positions: [...league.roster_positions, 'LB'],
  };
  const preseasonPlayers = {
    ...players,
    [idpPlayerId]: {
      ...players[101],
      player_id: idpPlayerId,
      full_name: 'Production Linebacker',
      first_name: 'Production',
      last_name: 'Linebacker',
      position: 'LB',
      fantasy_positions: ['LB'],
      mflid: '9401',
      espn_id: '9401',
    },
  };
  const preseasonRosters = rosters.map((roster) => roster.roster_id === 1
    ? { ...roster, players: [...roster.players, idpPlayerId] }
    : roster);
  const preseasonLeaguesBySeason = { ...leaguesBySeason, [TEST_SEASON]: [preseasonLeague] };
  const preseasonState = {
    ...persistedSleeperState(),
    leagues: [preseasonLeague],
    league: preseasonLeague,
    rosters: preseasonRosters,
    leaguesBySeason: preseasonLeaguesBySeason,
    scoringSettings: { ...persistedSleeperState().scoringSettings, ...preseasonLeague.scoring_settings },
  };

  await page.unroute('https://api.sleeper.app/v1/**');
  await installTradeFixtures(page, {
    league: preseasonLeague,
    leaguesBySeason: preseasonLeaguesBySeason,
    players: preseasonPlayers,
    rosters: preseasonRosters,
    persistedSleeperState: preseasonState,
  });
  await page.route(`https://api.sleeper.app/v1/stats/nfl/regular/${TEST_SEASON}/**`, async (route) => {
    const week = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(week === 1 ? { [idpPlayerId]: { gp: 1, idp_tkl: 8, idp_sack: 0 } } : {}),
    });
  });
  await page.route(`https://api.sleeper.app/v1/stats/nfl/regular/${priorSeason}/**`, async (route) => {
    const week = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      // Three qualifying weekly rows aggregate to the MIN_GAMES threshold,
      // while the current season above remains intentionally one game short.
      body: JSON.stringify(week <= 3 ? { [idpPlayerId]: { gp: 1, idp_tkl: 8, idp_sack: 0 } } : {}),
    });
  });

  await page.goto('/trade/agent');

  const idpShelfCard = page.getByTestId(`trade-shelf-yours-player-${idpPlayerId}`).filter({ visible: true });
  await expect(idpShelfCard).toBeVisible();
  await expect(idpShelfCard).toContainText('Production Linebacker');
  // A one-game IDP sample still earns a bounded 0–100 value, never the old raw scale or "—".
  const value = Number(await idpShelfCard.evaluate((row) => [...row.querySelectorAll('span')]
    .find((span) => /^\d+$/.test(span.textContent?.trim() ?? '') && getComputedStyle(span).fontVariantNumeric.includes('tabular'))
    ?.textContent?.trim()));
  expect(value).toBeGreaterThan(0);
  expect(value).toBeLessThanOrEqual(100);
});

test('Trade remains available but shows a current-season hint for previous linked league seasons', async ({ page }) => {
  const priorSeason = String(Number(TEST_SEASON) - 1);
  const priorLeague = {
    ...league,
    season: priorSeason,
    previous_league_id: null,
  };
  const currentLeague = {
    ...league,
    league_id: 'league-current-2026',
    previous_league_id: TEST_LEAGUE_ID,
  };
  const linkedLeaguesBySeason = {
    [priorSeason]: [priorLeague],
    [TEST_SEASON]: [currentLeague],
  };
  const priorSeasonState = {
    ...persistedSleeperState(),
    league: priorLeague,
    leagues: [priorLeague],
    season: priorSeason,
    availableSeasons: [TEST_SEASON, priorSeason],
    leaguesBySeason: linkedLeaguesBySeason,
  };

  await page.unroute('https://api.sleeper.app/v1/**');
  await installTradeFixtures(page, {
    league: priorLeague,
    leaguesBySeason: linkedLeaguesBySeason,
    persistedSleeperState: priorSeasonState,
  });

  await page.goto('/trade/agent');

  await expect(page).toHaveURL(/\/trade\/agent$/);
  await expect(page.getByText("Trade is only available for the current 2026 league season. You're viewing 2025.", { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Switch to 2026', exact: true })).toBeVisible();
  const tradeTab = page.getByRole('button', { name: 'Trade', exact: true }).filter({ visible: true });
  await expect(tradeTab).toBeEnabled();
});

test('Trade selected asset cards keep metadata readable', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/trade/agent?player=103&side=give&other=201');

  const playerRows = page.locator('[data-testid^="trade-side-asset-player-"]:visible');
  await expect(playerRows).toHaveCount(2);
  await expect(playerRows.first()).toBeVisible();

  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1440, height: 600 },
    { width: 2560, height: 1440 },
  ]) {
    await page.setViewportSize(viewport);
    const geometry = await playerRows.evaluateAll((rows) => rows.map((row) => {
      const rowRect = row.getBoundingClientRect();
      const meta = row.querySelector('.trade-selection-row__meta');
      const metaRect = meta?.getBoundingClientRect();
      const items = [...(meta?.querySelectorAll('.trade-selection-row__meta-item') ?? [])];
      return {
        rowWidth: row.clientWidth,
        rowScrollWidth: row.scrollWidth,
        metaVisible: Boolean(metaRect && metaRect.width > 0 && metaRect.height > 0),
        metaBottomWithinRow: metaRect ? metaRect.bottom <= rowRect.bottom + 1 : true,
        metaLineHeight: meta ? Number.parseFloat(getComputedStyle(meta).lineHeight) : 0,
        metaHeight: metaRect?.height ?? 0,
        items: items.map((item) => {
          const style = getComputedStyle(item);
          return {
            text: item.textContent?.trim(),
            textOverflow: style.textOverflow,
            scrollWidth: item.scrollWidth,
            clientWidth: item.clientWidth,
          };
        }),
      };
    }));

    expect(geometry.length, `${viewport.width}×${viewport.height}`).toBe(2);
    for (const row of geometry) {
      expect(row.rowScrollWidth, `${viewport.width}×${viewport.height} row overflow`).toBeLessThanOrEqual(row.rowWidth + 1);
      if (!row.metaVisible) continue;
      expect(row.metaBottomWithinRow, `${viewport.width}×${viewport.height} metadata is clipped vertically`).toBe(true);
      expect(row.metaHeight, `${viewport.width}×${viewport.height} metadata wraps to a third line`).toBeLessThanOrEqual((row.metaLineHeight * 2) + 3);
      for (const item of row.items) {
        expect(item.textOverflow, `${viewport.width}×${viewport.height}: ${item.text}`).not.toBe('ellipsis');
        expect(item.scrollWidth, `${viewport.width}×${viewport.height}: ${item.text}`).toBeLessThanOrEqual(item.clientWidth + 1);
      }
    }
  }
});

test('Trade Agent draft survives navigating to full player stats and returning', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/trade/agent?player=103&side=give&other=201');

  const selectedPlayers = page.locator('[data-testid^="trade-side-asset-player-"]:visible');
  await expect(selectedPlayers).toHaveCount(2);

  await page.goto('/statistics/player/1003/flex-receiver');
  await expect(page).toHaveURL(/\/statistics\/player\/1003\/flex-receiver/);

  await page.getByRole('button', { name: 'Trade', exact: true }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/trade\/agent$/);
  await expect(page.getByTestId('trade-side-asset-player-103').first()).toBeVisible();
  await expect(page.getByTestId('trade-side-asset-player-201').first()).toBeVisible();
});

test('Trade shelf keeps add actions and pick values visible', async ({ page }) => {
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/trade/agent');

    const picksFilter = page.getByTestId('trade-shelf-filter-picks').filter({ visible: true });
    await expect(picksFilter).toBeVisible();
    await picksFilter.click();

    const pickRows = page.locator('[data-testid^="trade-shelf-yours-pick-"]:visible');
    await expect(pickRows.first()).toBeVisible();
    await expect(pickRows.first().getByText('ADD', { exact: true })).toBeVisible();

    const pickRowState = await pickRows.first().evaluate((row) => {
      const value = [...row.querySelectorAll('span')]
        .find((span) => /\d/.test(span.textContent ?? '') && getComputedStyle(span).fontVariantNumeric.includes('tabular'));
      return {
        text: row.textContent ?? '',
        valueText: value?.textContent?.trim() ?? '',
      };
    });
    expect(pickRowState.valueText, `${viewport.width}×${viewport.height}`).toMatch(/\d/);
    expect(pickRowState.text, `${viewport.width}×${viewport.height}`).toContain('ADD');
  }
});

for (const viewport of MOBILE_VIEWPORTS) {
  test(`Companion views adapt without priority text clipping at ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });

    for (const route of RESPONSIVE_ROUTES) {
      await page.goto(route);
      await page.locator('#root').waitFor({ state: 'visible' });
      await page.waitForLoadState('networkidle').catch(() => {});
      await expectNoDocumentOverflow(page, route);
      await expectCompanionIdentityFits(page, route);
      if (route === '/fantasy/matchups') {
        await expectNoContentAreaHorizontalOverflow(page, route);
        await expectNoMatchupRowCrowding(page, route);
      }
    }
  });
}

test('Fantasy horizontal affordances appear when rails overflow', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/fantasy/rosters');

  await expect(page.locator('.season-subnav [data-scroll-cue="right"]').first()).toBeVisible();
  await expectRightCueCoversScrollableEdge(page, '.season-subnav .season-tabs', '.season-subnav [data-scroll-cue="right"]');

  await page.goto('/fantasy/rosters');
  await expect(page.locator('[data-scroll-cue="right"]').first()).toBeVisible();

  await page.goto('/fantasy/rosters?sub=picks');
  await expect(page.locator('[data-scroll-cue="right"]').first()).toBeVisible();
});

test('Fantasy Rosters settles on a team opened from outside the roster view', async ({ page }) => {
  await page.goto('/fantasy/rosters');
  await expect(page).toHaveURL(/\/fantasy\/rosters/);
  await expect(page.locator('.companion-player-row').first()).toBeVisible();

  // Same path as the Statistics player "Roster" chip: the route changes to
  // another team while Rosters is already mounted on my own team.
  const otherRosterId = String(rosters.find((roster) => roster.roster_id !== 1)?.roster_id);
  await page.evaluate((rosterId) => {
    window.history.pushState(null, '', `/fantasy/rosters?team=${rosterId}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, otherRosterId);

  const seen = new Set();
  for (let sample = 0; sample < 20; sample += 1) {
    seen.add(new URL(page.url()).searchParams.get('team'));
    await page.waitForTimeout(50);
  }
  expect([...seen]).toEqual([otherRosterId]);
});

test('Fantasy Rosters labels submitted Sleeper keepers', async ({ page }) => {
  await page.goto('/fantasy/rosters?team=1');

  const firstKeeper = page.getByRole('button', { name: 'Open Christopher Pocket Commander-Supercalifragilistic' });
  const secondKeeper = page.getByRole('button', { name: 'Open Amon-Ra Saint Brown Extended Test' });
  const nonKeeper = page.getByRole('button', { name: 'Open Jonathan Volume Runner The Third' });

  await expect(firstKeeper.getByText('Keeper', { exact: true })).toBeVisible();
  await expect(secondKeeper.getByText('Keeper', { exact: true })).toBeVisible();
  await expect(nonKeeper.getByText('Keeper', { exact: true })).toHaveCount(0);

  for (const keeperRow of [firstKeeper, secondKeeper]) {
    const keeperLabel = keeperRow.locator('.companion-player-row__meta-item', { hasText: /^Keeper$/ });
    await expect(keeperLabel).toBeVisible();
    await expect(keeperRow.locator('.companion-player-row__identity-accessory')).toHaveCount(0);
    await expect(keeperLabel).toHaveCSS('font-family', /Barlow Condensed/);

    const geometry = await keeperLabel.evaluate((label) => {
      const meta = label.closest('.companion-player-row__meta');
      const labelRect = label.getBoundingClientRect();
      const metaRect = meta?.getBoundingClientRect();
      return metaRect ? {
        labelHeight: labelRect.height,
        metaHeight: metaRect.height,
      } : null;
    });
    expect(geometry).not.toBeNull();
    expect(geometry.labelHeight).toBeLessThanOrEqual(geometry.metaHeight + 1);
  }
});

test('Fantasy Rosters staggers position headings and player rows individually', async ({ page }) => {
  await page.goto('/fantasy/rosters?team=1');

  const reveal = page.locator('.gs-loadswap__content');
  await expect(reveal).toBeVisible();
  const items = reveal.locator(':scope > *');
  await expect(items).toHaveCount(10);
  await expect(items.nth(0)).toContainText('QB');
  await expect(items.nth(1).locator('.companion-roster-player-row')).toHaveCount(1);

  const delays = await items.evaluateAll((elements) => (
    elements.slice(0, 4).map((element) => getComputedStyle(element).animationDelay)
  ));
  expect(delays).toEqual(['0s', '0.02s', '0.04s', '0.06s']);
});

test('Fantasy Rosters shows seasonal positional rank beside season points', async ({ page }) => {
  await page.goto('/fantasy/rosters?team=1');

  const row = page.getByRole('button', { name: 'Open Christopher Pocket Commander-Supercalifragilistic' });
  const metrics = row.locator('.companion-player-row__metric');
  const rankMetric = metrics.nth(0);
  const seasonMetric = metrics.nth(1);

  await expect(rankMetric.locator('.companion-player-row__metric-value')).toHaveText(/^QB\d+$/);
  await expect(rankMetric).toHaveAttribute('title', /QB\d+ seasonal fantasy rank/);
  await expect(seasonMetric.locator('.companion-player-row__metric-value')).toHaveText(/^\d+\.\d$/);
  await expect(seasonMetric.locator('.companion-player-row__metric-label')).toHaveText(/^\d+\.\d PPG$/);
  await expect(row.locator('.companion-player-row__meta')).not.toContainText(/QB\d+/);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const narrowMetrics = row.locator('.companion-player-row__metric');
  await expect(narrowMetrics.nth(0).locator('.companion-player-row__metric-value')).toHaveText(/^QB\d+$/);
  await expect(narrowMetrics.nth(1).locator('.companion-player-row__metric-value')).toHaveText(/^\d+\.\d$/);
  await expect(narrowMetrics.nth(1).locator('.companion-player-row__metric-label')).toHaveText(/^\d+\.\d PPG$/);
});

test('Fantasy Rosters desktop keeps identity and metadata readable with aligned team logos', async ({ page }) => {
  await page.goto('/fantasy/rosters?team=1');

  const rows = page.locator('.companion-roster-player-row');
  await expect(rows.first()).toBeVisible();

  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1440, height: 600 },
    { width: 2560, height: 1440 },
  ]) {
    await page.setViewportSize(viewport);
    for (const displaySize of ['compact', 'comfortable', 'large']) {
      await page.evaluate((size) => {
        localStorage.setItem('gridshift-display-size', size);
      }, displaySize);
      await page.reload();
      await expect(rows.first()).toBeVisible();

      const geometry = await rows.evaluateAll((elements) => elements.map((row) => {
        const label = row.querySelector('.companion-player-row__identity-label');
        const logoSlot = row.querySelector('.companion-player-row__columns > .companion-player-row__column');
        if (!label || !logoSlot) return null;

        const labelStyle = getComputedStyle(label);
        const labelRect = label.getBoundingClientRect();
        const logoRect = logoSlot.getBoundingClientRect();
        const meta = row.querySelector('.companion-player-row__meta');
        return {
          name: label.textContent?.trim(),
          whiteSpace: labelStyle.whiteSpace,
          labelHeight: labelRect.height,
          lineHeight: Number.parseFloat(labelStyle.lineHeight),
          labelClientWidth: label.clientWidth,
          labelScrollWidth: label.scrollWidth,
          metadata: meta?.textContent?.trim(),
          metaClientWidth: meta?.clientWidth ?? 0,
          metaScrollWidth: meta?.scrollWidth ?? 0,
          logoLeft: logoRect.left,
        };
      }).filter(Boolean));

      expect(geometry.length, `${viewport.width}×${viewport.height} ${displaySize}`).toBeGreaterThan(0);
      for (const item of geometry) {
        expect(item.whiteSpace, `${viewport.width}×${viewport.height} ${displaySize}: ${item.name}`).toBe('nowrap');
        expect(item.labelHeight, item.name).toBeLessThanOrEqual(item.lineHeight + 1);
        expect(item.labelScrollWidth, item.name).toBeLessThanOrEqual(item.labelClientWidth + 1);
        expect(item.metaScrollWidth, `${viewport.width}×${viewport.height} ${displaySize}: ${item.metadata}`).toBeLessThanOrEqual(item.metaClientWidth + 1);
      }

      const logoLefts = geometry.map((item) => item.logoLeft);
      expect(Math.max(...logoLefts) - Math.min(...logoLefts)).toBeLessThanOrEqual(1);
    }
  }
});

test('Fantasy desktop overflow arrows and tab keyboard navigation are interactive', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'Desktop pointer controls are intentionally hidden for coarse-pointer contexts.');
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/fantasy/rosters');

  const rail = page.locator('.season-subnav .season-tabs');
  const rightCue = page.getByRole('button', { name: 'Scroll Fantasy views right' });
  await expect(rightCue).toBeVisible();
  const before = await rail.evaluate((element) => element.scrollLeft);
  await rightCue.click();
  await expect.poll(() => rail.evaluate((element) => element.scrollLeft)).toBeGreaterThan(before);

  const after = await rail.evaluate((element) => element.scrollLeft);
  const leftCue = page.getByRole('button', { name: 'Scroll Fantasy views left' });
  await leftCue.press('Enter');
  await expect.poll(() => rail.evaluate((element) => element.scrollLeft)).toBeLessThan(after);

  const rostersTab = page.getByRole('tab', { name: 'Rosters' });
  await rostersTab.focus();
  await rostersTab.press('ArrowRight');
  await expect(page).toHaveURL(/\/fantasy\/rankings/);
});

test('Statistics schedule week rail keeps mobile overflow contained', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/statistics/schedule?mode=week&week=1');

  await expect.poll(async () => page.locator('.statistics-schedule-week-chip').count()).toBeGreaterThan(8);
  await expectNoDocumentOverflow(page, '/statistics/schedule');
  await expectNoContentAreaHorizontalOverflow(page, '/statistics/schedule');
  await expect(page.locator('.statistics-schedule-week-shell [data-scroll-cue="right"]')).toBeVisible();
  await expectRightCueCoversScrollableEdge(
    page,
    '.statistics-schedule-week-shell .statistics-schedule-week-scrubber',
    '.statistics-schedule-week-shell [data-scroll-cue="right"]',
  );
});

test('mobile Companion controls enforce prerequisites and keep compact interactions reachable', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-mobile', 'Phone interaction coverage runs in the touch-enabled project.');
  await page.addInitScript(() => {
    const NativeDate = Date;
    const fixedNow = new NativeDate('2026-10-04T12:00:00-05:00').getTime();
    class FixedDate extends NativeDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }

      static now() {
        return fixedNow;
      }
    }
    globalThis.Date = FixedDate;
  });
  await page.route('https://api.sleeper.app/v1/stats/nfl/regular/2026/*', async (route) => {
    const week = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    const stats = Object.fromEntries(Object.entries(weeklyStatsForWeek(week)).map(([playerId, values]) => (
      [playerId, { ...values, opp: 'DAL' }]
    )));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(stats),
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('/trade/agent');
  await expect(page.getByTestId('trade-shelf-tab-theirs').filter({ visible: true })).toBeDisabled();
  await expect(page.getByTestId('trade-plate-theirs-add-player').filter({ visible: true })).toBeDisabled();

  await page.goto('/fantasy/defenses');
  const defenseFilters = page.getByRole('button', { name: 'Filters' });
  await expect(defenseFilters).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#companion-defense-filter-stack')).toBeHidden();
  await expect(page.getByPlaceholder('Search team')).toBeHidden();
  await defenseFilters.click();
  await expect(defenseFilters).toHaveAttribute('aria-expanded', 'true');
  const defenseFilterStack = page.locator('#companion-defense-filter-stack');
  await expect(defenseFilterStack).toBeVisible();
  await expect(defenseFilterStack.getByRole('button', { name: 'Game Stats', exact: true })).toHaveClass(/is-active/);
  await expect(defenseFilterStack.getByRole('button', { name: 'All', exact: true })).toHaveClass(/is-active/);
  await expect(defenseFilterStack.getByRole('button', { name: 'Total Yds', exact: true })).toHaveClass(/is-active/);

  await page.goto('/fantasy/heatmap');
  const firstHeatmapValue = page.locator('td[data-heatmap-week]').first();
  await expect(firstHeatmapValue).toBeVisible();
  await firstHeatmapValue.click();
  const closeHeatmap = page.getByRole('button', { name: 'Close heatmap drilldown' });
  await expect(closeHeatmap).toBeVisible();
  const closeSize = await closeHeatmap.evaluate((button) => button.getBoundingClientRect().width);
  expect(closeSize).toBeGreaterThanOrEqual(44);
  await closeHeatmap.click();
  await expect(closeHeatmap).toHaveCount(0);
});

test('Fantasy Defenses keeps filters and search behind the Filters chip at desktop widths', async ({ page }) => {
  await page.route('https://site.api.espn.com/**/scoreboard*', (route) => route.abort());
  await page.route('**/api/statistics/scores/espn-week?**', async (route) => {
    const phase = new URL(route.request().url()).searchParams.get('phase');
    await route.fulfill({ json: { ok: true, phase, scoreboard: { events: [] } } });
  });
  // Defense rankings attribute each stat line to the opponent. Sleeper rows
  // carry team and opponent; the base fixture omits them and stubs the ESPN
  // schedule, so supply them here.
  const fixturePlayers = responsiveFixtureOverrides().players;
  await page.route(`https://api.sleeper.com/stats/nfl/${TEST_SEASON}/*?season_type=regular`, async (route) => {
    const week = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    const stats = week >= 1 && week <= 6 ? weeklyStatsForWeek(week) : {};
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(Object.entries(stats).map(([id, values]) => {
        const player = fixturePlayers[id];
        return {
          player_id: id,
          stats: values,
          team: player?.team,
          opponent: player?.team === 'NYJ' ? 'NE' : 'NYJ',
          player: { position: player?.position },
        };
      })),
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/fantasy/defenses');

  const filterToggle = page.getByRole('button', { name: 'Filters' });
  const filterStack = page.locator('#companion-defense-filter-stack');
  await expect(filterToggle).toBeVisible();
  await expect(filterStack).toBeHidden();
  await expect(page.getByPlaceholder('Search team')).toBeHidden();

  await filterToggle.click();
  await expect(filterStack).toBeVisible();
  const search = page.getByPlaceholder('Search team');
  await expect(search).toBeVisible();
  const jets = page.getByRole('button', { name: 'Open New York Jets defense details' });
  await search.fill('y');
  await expect(jets).toBeVisible();
  await search.fill('NY D/ST');
  await expect(jets).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open New England Patriots defense details' })).toHaveCount(0);

  await filterToggle.click();
  await expect(filterStack).toBeHidden();
  await expect(page.getByPlaceholder('Search team')).toBeHidden();
});

test('roster draft-pick rows follow the league draft slots from top to bottom', async ({ page }) => {
  await page.goto('/fantasy/rosters?sub=picks');
  await expect.poll(async () => page.locator('.companion-league-picks-row').count()).toBeGreaterThanOrEqual(3);
  const firstRosterIds = await page.locator('.companion-league-picks-row').evaluateAll((rows) => (
    rows.slice(0, 3).map((row) => row.dataset.rosterId)
  ));
  expect(firstRosterIds).toEqual(['3', '1', '2']);
});

test('player preview keeps one maximum-height body while switching statistic modes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/fantasy/rosters?team=1');
  await page.getByRole('button', { name: 'Open Christopher Pocket Commander-Supercalifragilistic' }).click();

  const body = page.locator('.companion-player-preview-body');
  await expect(body).toBeVisible();
  const gameHeight = await body.evaluate((element) => element.getBoundingClientRect().height);
  await page.getByRole('button', { name: 'Fantasy Values', exact: true }).click();
  const fantasyHeight = await body.evaluate((element) => element.getBoundingClientRect().height);
  expect(Math.abs(gameHeight - fantasyHeight)).toBeLessThanOrEqual(1);
});

test('Heatmap mobile keeps filters collapsed above the grid', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/fantasy/heatmap');
  await dismissWhatsNew(page);

  await expect(page.getByRole('button', { name: 'Show Filters' })).toBeVisible();
  await expect(page.locator('#companion-heatmap-filter-panel')).toHaveCount(0);
  await expect(page.locator('.companion-heatmap-scroll-frame [data-scroll-cue]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Show Filters' }).click();
  await expect(page.locator('#companion-heatmap-filter-panel')).toBeVisible();
  await page.getByRole('button', { name: 'Hide Filters' }).click();
  await expect(page.locator('#companion-heatmap-filter-panel')).toHaveCount(0);
});

test('Heatmap week sort keeps the grid scrolled to the selected week', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/fantasy/heatmap');
  await dismissWhatsNew(page);

  const scroller = page.locator('.companion-heatmap-table-scroller');
  const lastWeekHeader = page.locator('th[data-heatmap-header-week]').last();
  await expect(lastWeekHeader).toBeVisible();
  const canScroll = await scroller.evaluate((node) => node.scrollWidth > node.clientWidth + 40);
  test.skip(!canScroll, 'Grid fits the viewport, so there is no sideways scroll to keep.');

  await scroller.evaluate((node) => { node.scrollLeft = node.scrollWidth; });
  const before = await scroller.evaluate((node) => node.scrollLeft);
  expect(before).toBeGreaterThan(0);

  await lastWeekHeader.click();
  await expect.poll(() => scroller.evaluate((node) => node.scrollLeft)).toBeGreaterThan(before - 24);
  await lastWeekHeader.click();
  await expect.poll(() => scroller.evaluate((node) => node.scrollLeft)).toBeGreaterThan(before - 24);
});

test('Trade Add Player rows on phones keep names and metadata whole', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/trade/agent');
  await dismissWhatsNew(page);

  await page.getByTestId('trade-plate-yours-add-player').filter({ visible: true }).first().click();
  const rows = page.locator('[data-testid^="trade-roster-picker-row-"]:visible');
  await expect(rows.first()).toBeVisible();

  const geometry = await rows.evaluateAll((nodes) => nodes.map((row) => {
    const rowRect = row.getBoundingClientRect();
    const meta = row.querySelector('.companion-player-row__meta');
    const metaRect = meta?.getBoundingClientRect();
    return {
      hasAvatar: Boolean(row.querySelector('.companion-player-row__avatar')),
      inlinePosition: Boolean(row.querySelector('.companion-player-row__identity .companion-player-row__position--inline')),
      rowWidth: row.clientWidth,
      rowScrollWidth: row.scrollWidth,
      metaBottomWithinRow: metaRect ? metaRect.bottom <= rowRect.bottom + 1 : true,
      items: [...(meta?.querySelectorAll('.companion-player-row__meta-item') ?? [])].map((item) => ({
        text: item.textContent?.trim(),
        textOverflow: getComputedStyle(item).textOverflow,
        scrollWidth: item.scrollWidth,
        clientWidth: item.clientWidth,
      })),
    };
  }));

  expect(geometry.length).toBeGreaterThan(0);
  for (const row of geometry) {
    expect(row.hasAvatar).toBe(false);
    expect(row.inlinePosition).toBe(true);
    expect(row.rowScrollWidth).toBeLessThanOrEqual(row.rowWidth + 1);
    expect(row.metaBottomWithinRow).toBe(true);
    for (const item of row.items) {
      expect(item.textOverflow, item.text).not.toBe('ellipsis');
      expect(item.scrollWidth, item.text).toBeLessThanOrEqual(item.clientWidth + 1);
    }
  }
});

test('Heatmap filter summary keeps one chip per filter after changes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/fantasy/heatmap');
  await dismissWhatsNew(page);

  // Phase, position, stat, location and color, plus Future Opponents, which
  // is on by default.
  const summaryChips = page.locator('.companion-heatmap-filter-summary__chip');
  const expectOneChipPerFilter = () => expect(summaryChips).toHaveCount(6);
  await expectOneChipPerFilter();

  await page.getByRole('button', { name: 'Show Filters' }).click();
  await page.getByRole('button', { name: 'By Week', exact: true }).click();
  await page.getByRole('button', { name: 'Hide Filters' }).click();
  await expectOneChipPerFilter();

  await page.getByRole('button', { name: 'Show Filters' }).click();
  await page.getByRole('button', { name: 'Overall', exact: true }).click();
  await page.getByRole('button', { name: 'Hide Filters' }).click();
  await expectOneChipPerFilter();
});

test('Heatmap mobile shows future weeks by default and averages finalized games only', async ({ page }) => {
  const base = responsiveFixtureOverrides();
  const heatmapLeague = {
    ...base.league,
    settings: { ...base.league.settings, last_scored_leg: 2 },
  };
  const heatmapLeaguesBySeason = {
    ...base.leaguesBySeason,
    [TEST_SEASON]: base.leaguesBySeason[TEST_SEASON].map((item) => (
      item.league_id === heatmapLeague.league_id ? heatmapLeague : item
    )),
  };
  const heatmapState = {
    ...base.persistedSleeperState,
    league: heatmapLeague,
    leagues: base.persistedSleeperState.leagues.map((item) => (
      item.league_id === heatmapLeague.league_id ? heatmapLeague : item
    )),
    leaguesBySeason: heatmapLeaguesBySeason,
  };

  await page.unroute('https://api.sleeper.app/v1/**');
  await installTradeFixtures(page, {
    ...base,
    league: heatmapLeague,
    leaguesBySeason: heatmapLeaguesBySeason,
    persistedSleeperState: heatmapState,
  });
  await page.route(`https://api.sleeper.app/v1/stats/nfl/regular/${TEST_SEASON}/*`, async (route) => {
    const week = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(week <= 4 ? weeklyStatsForWeek(week) : {}),
    });
  });
  await page.route('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard*', async (route) => {
    const week = Number(new URL(route.request().url()).searchParams.get('week'));
    const completed = week <= 3;
    const events = week <= 4 ? [{
      id: `heatmap-week-${week}`,
      date: `2026-09-${13 + (week - 1) * 7}T18:00:00.000Z`,
      week: { number: week },
      competitions: [{
        status: { type: { completed } },
        competitors: [
          { homeAway: 'away', team: { abbreviation: 'SF', id: '25' }, score: completed ? '20' : '' },
          { homeAway: 'home', team: { abbreviation: 'LAR', id: '14' }, score: completed ? '17' : '' },
        ],
      }],
    }] : [];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ events }),
    });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/fantasy/heatmap');
  await dismissWhatsNew(page);

  const weekHeaders = page.locator('th[data-heatmap-header-week]');
  const expectedWeekCount = Number(heatmapLeague.settings.playoff_week_start);
  await expect(weekHeaders).toHaveCount(expectedWeekCount);
  await expect(weekHeaders.last()).toContainText(`Wk ${expectedWeekCount}`);

  const sanFranciscoRow = page.locator('tbody tr').filter({ hasText: /^SF/ });
  await expect(sanFranciscoRow).toHaveCount(1);
  await expect(sanFranciscoRow.locator('td[data-heatmap-week="3"] div').first()).toHaveText('9.4');
  await expect(sanFranciscoRow.locator('td').last()).toHaveText('9.40');

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(weekHeaders).toHaveCount(Number(heatmapLeague.settings.playoff_week_start));
  await expect(sanFranciscoRow.locator('td[data-heatmap-week="4"] div').first()).toHaveText('9.4');
  await expect(sanFranciscoRow.locator('td').last()).toHaveText('9.40');
});

test('Heatmap blocking stats show season rates, the game numbers, and starters who are out', async ({ page }) => {
  const game = (hits, dropbacks) => ({ dropbacks, sacked: 2, hits, rushAtt: 20, stuffed: 3, before: 30 });
  let available = true;
  await page.route('**/api/statistics/teams/offensive-line**', async (route) => {
    if (!available) return route.fulfill({ status: 500, json: { ok: false, error: 'Blocking stats are unavailable right now.' } });
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/weeks')) {
      return route.fulfill({ json: { ok: true, season: 2026, complete: true, teams: { SF: { 1: game(2, 10), 2: game(4, 40) }, LAR: { 1: game(5, 25), 2: game(6, 30) } } } });
    }
    const team = url.searchParams.get('team');
    return route.fulfill({ json: {
      ok: true, season: 2026, team, complete: true, games: 2, metrics: [],
      starters: [{ id: '1', name: 'Left Tackle', starts: 2, through: 2 }, { id: '2', name: 'Right Guard', starts: 2, through: 2 }],
      grades: { pass: [{ id: team, r: 1, letter: 'A' }], run: [{ id: team, r: 1, letter: 'B' }] },
    } });
  });
  await page.route('https://site.api.espn.com/**/teams/*/roster*', (route) => route.fulfill({ json: { athletes: [
    { position: 'offense', items: [{ id: '1', displayName: 'Left Tackle', position: { abbreviation: 'OT' } }] },
    { position: 'injuredReserveOrOut', items: [{ id: '2', displayName: 'Right Guard', position: { abbreviation: 'G' } }] },
  ] } }));
  await page.route('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard*', (route) => {
    const week = Number(new URL(route.request().url()).searchParams.get('week'));
    return route.fulfill({ json: { events: week <= 3 ? [{
      id: `blocking-week-${week}`,
      date: `2026-09-${13 + (week - 1) * 7}T18:00:00.000Z`,
      week: { number: week },
      competitions: [{
        status: { type: { completed: week <= 2 } },
        competitors: [
          { homeAway: 'away', team: { abbreviation: 'SF', id: '25' }, score: week <= 2 ? '20' : '' },
          { homeAway: 'home', team: { abbreviation: 'LAR', id: '14' }, score: week <= 2 ? '17' : '' },
        ],
      }],
    }] : [] } });
  });

  await page.goto('/fantasy/heatmap?stat=ol_qb_hit');
  await dismissWhatsNew(page);
  const row = page.locator('tbody tr').filter({ hasText: /^SF/ });
  await expect(row.locator('td[data-heatmap-week="1"] div').first()).toHaveText('20.0');
  await expect(row.locator('td').last()).toHaveText('12.0');

  const dialog = page.getByRole('dialog', { name: 'Heatmap drilldown' });
  await row.locator('td[data-heatmap-week="1"]').click();
  await expect(dialog.getByRole('row', { name: /^QB hit %/ })).toHaveText(/20\.0%\s*20\.0%/);
  await page.getByRole('button', { name: 'Close heatmap drilldown' }).click();
  await row.locator('td[data-heatmap-week="3"]').click();
  await expect(dialog.getByRole('heading', { name: '1 of 2 usual starters out' })).toBeVisible();
  await expect(dialog.getByText('Right Guard')).toBeVisible();
  await expect(dialog.getByText('Left Tackle')).toHaveCount(0);
  await page.getByRole('button', { name: 'Close heatmap drilldown' }).click();

  available = false;
  await page.reload();
  await expect(page.getByText('Blocking stats are unavailable right now.')).toBeVisible();
  await expect(page.locator('.companion-heatmap-filter-toggle')).toBeVisible();
});

test('Heatmap matchup filters keep historical scores and drilldowns consistent', async ({ page }) => {
  test.setTimeout(45_000);
  const base = responsiveFixtureOverrides();
  const fixturePlayers = {
    ...players,
    104: { ...players[104], injury_status: 'Questionable' },
    900: { ...players[104], player_id: '900', espn_id: '1900', full_name: 'Waiver Receiver', first_name: 'Waiver', last_name: 'Receiver', injury_status: 'IR' },
    901: { ...players[104], player_id: '901', team: 'PHI' },
    902: { ...players[104], player_id: '902', team: 'NYG' },
  };
  await page.unroute('https://api.sleeper.app/v1/**');
  await installTradeFixtures(page, { ...base, players: fixturePlayers });
  await page.route('https://api.sleeper.com/stats/nfl/' + TEST_SEASON + '/*', async route => {
    const week = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    const playerRow = (player_id, stats, team = 'DAL', opponent = 'SF') => ({
      player_id, player: { position: 'WR' }, team, opponent,
      stats: { gp: 1, ...stats },
    });
    await route.fulfill({ json: week <= 6 ? [
      playerRow('104', { rec: 4, rec_tgt: 6, rec_yd: week === 1 ? 200 : 40, off_snp: week === 1 ? 27 : 42, tm_off_snp: 60 }),
      playerRow('900', week === 3 ? { gp: 0 } : { rec: 2, rec_tgt: 3, rec_yd: 30, off_snp: 30, tm_off_snp: 60 }),
      playerRow('901', { rec: 6, rec_yd: 200 }, 'PHI', 'NYG'),
      playerRow('902', { rec: 2, rec_yd: 30 }, 'NYG', 'PHI'),
    ] : [] });
  });

  const scoreboard = (week) => {
    const completed = week <= 6;
    const matchups = week === 8 ? [['DAL', 'NYG'], ['SF', 'PHI']] : [['DAL', 'SF'], ['NYG', 'PHI']];
    const teamIds = { DAL: '6', SF: '25', NYG: '19', PHI: '21' };
    return { events: week <= 13 ? matchups.map(([away, home]) => ({
      id: 'matchup-filter-' + week + '-' + away,
      date: new Date(Date.UTC(2026, 8, 13 + (week - 1) * 7, 18)).toISOString(),
      week: { number: week },
      status: { type: { state: completed ? 'post' : 'pre', completed } },
      competitions: [{
        status: { type: { completed } },
        competitors: [
          { homeAway: 'away', team: { abbreviation: away, id: teamIds[away] }, score: completed ? '20' : '' },
          { homeAway: 'home', team: { abbreviation: home, id: teamIds[home] }, score: completed ? '17' : '' },
        ],
      }],
    })) : [] };
  };
  await page.route('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard*', route => {
    const week = Number(new URL(route.request().url()).searchParams.get('week'));
    return route.fulfill({ json: scoreboard(week) });
  });
  await page.route('**/api/statistics/scores/espn-week*', route => {
    const week = Number(new URL(route.request().url()).searchParams.get('week'));
    return route.fulfill({ json: { scoreboard: scoreboard(week) } });
  });

  await page.route('**/api/players/*/snaps/*', async route => {
    const playerId = new URL(route.request().url()).pathname.split('/')[3];
    await route.fulfill({ json: playerId === '1900' ? Array.from({ length: 6 }, (_, index) => ({
      week: index + 1,
      gameType: 'reg',
      team: 'DAL',
      offensePct: index === 0 ? 0.30 : 0.75,
    })) : [] });
  });
  await page.route('**/api/players/1004/gamelog/*', route => route.fulfill({ json: [] }));
  await page.route('**/api/players/1900/gamelog/*', route => route.fulfill({ json: [
    { eventId: 'stats-page-game', meta: { week: 6, myTeam: 'DAL', opponent: 'vs PHI', completed: true } },
    { eventId: 'inactive-3', meta: { week: 3, myTeam: 'DAL', opponent: '@SF', completed: true, isInactive: true } },
  ] }));
  await page.route('**/api/fantasy/player-designations?*', route => {
    const { searchParams } = new URL(route.request().url());
    const week = Number(searchParams.get('week'));
    return route.fulfill({ json: { data: week === 3 ? [{
      season: Number(TEST_SEASON), week,
      player: { first_name: 'Waiver', last_name: 'Receiver', position_abbreviation: 'WR' },
      team: { abbreviation: 'DAL' }, game_status: 'Injured Reserve', injury: 'Concussion',
    }] : [] } });
  });

  await page.goto('/fantasy/heatmap?pos=WR');
  await dismissWhatsNew(page);
  const hasHover = await page.evaluate(() => matchMedia('(hover: hover)').matches);
  if (hasHover) {
    await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
  }
  const row = page.locator('tbody tr').filter({ hasText: /^DAL/ });
  const historical = row.locator('td[data-heatmap-column-week="1"]');
  const upcoming = row.locator('td[data-heatmap-column-week="7"]');
  await expect(historical).toContainText('29.0');
  await expect(upcoming).toHaveAttribute('data-heatmap-future-opponent', 'true');
  await upcoming.click();
  const dialog = page.getByRole('dialog', { name: 'Heatmap drilldown' });
  await expect(dialog.getByText('DAL WR scored', { exact: true })).toBeVisible();
  await expect(dialog.getByText('SF allowed to WR', { exact: true })).toBeVisible();
  const target = dialog.getByRole('button', { name: /^Target Magnet details/ });
  await expect(target).toContainText('65.8%');
  await expect(dialog.getByText('Waiver Receiver')).toBeVisible();
  const injured = dialog.getByText('IR', { exact: true });
  const questionable = dialog.getByText('Q', { exact: true });
  await expect(injured).toBeVisible();
  await expect(questionable).toBeVisible();
  expect(await injured.evaluate(node => getComputedStyle(node).color))
    .not.toEqual(await questionable.evaluate(node => getComputedStyle(node).color));
  await expect(dialog.locator('.companion-heatmap-drilldown-heading')).not.toContainText('PPR');
  const upcomingWidth = await dialog.evaluate(node => node.getBoundingClientRect().width);
  const waiver = dialog.getByRole('button', { name: /^Waiver Receiver details/ });
  await expect(waiver).toHaveAttribute('aria-expanded', 'false');
  await expect(waiver).toContainText('66%');
  if (hasHover) {
    await waiver.hover();
    await waiver.hover({ position: { x: 20, y: 20 } });
    await expect.poll(() => waiver.evaluate(node =>
      [...node.children].some(child => child.style.maskComposite === 'exclude'))).toBe(true);
  }
  const schedule = dialog.getByRole('list', { name: 'DAL WR matchup rank by week' });
  await expect(schedule.getByRole('listitem')).toHaveCount(7);
  const startingViewport = page.viewportSize();
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1280, height: 720 },
    { width: 1440, height: 600 },
    { width: 2560, height: 1440 },
  ]) {
    await page.setViewportSize(viewport);
    const geometry = await dialog.evaluate(node => {
      const hero = node.querySelector('.companion-heatmap-drilldown-hero');
      const matchup = hero.querySelector('.companion-heatmap-drilldown-matchup');
      const matchupBounds = new Range();
      matchupBounds.selectNodeContents(matchup);
      const heroBounds = hero.getBoundingClientRect();
      const title = matchupBounds.getBoundingClientRect();
      const stats = node.querySelector('.companion-heatmap-drilldown-stat').getBoundingClientRect();
      const schedule = node.querySelector('.companion-heatmap-drilldown-schedule').getBoundingClientRect();
      const content = node.querySelector('.companion-heatmap-drilldown-content');
      return {
        centered: Math.abs(title.left + title.right - heroBounds.left - heroBounds.right) < 2,
        underStats: schedule.top >= stats.bottom,
        sidewaysOverflow: content.scrollWidth > content.clientWidth + 1,
      };
    });
    expect(geometry, `${viewport.width}×${viewport.height}`).toEqual({
      centered: true, underStats: viewport.width < 800, sidewaysOverflow: false,
    });
    const seasonPoints = dialog.getByRole('button', { name: 'Season Pts', exact: true });
    if (viewport.width < 610) {
      await expect(seasonPoints).toBeHidden();
    } else {
      await expect(seasonPoints).toBeVisible();
      await expect(waiver.locator('.companion-heatmap-extra-total')).toHaveText('25');
      if (viewport.width === 768 || viewport.width === 1280) {
        const html = page.locator('html');
        const displaySize = await html.getAttribute('data-display-size');
        await html.evaluate(node => { node.dataset.displaySize = 'large'; });
        await seasonPoints.click();
        const descending = dialog.getByRole('button', { name: 'Season Pts, sorted descending' });
        const firstPlayer = dialog.locator('.companion-heatmap-player-row').first();
        await expect(firstPlayer).toContainText('Target Magnet');
        const measureHeading = node => {
          const heading = node.getBoundingClientRect();
          const content = node.querySelector('.companion-heatmap-player-heading-content');
          const label = content.firstElementChild.getBoundingClientRect();
          const arrow = content.lastElementChild.getBoundingClientRect();
          return Math.abs(label.top - arrow.top) < 1 && label.right <= arrow.left
            && label.left >= heading.left - 1 && arrow.right <= heading.right + 1;
        };
        expect(await descending.evaluate(measureHeading)).toBe(true);
        await descending.click();
        const ascending = dialog.getByRole('button', { name: 'Season Pts, sorted ascending' });
        expect(await ascending.evaluate(measureHeading)).toBe(true);
        await expect(firstPlayer).toContainText('Waiver Receiver');
        await dialog.getByRole('button', { name: 'PPG', exact: true }).click();
        await html.evaluate((node, size) => { node.dataset.displaySize = size ?? 'comfortable'; }, displaySize);
      }
    }
  }
  await page.setViewportSize(startingViewport);
  const amber = schedule.getByRole('listitem').nth(0);
  const green = schedule.getByRole('listitem').nth(1);
  await expect(amber).toHaveClass(/is-mixed/);
  await expect(green).toHaveClass(/is-favorable/);
  expect(await amber.evaluate(chip => getComputedStyle(chip).borderBottomColor))
    .not.toEqual(await green.evaluate(chip => getComputedStyle(chip).borderBottomColor));
  expect(await schedule.evaluate(strip => {
    const bounds = strip.getBoundingClientRect();
    const first = strip.firstElementChild.getBoundingClientRect();
    const last = strip.lastElementChild.getBoundingClientRect();
    return Math.abs(first.left + last.right - bounds.left - bounds.right);
  })).toBeLessThan(2);
  expect(await waiver.evaluate(playerRow => {
    const name = playerRow.querySelector('.companion-player-row__identity-label');
    const badge = playerRow.querySelector('.player-status-badge').getBoundingClientRect();
    const rank = playerRow.querySelector('.companion-player-row__meta');
    const nameBox = name.getBoundingClientRect();
    return badge.left >= nameBox.right && badge.top < nameBox.bottom && badge.bottom > nameBox.top
      && parseFloat(getComputedStyle(name).fontSize) > parseFloat(getComputedStyle(rank).fontSize);
  })).toBe(true);
  const headings = dialog.getByRole('group', { name: 'Sort player results' });
  await expect(headings.getByRole('button')).toHaveText([
    'Player', 'Snap %', 'Tgt/G', ...(startingViewport.width >= 768 ? ['Season Pts'] : []), 'PPG ↓',
  ]);
  const targetsHeading = headings.getByRole('button', { name: 'Tgt/G', exact: true });
  const firstPlayer = dialog.locator('.companion-heatmap-player-row').first();
  await targetsHeading.click();
  await expect(firstPlayer).toContainText('Target Magnet');
  await headings.getByRole('button', { name: 'Tgt/G, sorted descending' }).click();
  await expect(firstPlayer).toContainText('Waiver Receiver');
  await expect(headings.getByRole('button', { name: 'Tgt/G, sorted ascending' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Last 4', exact: true }).click();
  await expect(waiver).toContainText('75%');
  await expect(target).toContainText('70%');
  await target.click();
  const targetLog = dialog.getByRole('table', { name: 'Target Magnet game log' });
  await expect(targetLog.getByText('70%', { exact: true })).toHaveCount(4);
  await target.click();
  await expect(waiver.getByText('WR #4 overall', { exact: true })).toBeVisible();
  await waiver.click();
  await expect(waiver).toHaveAttribute('aria-expanded', 'true');
  const log = dialog.getByRole('table', { name: 'Waiver Receiver game log' });
  await expect(log.locator('tbody tr')).toHaveCount(4);
  const inactive = log.getByRole('row', { name: /^3 / });
  await expect(inactive).toContainText('IR - Concussion');
  await expect(inactive.getByRole('cell')).toHaveCount(2);
  await expect(inactive.getByRole('cell').filter({ hasText: /^—$/ })).toHaveCount(0);
  await expect(log.getByText('v PHI', { exact: true })).toBeVisible();
  await expect(log.getByText('@SF', { exact: true }).first()).toBeVisible();
  const opponentLogo = log.locator('tbody tr').first().locator('img');
  await expect(opponentLogo).toHaveAttribute('src', '/logos/PHI.png');
  await expect.poll(() => opponentLogo.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  expect(await opponentLogo.evaluate(img => img.previousElementSibling.getBoundingClientRect().right
    <= img.getBoundingClientRect().left)).toBe(true);
  expect(await dialog.evaluate(node => node.getBoundingClientRect().width)).toBeCloseTo(upcomingWidth);
  expect(await log.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  const drawer = await waiver.getAttribute('aria-controls');
  expect(await waiver.evaluate((node, id) => node.nextElementSibling?.id === id, drawer)).toBe(true);
  await waiver.click();
  await expect(log).toBeHidden();
  await dialog.getByRole('button', { name: 'Close heatmap drilldown' }).click();

  await historical.click();
  const pastWidth = await dialog.evaluate(node => node.getBoundingClientRect().width);
  expect(pastWidth).toBeCloseTo(upcomingWidth);
  await expect(dialog.getByRole('button', { name: 'Last 4', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const pastWaiver = dialog.getByRole('button', { name: /^Waiver Receiver details/ });
  await expect(pastWaiver).toContainText('30%');
  await expect(dialog.getByRole('button', { name: /^Target Magnet details/ })).toContainText('45%');
  await dialog.getByRole('button', { name: 'Season', exact: true }).click();
  await expect(pastWaiver).toContainText('30%');
  await dialog.getByRole('button', { name: 'Close heatmap drilldown' }).click();

  await row.locator('td[data-heatmap-column-week="5"]').click();
  await dialog.getByRole('button', { name: /^Waiver Receiver details/ }).click();
  const breakdown = dialog.locator('dl[aria-label="Waiver Receiver scoring breakdown"]');
  await expect(breakdown.locator('dt')).toHaveText(['Rec Yards · 30', 'Reception · 2']);
  await expect(breakdown.locator('dd')).toHaveText(['+3.0', '+2.0']);
  await expect(dialog.getByRole('table', { name: 'Waiver Receiver game log' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close heatmap drilldown' }).click();

  await page.getByRole('button', { name: 'Show Filters' }).click();
  const cap = page.getByRole('button', { name: 'Cap Outliers' });
  const available = page.getByRole('button', { name: 'Unrostered', exact: true });
  await cap.click();
  await available.click();
  await expect(cap).toHaveAttribute('aria-pressed', 'true');
  await expect(available).toHaveAttribute('aria-pressed', 'true');
  await expect(historical).toContainText('29.0');
  await page.getByRole('button', { name: 'Hide Filters' }).click();
  await upcoming.click();
  await expect(dialog.getByText('DAL WR scored', { exact: true }).locator('..')).toContainText('4.2 PPG');
  await expect(dialog.getByText('SF allowed to WR', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Target Magnet')).toHaveCount(0);
  await expect(dialog.getByText('Waiver Receiver')).toBeVisible();
  await page.getByRole('button', { name: 'Close heatmap drilldown' }).click();

  await page.getByRole('button', { name: 'Show Filters' }).click();
  await page.getByRole('button', { name: 'Fantasy Pts Allowed' }).click();
  await page.getByRole('button', { name: 'Hide Filters' }).click();
  const sanFrancisco = page.locator('tbody tr').filter({ hasText: /^SF/ });
  await sanFrancisco.locator('td[data-heatmap-column-week="7"]').click();
  await expect(dialog.getByText('DAL WR scored', { exact: true }).locator('..')).toContainText('4.2 PPG');
  await expect(dialog.getByText('SF allowed to WR', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Grid rank reflects SF\'s matchup.')).toBeVisible();
  await expect(dialog.getByText('Waiver Receiver')).toBeVisible();
});

test('Heatmap prioritizes each defensive position stat and keeps inactive games in the log without a designation source', async ({ page }) => {
  const base = responsiveFixtureOverrides();
  const fixtureLeague = {
    ...base.league,
    scoring_settings: { ...base.league.scoring_settings, idp_tkl: 1, idp_sack: 2, idp_pd: 2 },
  };
  const defender = (id, full_name, position) => ({
    ...players[104], player_id: id, espn_id: '1' + id, full_name, position, fantasy_positions: [position],
  });
  await page.unroute('https://api.sleeper.app/v1/**');
  await installTradeFixtures(page, {
    ...base,
    league: fixtureLeague,
    leaguesBySeason: { [TEST_SEASON]: [fixtureLeague] },
    persistedSleeperState: {
      ...base.persistedSleeperState,
      league: fixtureLeague,
      scoringSettings: { ...base.persistedSleeperState.scoringSettings, ...fixtureLeague.scoring_settings },
    },
    players: {
      ...players, 910: defender('910', 'Edge Rusher', 'DE'),
      911: defender('911', 'Cover Corner', 'CB'), 912: defender('912', 'Middle Linebacker', 'LB'),
    },
  });
  await page.route('https://api.sleeper.com/stats/nfl/' + TEST_SEASON + '/*', route => {
    const week = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    const statRow = (player_id, position, stats) => ({
      player_id, player: { position }, team: 'DAL', opponent: 'SF',
      stats: { gp: 1, def_snp: 30, tm_def_snp: 60, ...stats },
    });
    return route.fulfill({ json: week <= 2 ? [
      statRow('910', 'DE', { idp_tkl: 4, ...(week === 1 ? { idp_sack: 1 } : {}) }),
      statRow('911', 'CB', { idp_tkl_solo: 2, idp_tkl_ast: 1, idp_pass_def: 2 }),
      ...(week === 1 ? [] : [statRow('912', 'LB', { idp_tkl: 6 })]),
    ] : [] });
  });
  const scoreboard = week => ({ events: week <= 7 ? [{
    id: 'idp-week-' + week,
    date: new Date(Date.UTC(2026, 8, 13 + (week - 1) * 7, 18)).toISOString(),
    week: { number: week },
    status: { type: { state: week <= 2 ? 'post' : 'pre', completed: week <= 2 } },
    competitions: [{
      status: { type: { completed: week <= 2 } },
      competitors: [
        { homeAway: 'away', team: { abbreviation: 'DAL', id: '6' }, score: week <= 2 ? '20' : '' },
        { homeAway: 'home', team: { abbreviation: 'SF', id: '25' }, score: week <= 2 ? '17' : '' },
      ],
    }],
  }] : [] });
  await page.route('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard*', route =>
    route.fulfill({ json: scoreboard(Number(new URL(route.request().url()).searchParams.get('week'))) }));
  await page.route('**/api/statistics/scores/espn-week*', route =>
    route.fulfill({ json: { scoreboard: scoreboard(Number(new URL(route.request().url()).searchParams.get('week'))) } }));
  await page.route('**/api/players/*/snaps/*', route => route.fulfill({ json: [] }));
  await page.route('**/api/players/*/gamelog/*', route => route.fulfill({
    json: route.request().url().includes('/1912/') ? [{
      eventId: 'idp-week-1', meta: { week: 1, myTeam: 'DAL', opponent: '@SF', completed: true, isInactive: true },
    }] : [],
  }));
  await page.route('**/api/fantasy/player-designations?*', route => route.fulfill({ status: 503, json: { ok: false } }));

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/fantasy/heatmap?mode=defense&defPos=ALL');
  await dismissWhatsNew(page);
  await page.locator('tbody tr').filter({ hasText: /^DAL/ }).locator('td[data-heatmap-column-week="7"]').click();
  const dialog = page.getByRole('dialog', { name: 'Heatmap drilldown' });
  const edge = dialog.getByRole('button', { name: /^Edge Rusher details/ });
  const corner = dialog.getByRole('button', { name: /^Cover Corner details/ });
  const linebacker = dialog.getByRole('button', { name: /^Middle Linebacker details/ });
  const tacklesHeader = dialog.getByRole('button', { name: 'Tkl/G', exact: true });
  await expect(tacklesHeader).toBeVisible();
  await expect(edge).toContainText('0.5Sacks/G');
  await expect(corner).toContainText('2PD/G');
  await expect(linebacker).toContainText('6Tkl/G');
  await expect(edge.locator('.companion-heatmap-extra-tackles')).toHaveText('4');
  await expect(corner.locator('.companion-heatmap-extra-tackles')).toHaveText('3');

  await page.setViewportSize({ width: 320, height: 812 });
  await expect(tacklesHeader).toBeHidden();
  await expect(edge.getByText('Sacks/G', { exact: true })).toBeVisible();
  await edge.click();
  const edgeLog = dialog.getByRole('table', { name: 'Edge Rusher game log' });
  await expect(edgeLog.getByRole('columnheader')).toHaveText(['Week', 'Opponent', 'Snap %', 'Sacks', 'Tkl', 'Pts']);
  await expect(edgeLog.getByRole('row', { name: 'Season Pts 10' })).toBeVisible();
  expect(await edgeLog.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await linebacker.click();
  const lbLog = dialog.getByRole('table', { name: 'Middle Linebacker game log' });
  await expect(lbLog.getByRole('columnheader')).toHaveText(['Week', 'Opponent', 'Snap %', 'Tkl', 'Pts']);
  const inactive = lbLog.getByRole('row', { name: /^1 / });
  await expect(inactive.getByText('DNP', { exact: true })).toBeVisible();
  await expect(inactive.getByRole('cell')).toHaveCount(2);
  await expect(inactive.getByRole('cell').filter({ hasText: /^—$/ })).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Close heatmap drilldown' }).click();
  await page.getByRole('button', { name: 'Show Filters' }).click();
  await page.getByRole('button', { name: 'Sacks', exact: true }).click();
  await page.getByRole('button', { name: 'Hide Filters' }).click();
  await page.locator('tbody tr').filter({ hasText: /^DAL/ }).locator('td[data-heatmap-column-week="1"]').click();
  await edge.click();
  const breakdown = dialog.locator('dl[aria-label="Edge Rusher scoring breakdown"]');
  await expect(breakdown.locator('dt')).toHaveText(['Tackle · 4', 'Sack · 1']);
  await expect(breakdown.locator('dd')).toHaveText(['+4.0', '+2.0']);
  await expect(edgeLog).toHaveCount(0);
});

test('Heatmap shows D/ST roster status with the Unrostered filter enabled', async ({ page }) => {
  const base = responsiveFixtureOverrides();
  const defenseLeague = {
    ...base.league,
    roster_positions: [...base.league.roster_positions, 'DEF'],
    scoring_settings: { ...base.league.scoring_settings, sack: 1 },
  };
  const defenseRosters = base.rosters.map((roster) => (
    roster.roster_id === 1 ? { ...roster, players: [...roster.players, 'DAL'] } : roster
  ));
  const defenseLeaguesBySeason = { ...base.leaguesBySeason, [TEST_SEASON]: [defenseLeague] };
  await page.unroute('https://api.sleeper.app/v1/**');
  await installTradeFixtures(page, {
    ...base,
    league: defenseLeague,
    leaguesBySeason: defenseLeaguesBySeason,
    rosters: defenseRosters,
    persistedSleeperState: {
      ...base.persistedSleeperState,
      league: defenseLeague,
      leagues: [defenseLeague],
      leaguesBySeason: defenseLeaguesBySeason,
      rosters: defenseRosters,
    },
  });
  // Neither defense is in the player fixture. The franchise IDs still own stats and roster spots.
  await page.route('**/api/statistics/scores/espn-week*', route => route.fulfill({ json: { scoreboard: { events: [] } } }));
  await page.route(`https://api.sleeper.com/stats/nfl/${TEST_SEASON}/*`, async (route) => {
    const week = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    await route.fulfill({ json: week === 1 ? [
      { player_id: 'DAL', stats: { sack: 4, gp: 1 } },
      { player_id: 'SF', stats: { sack: 2, gp: 1 } },
    ] : [] });
  });
  await page.route('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard*', async (route) => {
    const week = Number(new URL(route.request().url()).searchParams.get('week'));
    await route.fulfill({ json: { events: week <= 2 ? [{
      id: `defense-heatmap-${week}`,
      date: `2026-09-${week === 1 ? 13 : 20}T18:00:00.000Z`,
      week: { number: week },
      competitions: [{
        status: { type: { completed: week === 1 } },
        competitors: [
          { homeAway: 'away', team: { abbreviation: 'DAL', id: '6' }, score: week === 1 ? '20' : '' },
          { homeAway: 'home', team: { abbreviation: 'SF', id: '25' }, score: week === 1 ? '17' : '' },
        ],
      }],
    }] : [] } });
  });
  await page.goto('/fantasy/heatmap?mode=defense&defPos=DEF');
  await dismissWhatsNew(page);
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();

  const dal = page.locator('tbody tr').filter({ hasText: /^DAL/ });
  const dialog = page.getByRole('dialog', { name: 'Heatmap drilldown' });
  const close = page.getByRole('button', { name: 'Close heatmap drilldown' });
  await dal.locator('td[data-heatmap-week="1"]').click();
  await expect(dialog.getByText('Dallas Cowboys', { exact: true })).toBeVisible();
  const dallasDefense = dialog.getByRole('button', { name: /^Dallas Cowboys details.*Rostered/ });
  await expect(dallasDefense.getByText('Rostered', { exact: true })).toBeVisible();
  await dallasDefense.click();
  await expect(dialog.getByRole('definition').filter({ hasText: '+4.0' })).toBeVisible();
  await close.click();

  await dal.locator('td[data-heatmap-column-week="2"]').click();
  await dialog.getByRole('button', { name: 'Unrostered', exact: true }).click();
  await expect(dialog.getByText('Dallas Cowboys', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Rostered', { exact: true })).toBeVisible();
  const scoring = dialog.locator('.companion-heatmap-drilldown-stat').filter({ hasText: 'DAL DEF scored' });
  await expect(scoring.getByText('4.0 PPG')).toBeVisible();
  const allowance = dialog.locator('.companion-heatmap-drilldown-stat').filter({ hasText: 'SF allowed to DEF' });
  await expect(allowance.getByText('4.0 PPG')).toBeVisible();
  await dallasDefense.click();
  const gameLog = dialog.getByRole('table', { name: 'Dallas Cowboys game log' });
  await expect(gameLog.getByRole('row').filter({ hasText: /1.*SF.*4/ })).toBeVisible();
  await expect(gameLog.locator('tfoot td')).toHaveText('4');
  await expect(gameLog.getByRole('columnheader', { name: 'Snap %' })).toHaveCount(0);
  await close.click();

  await page.getByRole('button', { name: 'Show Filters' }).click();
  await page.getByRole('button', { name: 'Fantasy Pts Allowed' }).click();
  await page.getByRole('button', { name: 'Hide Filters' }).click();
  await dal.locator('td[data-heatmap-column-week="2"]').click();
  const sanFranciscoDefense = dialog.getByRole('button', { name: /^San Francisco 49ers details.*Unrostered/ });
  await expect(sanFranciscoDefense.getByText('Unrostered', { exact: true })).toBeVisible();
  const opponentScoring = dialog.locator('.companion-heatmap-drilldown-stat').filter({ hasText: 'SF DEF scored' });
  await expect(opponentScoring.getByText('2.0 PPG')).toBeVisible();
  await sanFranciscoDefense.click();
  await dialog.getByRole('button', { name: 'View D/ST statistics' }).click();
  await expect(page).toHaveURL(/\/statistics\/player\/sf(?:\/|\?)/i);
});

test('Heatmap keeps empty weeks visible across viewport sizes', async ({ page }) => {
  await page.route('https://api.sleeper.com/stats/nfl/' + TEST_SEASON + '/*', route => route.fulfill({ json: [] }));
  await page.route('https://site.api.espn.com/**/scoreboard*', (route) => route.abort());
  await page.route('**/api/statistics/scores/espn-week*', route => route.fulfill({ json: { scoreboard: { events: [] } } }));
  const expectedDesktopWeekCount = Number(league.settings.playoff_week_start);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/fantasy/heatmap');
    await dismissWhatsNew(page);

    const emptyCell = page.locator('td[data-heatmap-empty]').first();
    await expect(emptyCell, `${viewport.width}×${viewport.height}`).toBeVisible();
    await expect(emptyCell).toHaveText('—');

    if (viewport.width >= 1024) {
      const weekHeaders = page.locator('th[data-heatmap-header-week]');
      await expect(weekHeaders, `${viewport.width}×${viewport.height}`).toHaveCount(expectedDesktopWeekCount);
      await expect(weekHeaders.last().locator('div').first()).toHaveText(`Wk ${expectedDesktopWeekCount}`);
    }
  }
});

test('Heatmap marks only live-game team cells in the active fantasy week', async ({ page }) => {
  const scoreboardRequests = [];
  const liveStatsRequests = [];
  await page.route(`https://api.sleeper.app/v1/stats/nfl/regular/${TEST_SEASON}/7*`, async (route) => {
    const url = new URL(route.request().url());
    if (!url.searchParams.has('_gridshift')) {
      await route.fallback();
      return;
    }
    liveStatsRequests.push(url.href);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ 105: { rec: 5, rec_yd: 90, gp: 1 } }),
    });
  });
  await page.route('https://site.api.espn.com/**/scoreboard*', (route) => route.abort());
  await page.route('**/api/statistics/scores/espn-week**', async (route) => {
    const url = new URL(route.request().url());
    const season = Number(url.searchParams.get('season'));
    const week = Number(url.searchParams.get('week'));
    scoreboardRequests.push({ season, week });

    const events = week === 7 ? [
      {
        id: 'live-sf-lar',
        date: '2026-10-18T18:00:00.000Z',
        status: { type: { state: 'in', name: 'STATUS_IN_PROGRESS', description: 'In Progress' } },
        competitions: [{
          competitors: [
            { homeAway: 'away', team: { abbreviation: 'SF' }, score: '14' },
            { homeAway: 'home', team: { abbreviation: 'LAR' }, score: '10' },
          ],
        }],
      },
      {
        id: 'scheduled-kc-phi',
        date: '2026-10-19T00:20:00.000Z',
        status: { type: { state: 'pre', name: 'STATUS_SCHEDULED', description: 'Scheduled' } },
        competitions: [{
          competitors: [
            { homeAway: 'away', team: { abbreviation: 'KC' }, score: '' },
            { homeAway: 'home', team: { abbreviation: 'PHI' }, score: '' },
          ],
        }],
      },
    ] : [];

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        season,
        phase: 'regular',
        week,
        scoreboard: { events },
      }),
    });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/fantasy/heatmap');
  await dismissWhatsNew(page);

  const liveCells = page.locator('td[data-heatmap-live="true"]');
  await expect.poll(() => scoreboardRequests.some(({ season, week }) => season === Number(TEST_SEASON) && week === 7)).toBe(true);
  await expect(liveCells).toHaveCount(2);
  await expect.poll(() => liveStatsRequests.length).toBeGreaterThan(0);
  await expect(
    page.locator('tbody tr').filter({ hasText: /^SF/ }).locator('td[data-heatmap-column-week="7"]'),
  ).toContainText('14');
  await expect(page.getByRole('img', { name: 'Live game', exact: true })).toHaveCount(2);
  await expect(page.locator('td[data-heatmap-column-week="6"][data-heatmap-live="true"]')).toHaveCount(0);
  await expect.poll(() => liveCells.evaluateAll((cells) => (
    cells.every((cell) => cell.dataset.heatmapColumnWeek === '7')
  ))).toBe(true);

  for (const team of ['SF', 'LAR']) {
    const row = page.locator('tbody tr').filter({ hasText: new RegExp(`^${team}`) });
    const cell = row.locator('td[data-heatmap-live="true"]');
    await expect(cell).toHaveAttribute('data-heatmap-live', 'true');
    await expect(cell.getByRole('img', { name: 'Live game' })).toHaveCount(1);
    await expect(cell.getByRole('img', { name: 'Live game' })).toBeVisible();
    if (team === 'LAR') await expect(cell).toContainText('0.0');
    const geometry = await cell.evaluate((element) => {
      const cellRect = element.getBoundingClientRect();
      const marker = element.querySelector('.companion-heatmap-live-indicator');
      const markerRect = marker.getBoundingClientRect();
      const primaryRect = element.querySelector('div')?.getBoundingClientRect() ?? null;
      return {
        cellHeight: cellRect.height,
        markerBackground: getComputedStyle(marker).backgroundColor,
        contained: markerRect.top >= cellRect.top
          && markerRect.left >= cellRect.left
          && markerRect.right <= cellRect.right
          && markerRect.bottom <= cellRect.bottom,
        clearsText: !primaryRect || markerRect.bottom <= primaryRect.top,
      };
    });
    expect(Math.abs(geometry.cellHeight - 40)).toBeLessThan(1);
    expect(geometry.markerBackground).toBe('rgb(224, 39, 15)');
    expect(geometry.contained).toBe(true);
    expect(geometry.clearsText).toBe(true);
  }

  const scheduledCells = page.locator('tbody tr').filter({ hasText: /^KC/ }).locator('td[data-heatmap-column-week="7"]');
  await expect(scheduledCells.locator('.companion-heatmap-live-indicator')).toHaveCount(0);
});

test('Heatmap exposes raw QB sack and interception filters', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/fantasy/heatmap?pos=RB');
  await dismissWhatsNew(page);
  await page.getByRole('button', { name: 'Show Filters' }).click();
  await expect(page.getByRole('button', { name: 'Sacks Taken', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'INTs Thrown', exact: true })).toHaveCount(0);

  await page.goto('/fantasy/heatmap?pos=QB');
  await dismissWhatsNew(page);

  await page.getByRole('button', { name: 'Show Filters' }).click();
  await expect(page.getByRole('button', { name: 'Sacks Taken', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'INTs Thrown', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Sacks Taken', exact: true }).click();
  await expect(page.locator('td[data-heatmap-week]').first()).toHaveText(/^\d+\.0$/);

  await page.getByRole('button', { name: 'INTs Thrown', exact: true }).click();
  await expect(page.locator('td[data-heatmap-week]').first()).toHaveText(/^\d+\.0$/);
});

test('Matchup team scoring breakdown opens as a mobile bottom sheet', async ({ page }) => {
  const viewport = { width: 390, height: 844 };
  await page.setViewportSize(viewport);
  await page.goto('/fantasy/matchups');

  await expect(page.locator('.companion-matchup-column-header')).toBeHidden();
  await expect(page.locator('.companion-matchup-side-headings')).toHaveCount(0);
  const dismissTour = page.getByRole('button', { name: 'Dismiss' });
  if (await dismissTour.count()) await dismissTour.click();

  await page.getByRole('button', { name: /scoring breakdown, your team/i }).click();
  const sheet = page.locator('.modal-overlay--mobile-sheet .tsd-dialog');
  await expect(sheet).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Your Team scoring' })).toBeVisible();

  await expectMobileSheetFillsBottom(sheet, viewport);
  // The fixture's NFL state opens the Week 7 matchup.
  const myWeek = matchupsForWeek(7).find((row) => row.roster_id === 1);
  await expect(sheet.getByText(myWeek.points.toFixed(2), { exact: true })).toBeVisible();

  const byPosition = sheet.getByRole('region', { name: 'By position' });
  const spotButtons = byPosition.getByRole('button', { name: /^(QB|RB|WR|TE|FLEX|K|DEF) / });
  await expect(spotButtons).toHaveCount(myWeek.starters.length);
  await expect(spotButtons.first()).toContainText('Pocket Commander');
  await expect(spotButtons.first()).toContainText(myWeek.players_points[101].toFixed(2));
});

test('Fantasy Matchups shows a Week 1 forecast from the optional BDL projection lane', async ({ page }) => {
  // A forecast needs Week 1 to still be ahead; pin the clock before kickoff and
  // keep schedule results off the real season.
  await page.clock.setFixedTime(new Date('2026-09-08T12:00:00.000Z'));
  await page.route('https://site.api.espn.com/**/scoreboard*', (route) => route.abort());
  await page.route('**/api/statistics/scores/espn-week**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ phase: 'regular', scoreboard: { events: [] } }),
  }));
  const fixturePlayers = responsiveFixtureOverrides().players;
  const projectionRows = Object.values(fixturePlayers).map((player, index) => ({
    id: index + 1,
    season: Number(TEST_SEASON),
    week: 1,
    player: {
      first_name: player.first_name,
      last_name: player.last_name,
      position_abbreviation: player.position,
    },
    team: { abbreviation: player.team },
    position: player.position,
    stats: player.position === 'QB'
      ? { passing_yards: 240, passing_touchdowns: 2 }
      : player.position === 'RB'
        ? { rushing_yards: 80, receptions: 3, receiving_yards: 20 }
        : { receptions: 5, receiving_yards: 60 },
  }));

  await page.route('**/api/fantasy/projections*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        season: Number(TEST_SEASON),
        week: 1,
        data: projectionRows,
        source: { provider: 'balldontlie', providerLabel: 'BALLDONTLIE', dataset: 'fantasy-projections' },
      }),
    });
  });
  const pregameMatchups = matchupsForWeek(1).map((matchup) => ({
    ...matchup,
    players_points: Object.fromEntries(Object.keys(matchup.players_points ?? {}).map((id) => [id, 0])),
    points: 0,
  }));
  await page.route(sleeperMatchupsUrl(1), async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(pregameMatchups),
    });
  });
  await page.route(`https://api.sleeper.app/v1/stats/nfl/regular/${TEST_SEASON}/1`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.goto('/fantasy/matchups?week=1');

  await expect(page.getByTestId('matchup-forecast-mine')).toBeVisible();
  await expect(page.getByTestId('matchup-forecast-opponent')).toBeVisible();
  await expect(page.getByTestId('matchup-win-probability')).toBeVisible();
  await expect(page.locator('.companion-matchup-masthead__outcome')).toHaveCount(0);
  await expect(page.locator('.companion-matchup-masthead__team-name')).toHaveCount(2);
  const mastheadIdentity = page.locator('.companion-matchup-masthead__identity');
  await expect(mastheadIdentity).toHaveCount(2);
  // The identity line carries the aria-hidden avatar initials beside the seed.
  await expect(mastheadIdentity.nth(0)).toContainText('1st seed');
  await expect(mastheadIdentity.nth(1)).toContainText('3rd seed');
  await expect(page.locator('.companion-matchup-masthead__identity-avatar')).toHaveCount(2);
  await expect(page.locator('.companion-matchup-masthead__probability-side span')).toHaveCount(0);
  const projectedMetricColors = await page.locator('.companion-matchup-player-metric--projection .companion-player-row__metric-value').evaluateAll((nodes) => {
    const toRgb = (value) => {
      const match = value.trim().match(/^#([0-9a-f]{6})$/i);
      if (!match) return value.trim();
      const hex = match[1];
      return `rgb(${Number.parseInt(hex.slice(0, 2), 16)}, ${Number.parseInt(hex.slice(2, 4), 16)}, ${Number.parseInt(hex.slice(4, 6), 16)})`;
    };
    return nodes.map((node) => {
      const row = node.closest('.companion-player-row');
      const expected = getComputedStyle(row).getPropertyValue('--companion-player-value-fg').trim();
      return { actual: getComputedStyle(node).color, expected: toRgb(expected) };
    });
  });
  expect(projectedMetricColors.length).toBeGreaterThan(0);
  expect(projectedMetricColors.every(({ actual, expected }) => actual === expected)).toBe(true);
  await expect(page.getByTestId('matchup-win-probability')).toContainText(/win/i);
  await expect(page.getByTestId('matchup-win-probability')).toContainText('BALLDONTLIE');
  await expect(page.locator('.companion-matchup-masthead__meta')).toHaveCount(0);
  const dismissTour = page.getByRole('button', { name: 'Dismiss' });
  if (await dismissTour.count()) await dismissTour.click();
  await page.getByTestId('matchup-forecast-details').getByText('Forecast details').click();
  await expect(page.getByTestId('matchup-forecast-details')).toContainText('Projected final');
  await expect(page.getByTestId('matchup-forecast-details')).toContainText('Expected edge');
  await expect(page.getByTestId('matchup-forecast-details').locator('.companion-matchup-masthead__details-meta')).toBeVisible();
  await expect(page.locator('.companion-matchup-player-metric--projection').first()).toBeVisible();
  await expect(page.locator('.companion-matchup-player-row .companion-player-row__metric-label').filter({ hasText: /pts/i })).toHaveCount(0);
  await expect(page.locator('.companion-matchup-player-row .companion-player-row__metric-label').filter({ hasText: /proj/i })).toHaveCount(0);
  await expect(page.locator('.companion-matchup-player-metric--actual .companion-player-row__metric-value').first()).toHaveText('—');
  await expect(page.getByText('0.00', { exact: true })).toHaveCount(0);
  await expect(page.getByText('League Team', { exact: true })).toHaveCount(0);

  const alignedEdges = await page.evaluate(() => {
    const actual = [...document.querySelectorAll('.companion-matchup-scorecard')].slice(0, 2);
    const forecast = [
      document.querySelector('[data-testid="matchup-forecast-mine"]'),
      document.querySelector('[data-testid="matchup-forecast-opponent"]'),
    ];
    return actual.length === 2 && forecast.every(Boolean)
      ? actual.flatMap((card, index) => {
        const cardRect = card.getBoundingClientRect();
        const forecastRect = forecast[index].getBoundingClientRect();
        return [Math.abs(cardRect.left - forecastRect.left), Math.abs(cardRect.right - forecastRect.right)];
      })
      : [Infinity];
  });
  expect(Math.max(...alignedEdges)).toBeLessThanOrEqual(1);

  // The masthead's VS control opens the week preview.
  await page.locator('.companion-matchup-masthead__axis').click();
  const preview = page.locator('.matchup-preview-modal');
  await expect(preview).toBeVisible();
  await expect(preview.locator('.matchup-preview__chip')).toContainText('Week 1 preview');
  await expect(preview.locator('.matchup-preview__side')).toHaveCount(2);
  await expect(preview.locator('.matchup-preview__seam')).toBeVisible();

  // Keys are generated, never templated: each one belongs to a distinct family
  // and carries plain text rather than markup.
  const keys = preview.locator('.matchup-preview__key');
  const keyCount = await keys.count();
  expect(keyCount).toBeGreaterThan(0);
  expect(keyCount).toBeLessThanOrEqual(3);
  const keyTags = await preview.locator('.matchup-preview__key-tag').allTextContents();
  expect(new Set(keyTags).size).toBe(keyTags.length);
  for (const text of await preview.locator('.matchup-preview__key-text').allTextContents()) {
    expect(text.trim().length).toBeGreaterThan(0);
    expect(text).not.toContain('<em>');
  }

  // The broadcast reveal is bound, and the panel never scrolls sideways.
  const motion = await preview.evaluate((node) => ({
    section: getComputedStyle(node.querySelector('.matchup-preview__odds')).animationName,
    hero: getComputedStyle(node.querySelector('.matchup-preview__side.is-a')).animationName,
    overflow: node.querySelector('.matchup-preview__body').scrollWidth
      - node.querySelector('.matchup-preview__body').clientWidth,
  }));
  expect(motion.section).toBe('gridshift-reveal-in');
  expect(motion.hero).toBe('gridshift-reveal-wipe-left');
  expect(motion.overflow).toBeLessThanOrEqual(1);

  // The rivalry history lives inside the preview; there is no second dialog.
  await expect(preview.getByText('The rivalry')).toBeVisible();
  await expect(preview.getByRole('button', { name: /rivalry history|Open all/i })).toHaveCount(0);
  await expect(page.locator('.matchup-rivalry-modal')).toHaveCount(0);
  await expect(preview).toBeVisible();
});

test('Fantasy Matchups locks a historical matchup after stale schedule metadata is reconciled', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeDate = Date;
    const fixedNow = new NativeDate('2026-09-08T12:00:00.000Z').getTime();
    class FixedDate extends NativeDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }

      static now() {
        return fixedNow;
      }
    }
    globalThis.Date = FixedDate;
  });

  const historicalGames = [
    ['BUF', 'MIA'],
    ['KC', 'LAC'],
    ['DET', 'CHI'],
    ['DAL', 'CIN'],
    ['SF', 'BAL'],
  ].map(([away, home], index) => ({
    id: `historical-final-${index}`,
    date: '2026-09-07T10:00:00.000Z',
    week: { number: 1 },
    competitions: [{
      status: { type: { completed: false } },
      competitors: [
        { homeAway: 'away', team: { abbreviation: away, id: `${index * 2 + 1}` }, score: '24' },
        { homeAway: 'home', team: { abbreviation: home, id: `${index * 2 + 2}` }, score: '17' },
      ],
    }],
  }));
  await page.route('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard*', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ events: url.searchParams.get('week') === '1' ? historicalGames : [] }),
    });
  });
  // Schedule results also hydrate through the server ESPN proxy; keep them on
  // the same stale fixture instead of the real season's results.
  await page.route('**/api/statistics/scores/espn-week**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ phase: 'regular', scoreboard: { events: url.searchParams.get('week') === '1' ? historicalGames : [] } }),
    });
  });

  const reconciliationUrls = [];
  await page.route(`https://api.sleeper.app/v1/league/${TEST_LEAGUE_ID}/matchups/1*`, async (route) => {
    reconciliationUrls.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(matchupsForWeek(1)),
    });
  });

  const baselineEntries = matchupsForWeek(1)
    .filter((row) => row.matchup_id === 1)
    .flatMap((row) => row.starters)
    .map((playerId, index) => {
      const snapshot = {
        leagueId: TEST_LEAGUE_ID,
        season: TEST_SEASON,
        week: '1',
        playerId,
        scoringFingerprint: scoringFingerprint(persistedSleeperState().scoringSettings),
        capturedAt: Date.parse('2026-09-06T12:00:00.000Z'),
        kickoff: '2026-09-07T10:00:00.000Z',
        projection: { projected: 10 + index, factors: { source: 'balldontlie' } },
      };
      return [
        `${MATCHUP_PROJECTION_BASELINE_STORAGE_KEY}${encodeURIComponent(baselineScope(snapshot))}:${snapshot.capturedAt}`,
        snapshot,
      ];
    });
  await page.addInitScript((entries) => {
    entries.forEach(([key, value]) => window.localStorage.setItem(key, JSON.stringify(value)));
  }, baselineEntries);

  await page.goto('/fantasy/matchups?week=1');

  await expect(page.getByTestId('matchup-win-probability')).toContainText('100%');
  await expect(page.getByTestId('matchup-win-probability')).toContainText('Final score locked');
  await expect(page.getByTestId('matchup-win-probability')).not.toContainText('Final result');
  await expect(page.locator('.companion-matchup-masthead__axis-mode')).toHaveCount(0);
  await expect(page.locator('.companion-matchup-masthead__team-name')).toHaveCount(2);
  await expect(page.locator('.companion-matchup-masthead__probability-center')).toHaveCount(0);
  await expect(page.locator('.companion-matchup-masthead__probability-side span')).toHaveCount(0);
  await expect.poll(() => reconciliationUrls.some((url) => url.includes('_gridshift='))).toBe(true);
  await expect(page.locator('.companion-matchup-masthead__projected-final')).toHaveCount(2);
  await expect(page.locator('.companion-matchup-masthead__projection-delta')).toHaveCount(2);
  // A settled matchup compares the final score with the recorded pregame total.
  const recordedByPlayer = Object.fromEntries(baselineEntries.map(([, snapshot]) => [snapshot.playerId, snapshot.projection.projected]));
  const myWeekOne = matchupsForWeek(1).find((row) => row.matchup_id === 1 && row.roster_id === 1);
  const expectedDelta = myWeekOne.points - myWeekOne.starters.reduce((sum, playerId) => sum + recordedByPlayer[playerId], 0);
  await expect(page.locator('.companion-matchup-masthead__projection-delta').first()).toContainText(`+${expectedDelta.toFixed(1)}`);
  await expect(page.locator('.companion-matchup-masthead__bench-points')).toHaveCount(2);
  await expect(page.locator('.companion-matchup-masthead__bench-points').first()).toHaveText(/^Points left on bench 5\.7$/i);
  await expect(page.locator('.companion-matchup-masthead__bench-points').nth(1)).toHaveText(/^Points left on bench 6\.2$/i);

  const dismissTour = page.getByRole('button', { name: 'Dismiss' });
  if (await dismissTour.count()) await dismissTour.click();
  await page.getByTestId('matchup-forecast-details').locator('summary').click();
  await expect(page.getByTestId('matchup-forecast-details')).toContainText('Final score');
  await expect(page.getByTestId('matchup-forecast-details')).toContainText('no points remaining');
});

test('Fantasy Matchups does not rule a matchup 100% won while the leading team still has a starter yet to play', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeDate = Date;
    const fixedNow = new NativeDate('2026-09-07T23:00:00.000Z').getTime();
    class FixedDate extends NativeDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }

      static now() {
        return fixedNow;
      }
    }
    globalThis.Date = FixedDate;
  });

  const makeGame = ({ id, away, home, kickoff, completed, awayScore = '24', homeScore = '17' }) => ({
    id,
    date: kickoff,
    week: { number: 1 },
    competitions: [{
      date: kickoff,
      status: {
        type: completed
          ? { completed: true, state: 'post', name: 'STATUS_FINAL', detail: 'Final' }
          : { completed: false, state: 'pre', name: 'STATUS_SCHEDULED', detail: 'Mon 8:15 PM' },
      },
      competitors: [
        { homeAway: 'away', team: { abbreviation: away, id: `${id}-a` }, score: awayScore },
        { homeAway: 'home', team: { abbreviation: home, id: `${id}-h` }, score: homeScore },
      ],
    }],
  });

  const weekGames = [
    makeGame({ id: 'g-1', away: 'BUF', home: 'MIA', kickoff: '2026-09-07T10:00:00.000Z', completed: true }),
    makeGame({ id: 'g-2', away: 'KC', home: 'LAC', kickoff: '2026-09-07T10:00:00.000Z', completed: true }),
    makeGame({ id: 'g-3', away: 'DET', home: 'CHI', kickoff: '2026-09-07T13:25:00.000Z', completed: true }),
    makeGame({ id: 'g-4', away: 'DAL', home: 'CIN', kickoff: '2026-09-07T13:25:00.000Z', completed: true }),
    makeGame({ id: 'g-5', away: 'BAL', home: 'ARI', kickoff: '2026-09-07T13:25:00.000Z', completed: true }),
    // Starter 105 (SF) plays later on Monday night while every trailing opponent starter is Final.
    makeGame({ id: 'g-6', away: 'SF', home: 'PHI', kickoff: '2026-09-08T00:15:00.000Z', completed: false, awayScore: '0', homeScore: '0' }),
  ];

  await page.route('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard*', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ events: url.searchParams.get('week') === '1' ? weekGames : [] }),
    });
  });
  await page.route('**/api/statistics/scores/espn-week**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ phase: 'regular', scoreboard: { events: url.searchParams.get('week') === '1' ? weekGames : [] } }),
    });
  });

  const liveMatchups = [
    {
      roster_id: 1,
      matchup_id: 1,
      starters: ['101', '102', '103', '104', '105'],
      players: ['101', '102', '103', '104', '105', '106'],
      players_points: { 101: 45, 102: 38, 103: 24, 104: 31, 105: 0, 106: 5.7 },
      points: 138,
    },
    {
      roster_id: 2,
      matchup_id: 1,
      starters: ['202', '201', '204', '203', '205'],
      players: ['201', '202', '203', '204', '205', '206'],
      players_points: { 202: 18, 201: 22, 204: 16, 203: 19, 205: 14, 206: 6.2 },
      points: 89,
    },
    ...matchupsForWeek(1).filter((row) => row.roster_id === 3),
  ];

  await page.route(sleeperMatchupsUrl(1), async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(liveMatchups),
    });
  });
  await page.route(`https://api.sleeper.app/v1/stats/nfl/regular/${TEST_SEASON}/1`, async (route) => {
    const stats = { ...weeklyStatsForWeek(1) };
    delete stats['105'];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stats) });
  });

  await page.goto('/fantasy/matchups?week=1');
  await dismissWhatsNew(page);

  const winProb = page.getByTestId('matchup-win-probability');
  await expect(winProb).toBeVisible();
  await expect(winProb).toContainText('>99%');
  await expect(winProb).toContainText('<1%');
  await expect(winProb).not.toContainText('100%');
  await expect(winProb).not.toContainText('Final score');
  await expect(winProb).toContainText('Live score');
  await expect(page.locator('.companion-matchup-masthead__outcome')).toHaveCount(0);

  await page.locator('.companion-matchup-masthead__axis').click();
  const preview = page.locator('.matchup-preview-modal');
  await expect(preview).toBeVisible();
  await expect(preview.locator('.matchup-preview__odds')).toContainText('>99%');
  await expect(preview.locator('.matchup-preview__odds')).toContainText('<1%');
  await expect(preview.locator('.matchup-preview__odds')).not.toContainText('100%');
  await expect(preview.locator('.matchup-preview__band')).not.toHaveText('Final');
});

test('Fantasy Matchups rules a matchup 100% won once all starters on both rosters finish', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeDate = Date;
    const fixedNow = new NativeDate('2026-09-08T12:00:00.000Z').getTime();
    class FixedDate extends NativeDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }

      static now() {
        return fixedNow;
      }
    }
    globalThis.Date = FixedDate;
  });

  const makeFinalGame = ({ id, away, home, kickoff, awayScore = '24', homeScore = '17' }) => ({
    id,
    date: kickoff,
    week: { number: 1 },
    competitions: [{
      date: kickoff,
      status: {
        type: { completed: true, state: 'post', name: 'STATUS_FINAL', detail: 'Final' },
      },
      competitors: [
        { homeAway: 'away', team: { abbreviation: away, id: `${id}-a` }, score: awayScore },
        { homeAway: 'home', team: { abbreviation: home, id: `${id}-h` }, score: homeScore },
      ],
    }],
  });

  const weekGames = [
    makeFinalGame({ id: 'g-1', away: 'BUF', home: 'MIA', kickoff: '2026-09-07T10:00:00.000Z' }),
    makeFinalGame({ id: 'g-2', away: 'KC', home: 'LAC', kickoff: '2026-09-07T10:00:00.000Z' }),
    makeFinalGame({ id: 'g-3', away: 'DET', home: 'CHI', kickoff: '2026-09-07T13:25:00.000Z' }),
    makeFinalGame({ id: 'g-4', away: 'DAL', home: 'CIN', kickoff: '2026-09-07T13:25:00.000Z' }),
    makeFinalGame({ id: 'g-5', away: 'BAL', home: 'ARI', kickoff: '2026-09-07T13:25:00.000Z' }),
    makeFinalGame({ id: 'g-6', away: 'SF', home: 'PHI', kickoff: '2026-09-07T13:25:00.000Z', awayScore: '28', homeScore: '20' }),
  ];

  await page.route('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard*', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ events: url.searchParams.get('week') === '1' ? weekGames : [] }),
    });
  });
  await page.route('**/api/statistics/scores/espn-week**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ phase: 'regular', scoreboard: { events: url.searchParams.get('week') === '1' ? weekGames : [] } }),
    });
  });

  const settledMatchups = [
    {
      roster_id: 1,
      matchup_id: 1,
      starters: ['101', '102', '103', '104', '105'],
      players: ['101', '102', '103', '104', '105', '106'],
      players_points: { 101: 45, 102: 38, 103: 24, 104: 31, 105: 17.15, 106: 5.7 },
      points: 155.15,
    },
    {
      roster_id: 2,
      matchup_id: 1,
      starters: ['202', '201', '204', '203', '205'],
      players: ['201', '202', '203', '204', '205', '206'],
      players_points: { 202: 18, 201: 22, 204: 16, 203: 19, 205: 14, 206: 6.2 },
      points: 89,
    },
    ...matchupsForWeek(1).filter((row) => row.roster_id === 3),
  ];

  await page.route(sleeperMatchupsUrl(1), async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(settledMatchups),
    });
  });

  await page.goto('/fantasy/matchups?week=1');
  await dismissWhatsNew(page);

  const winProb = page.getByTestId('matchup-win-probability');
  await expect(winProb).toBeVisible();
  await expect(winProb).toContainText('100%');
  await expect(winProb).toContainText('0%');
  await expect(winProb).toContainText('Final score');
  await expect(page.locator('.companion-matchup-masthead__outcome')).toHaveCount(2);

  await page.locator('.companion-matchup-masthead__axis').click();
  const preview = page.locator('.matchup-preview-modal');
  await expect(preview).toBeVisible();
  await expect(preview.locator('.matchup-preview__odds')).toContainText('100%');
  await expect(preview.locator('.matchup-preview__odds')).toContainText('0%');
  await expect(preview.locator('.matchup-preview__band')).toHaveText('Final');
});

test('Fantasy Matchups desktop controls fill the masthead and always show the bench', async ({ page }) => {
  const desktopViewports = [
    { width: 1280, height: 720 },
    { width: 1440, height: 600 },
    { width: 1440, height: 800 },
    { width: 2560, height: 1440 },
  ];

  for (const viewport of desktopViewports) {
    await page.setViewportSize(viewport);
    await page.goto('/fantasy/matchups?week=1');
    await dismissWhatsNew(page);

    const benchRows = page.locator('.companion-matchup-bench-list .companion-matchup-player-row');
    await expect(page.getByRole('button', { name: 'Select matchup' })).toBeVisible();
    await expect(page.locator('.companion-matchup-controls__rail')).toHaveCount(0);
    // The bench is always on; there is no toggle.
    await expect(page.getByRole('button', { name: /bench players/i })).toHaveCount(0);
    await expect(benchRows.first()).toBeVisible();

    const geometry = await page.evaluate(() => {
      const getRect = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      };

      return {
        masthead: getRect('.companion-matchup-masthead'),
        week: getRect('.companion-matchup-week-trigger'),
        matchupTrigger: getRect('.companion-matchup-picker-trigger'),
      };
    });
    expect(geometry.masthead).not.toBeNull();
    expect(geometry.week).not.toBeNull();
    expect(geometry.matchupTrigger).not.toBeNull();
    expect(Math.abs(geometry.week.height - geometry.matchupTrigger.height)).toBeLessThanOrEqual(1);
    expect(geometry.matchupTrigger.width).toBeGreaterThan(0);
  }
});

test('Fantasy Matchups mobile keeps only VS in the axis and contains the preview sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/fantasy/matchups?week=1');
  await dismissWhatsNew(page);

  const masthead = page.locator('.companion-matchup-masthead');
  const axis = masthead.locator('.companion-matchup-masthead__axis');
  await expect(axis.locator('.companion-matchup-masthead__axis-label')).toHaveText('VS');
  await expect(axis.locator('.companion-matchup-masthead__axis-icon')).toBeHidden();
  await expect(axis.locator('.companion-matchup-masthead__axis-mode')).toBeHidden();

  await axis.click();
  const preview = page.locator('.matchup-preview-modal');
  await expect(preview).toBeVisible();

  const geometry = await preview.evaluate((element) => {
    const panel = element.getBoundingClientRect();
    const title = element.querySelector('.matchup-preview__title')?.getBoundingClientRect();
    const body = element.querySelector('.matchup-preview__body');
    return {
      panelRight: panel.right,
      titleLeft: title?.left ?? Infinity,
      titleRight: title?.right ?? -Infinity,
      bodyOverflow: body ? body.scrollWidth - body.clientWidth : Infinity,
    };
  });

  expect(geometry.panelRight).toBeLessThanOrEqual(390 + 1);
  expect(geometry.titleLeft).toBeGreaterThanOrEqual(-1);
  expect(geometry.titleRight).toBeLessThanOrEqual(390 + 1);
  expect(geometry.bodyOverflow).toBeLessThanOrEqual(1);
});

test('Matchup preview only pulls down on a fresh swipe from the top', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Uses mobile browser touch input');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://api.sleeper.com/stats/nfl/**', (route) => {
    const week = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    return route.fulfill({ json: weeklyStatsForWeek(week) });
  });
  await page.route('https://site.api.espn.com/**/scoreboard*', (route) => route.abort());
  await page.route('**/api/statistics/scores/espn-week*', route => route.fulfill({ json: { scoreboard: { events: [] } } }));
  await page.goto('/fantasy/matchups?week=1');
  await page.locator('.companion-matchup-masthead .companion-matchup-masthead__axis').tap();

  const sheet = page.locator('.matchup-preview-modal');
  const body = sheet.locator('.matchup-preview__body');
  await expect(body).toBeVisible();
  const position = () => sheet.evaluate(element => new DOMMatrixReadOnly(getComputedStyle(element).transform).m42);
  await expect.poll(position).toBe(0);
  const bodyBox = await body.boundingBox();
  const x = Math.round(bodyBox.x + bodyBox.width / 2);
  const y = Math.round(bodyBox.y + 150);
  const client = await page.context().newCDPSession(page);
  const start = (startY) => client.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x, y: startY }],
  });
  const move = async (from, to) => {
    for (let step = 1; step <= 12; step += 1) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x, y: Math.round(from + (to - from) * step / 12) }],
      });
    }
  };
  const end = () => client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const scrollTop = () => body.evaluate(element => element.scrollTop);

  // Start inside the content so the first swipe crosses the top.
  await body.evaluate(element => { element.scrollTop = 100; });
  await expect.poll(scrollTop).toBe(100);
  await start(y);
  await move(y, y + 270);
  await expect.poll(scrollTop).toBe(0);
  expect(await position()).toBe(0);
  await end();
  await expect(sheet).toBeVisible();

  await start(y);
  await move(y, y + 140);
  await expect.poll(position).toBeGreaterThan(80);
  await end();
  await expect(sheet).toBeHidden();
});

test('Fantasy Matchups picker selects a whole matchup', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/fantasy/matchups?week=1');

  const selectMatchup = page.getByRole('button', { name: 'Select matchup' });
  await selectMatchup.click();

  const thirdMatchup = page.getByRole('button', { name: /Select matchup: Third Team bye/ });
  await expect(thirdMatchup).toBeVisible();
  await thirdMatchup.evaluate((button) => button.click());

  await expect(page).toHaveURL(/\/fantasy\/matchups\?week=1&team=3$/);
  await expect(selectMatchup).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByText('Week 1 Bye', { exact: true })).toBeVisible();
});

test('Fantasy Matchups keeps D/ST projections in the row metric track', async ({ page }) => {
  const base = responsiveFixtureOverrides();
  const dstLeague = {
    ...base.league,
    roster_positions: [
      ...base.league.roster_positions.slice(0, -3),
      'DEF',
      'BN',
      'BN',
      'BN',
    ],
  };
  const dstPlayers = {
    ...base.players,
    'dst-mine': {
      ...base.players[101],
      player_id: 'dst-mine',
      first_name: 'Washington',
      last_name: 'Commanders',
      full_name: 'Washington Commanders',
      position: 'DEF',
      fantasy_positions: ['DEF'],
      team: 'WAS',
    },
    'dst-opponent': {
      ...base.players[202],
      player_id: 'dst-opponent',
      first_name: 'Cincinnati',
      last_name: 'Bengals',
      full_name: 'Cincinnati Bengals',
      position: 'DEF',
      fantasy_positions: ['DEF'],
      team: 'CIN',
    },
  };
  const dstRosters = base.rosters.map((roster) => {
    if (roster.roster_id === 1) return { ...roster, players: [...roster.players, 'dst-mine'] };
    if (roster.roster_id === 2) return { ...roster, players: [...roster.players, 'dst-opponent'] };
    return roster;
  });
  const dstMatchupsForWeek = (week) => matchupsForWeek(week).map((matchup) => {
    if (matchup.roster_id === 1) {
      return {
        ...matchup,
        starters: [...matchup.starters, 'dst-mine'],
        players: [...matchup.players, 'dst-mine'],
        players_points: { ...matchup.players_points, 'dst-mine': 0 },
      };
    }
    if (matchup.roster_id === 2) {
      return {
        ...matchup,
        starters: [...matchup.starters, 'dst-opponent'],
        players: [...matchup.players, 'dst-opponent'],
        players_points: { ...matchup.players_points, 'dst-opponent': 0 },
      };
    }
    return matchup;
  });
  const dstState = {
    ...base.persistedSleeperState,
    league: dstLeague,
    leagues: [dstLeague],
    rosters: dstRosters,
    scoringSettings: { ...base.persistedSleeperState.scoringSettings, ...dstLeague.scoring_settings },
  };

  await page.unroute('https://api.sleeper.app/v1/**');
  await installTradeFixtures(page, {
    ...base,
    league: dstLeague,
    players: dstPlayers,
    rosters: dstRosters,
    persistedSleeperState: dstState,
    matchupsForWeek: dstMatchupsForWeek,
  });
  await page.route('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard*', async (route) => {
    const url = new URL(route.request().url());
    const week = Number(url.searchParams.get('week'));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        events: week === 1 ? [
          {
            id: 'dst-was-phi',
            date: '2099-09-10T17:00:00Z',
            competitions: [{
              status: { type: { completed: false } },
              competitors: [
                { homeAway: 'home', team: { abbreviation: 'PHI', id: '21' } },
                { homeAway: 'away', team: { abbreviation: 'WAS', id: '28' } },
              ],
            }],
          },
          {
            id: 'dst-tb-cin',
            date: '2099-09-11T17:00:00Z',
            competitions: [{
              status: { type: { completed: false } },
              competitors: [
                { homeAway: 'home', team: { abbreviation: 'CIN', id: '4' } },
                { homeAway: 'away', team: { abbreviation: 'TB', id: '27' } },
              ],
            }],
          },
        ] : [],
      }),
    });
  });
  await page.route('**/api/fantasy/projections*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        season: Number(TEST_SEASON),
        week: 1,
        data: [
          { id: 1, team: { abbreviation: 'WAS' }, position: 'DST', stats: { defensive_sacks: 2, points_allowed: 17, yards_allowed: 300 } },
          { id: 2, team: { abbreviation: 'CIN' }, position: 'DST', stats: { defensive_sacks: 3, points_allowed: 14, yards_allowed: 280 } },
        ],
        source: { provider: 'balldontlie', providerLabel: 'BALLDONTLIE', dataset: 'fantasy-projections' },
      }),
    });
  });
  await page.route(sleeperMatchupsUrl(1), async (route) => {
    const pregameMatchups = dstMatchupsForWeek(1).map((matchup) => ({
      ...matchup,
      players_points: Object.fromEntries(Object.keys(matchup.players_points ?? {}).map((id) => [id, 0])),
      points: 0,
    }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(pregameMatchups) });
  });
  await page.route(`https://api.sleeper.app/v1/stats/nfl/regular/${TEST_SEASON}/1`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/fantasy/matchups?week=1');

  const dstRows = page.locator('.companion-matchup-player-row.is-team-defense');
  await expect(dstRows).toHaveCount(2);
  await expect(dstRows.locator('.companion-matchup-player-metric--projection')).toHaveCount(2);
  await expect(dstRows.nth(0).locator('.companion-player-row__identity-label')).toHaveText('Washington Commanders');
  // The position rides beside the name; a finished game shows its result
  // between the team and the opponent.
  await expect(dstRows.nth(0).locator('.companion-player-row__identity .companion-player-row__position--inline')).toHaveText('DEF');
  await expect(dstRows.nth(0).locator('.companion-player-row__meta')).toContainText(/^WAS (?:[WLT] \d+-\d+ )?@ PHI/);
  await expect(dstRows.nth(1).locator('.companion-player-row__identity-label')).toHaveText('Cincinnati Bengals');
  await expect(dstRows.nth(1).locator('.companion-player-row__meta')).toContainText(/^CIN (?:[WLT] \d+-\d+ )?v\. TB/);

  const geometry = await dstRows.evaluateAll((rows) => rows.map((row) => {
    const rowRect = row.getBoundingClientRect();
    const bodyRect = row.querySelector('.companion-player-row__body')?.getBoundingClientRect();
    const identityRect = row.querySelector('.companion-player-row__identity')?.getBoundingClientRect();
    const metaRect = row.querySelector('.companion-player-row__meta')?.getBoundingClientRect();
    const columnsRect = row.querySelector('.companion-player-row__columns')?.getBoundingClientRect();
    return {
      height: rowRect.height,
      renderedTeamLogoCount: row.querySelectorAll('.companion-player-row__team-logo').length,
      avatarCount: row.querySelectorAll('.companion-player-row__avatar').length,
      metricStartsAfterIdentity: Boolean(bodyRect && columnsRect && columnsRect.left >= bodyRect.right - 1),
      metricWithinRow: Boolean(columnsRect && columnsRect.top >= rowRect.top - 1 && columnsRect.bottom <= rowRect.bottom + 1),
      identityAboveMeta: Boolean(identityRect && metaRect && identityRect.bottom <= metaRect.top + 1),
    };
  }));

  expect(geometry).toEqual([
    {
      height: expect.any(Number),
      renderedTeamLogoCount: 0,
      avatarCount: 1,
      metricStartsAfterIdentity: true,
      metricWithinRow: true,
      identityAboveMeta: true,
    },
    {
      height: expect.any(Number),
      renderedTeamLogoCount: 0,
      avatarCount: 1,
      metricStartsAfterIdentity: true,
      metricWithinRow: true,
      identityAboveMeta: true,
    },
  ]);
  // Three lines (name, game, stat line or kickoff) in a 78px card.
  geometry.forEach((row) => expect(row.height).toBeLessThanOrEqual(80));
});

test('Fantasy Matchups shows a started player actual score above the projection', async ({ page }) => {
  // The score tone only shows while the game is live, so pin the clock an hour
  // into the Week 1 BUF kickoff and keep schedule results off the real season.
  await page.clock.setFixedTime(new Date('2026-09-13T18:00:00.000Z'));
  await page.route('https://site.api.espn.com/**/scoreboard*', (route) => route.abort());
  await page.route('**/api/statistics/scores/espn-week**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ phase: 'regular', scoreboard: { events: [] } }),
  }));
  const fixturePlayers = responsiveFixtureOverrides().players;
  const player = fixturePlayers[101];
  await page.route('**/api/fantasy/projections*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        season: Number(TEST_SEASON),
        week: 1,
        data: [{
          id: 1,
          season: Number(TEST_SEASON),
          week: 1,
          player: {
            first_name: player.first_name,
            last_name: player.last_name,
            position_abbreviation: player.position,
          },
          team: { abbreviation: player.team },
          position: player.position,
          stats: { passing_yards: 200, passing_touchdowns: 1 },
        }],
        source: { provider: 'balldontlie', providerLabel: 'BALLDONTLIE', dataset: 'fantasy-projections' },
      }),
    });
  });
  const startedMatchups = matchupsForWeek(1).map((matchup) => ({
    ...matchup,
    players_points: Object.fromEntries(Object.keys(matchup.players_points ?? {}).map((id) => [
      id,
      id === '101' ? 8 : id === '102' ? 1 : 0,
    ])),
    points: matchup.roster_id === 1 ? 9 : 0,
  }));
  await page.route(sleeperMatchupsUrl(1), async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(startedMatchups),
    });
  });
  await page.route(`https://api.sleeper.app/v1/stats/nfl/regular/${TEST_SEASON}/1`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(Object.fromEntries(
        Object.keys(fixturePlayers).map((id) => [id, { week: 1, gp: 1 }]),
      )),
    });
  });

  await page.goto('/fantasy/matchups?week=1');

  const firstRow = page.locator('.companion-matchup-player-row').first();
  await expect(firstRow.locator('.companion-player-row__metric-label').filter({ hasText: /pts|proj/i })).toHaveCount(0);
  await expect(firstRow.locator('.companion-matchup-player-metric--actual')).toHaveCount(1);
  await expect(firstRow.locator('.companion-matchup-player-metric--projection')).toHaveCount(1);
  await expect(firstRow.locator('.companion-matchup-player-metric--actual .companion-player-row__metric-value')).toHaveText('8.00');
  await expect(firstRow.locator('.companion-player-row__metric.is-positive')).toBeVisible();
  await expect(firstRow.locator('.companion-matchup-player-performance-delta')).toHaveCount(0);
  await expect(firstRow.locator('.companion-matchup-player-metrics .companion-player-row__metric').nth(0)).toHaveClass(/companion-matchup-player-metric--actual/);
  await expect(firstRow.locator('.companion-matchup-player-metrics .companion-player-row__metric').nth(1)).toHaveClass(/companion-matchup-player-metric--projection/);
  const metricGeometry = await firstRow.evaluate((row) => {
    const metrics = [...row.querySelectorAll('.companion-matchup-player-metrics .companion-player-row__metric')];
    const rowRect = row.getBoundingClientRect();
    return {
      actualBottom: metrics[0]?.getBoundingClientRect().bottom ?? Infinity,
      projectionTop: metrics[1]?.getBoundingClientRect().top ?? -Infinity,
      projectionBottom: metrics[1]?.getBoundingClientRect().bottom ?? Infinity,
      actualFontSize: Number.parseFloat(getComputedStyle(metrics[0]?.querySelector('.companion-player-row__metric-value')).fontSize),
      projectionFontSize: Number.parseFloat(getComputedStyle(metrics[1]?.querySelector('.companion-player-row__metric-value')).fontSize),
      rowBottom: rowRect.bottom,
    };
  });
  expect(metricGeometry.actualBottom).toBeLessThanOrEqual(metricGeometry.projectionTop + 1);
  expect(metricGeometry.projectionBottom).toBeLessThanOrEqual(metricGeometry.rowBottom + 1);
  expect(metricGeometry.actualFontSize - metricGeometry.projectionFontSize).toBeGreaterThanOrEqual(3);
});

test('Fantasy Matchups keeps a finished player score neutral without a differential', async ({ page }) => {
  const fixturePlayers = responsiveFixtureOverrides().players;
  const player = fixturePlayers[101];
  await page.route('**/api/fantasy/projections*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        season: Number(TEST_SEASON),
        week: 1,
        data: [{
          id: 1,
          season: Number(TEST_SEASON),
          week: 1,
          player: {
            first_name: player.first_name,
            last_name: player.last_name,
            position_abbreviation: player.position,
          },
          team: { abbreviation: player.team },
          position: player.position,
          stats: { passing_yards: 200, passing_touchdowns: 1 },
        }],
        source: { provider: 'balldontlie', providerLabel: 'BALLDONTLIE', dataset: 'fantasy-projections' },
      }),
    });
  });
  await page.route('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard*', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        events: url.searchParams.get('week') === '1' ? [{
          id: 'finished-buf-mia',
          date: '2026-09-07T10:00:00.000Z',
          competitions: [{
            status: { type: { completed: true, state: 'post', name: 'STATUS_FINAL' } },
            competitors: [
              { homeAway: 'away', team: { abbreviation: 'BUF', id: '2' }, score: '24' },
              { homeAway: 'home', team: { abbreviation: 'MIA', id: '20' }, score: '17' },
            ],
          }],
        }] : [],
      }),
    });
  });

  await page.goto('/fantasy/matchups?week=1');

  const firstRow = page.locator('.companion-matchup-player-row').first();
  await expect(firstRow.locator('.companion-matchup-player-metric--actual .companion-player-row__metric-value')).toHaveText('21.40');
  await expect(firstRow.locator('.companion-matchup-player-metric--projection')).toHaveCount(1);
  await expect(firstRow.locator('.companion-matchup-player-performance-delta')).toHaveCount(0);
  await expect.poll(
    () => firstRow.locator('.companion-matchup-player-metric--actual.is-positive, .companion-matchup-player-metric--actual.is-negative').count(),
  ).toBe(0);

  const metricGeometry = await firstRow.evaluate((row) => {
    const metrics = [...row.querySelectorAll('.companion-matchup-player-metrics .companion-player-row__metric')];
    return {
      actualFontSize: Number.parseFloat(getComputedStyle(metrics[0]?.querySelector('.companion-player-row__metric-value')).fontSize),
      projectionFontSize: Number.parseFloat(getComputedStyle(metrics[1]?.querySelector('.companion-player-row__metric-value')).fontSize),
    };
  });
  expect(metricGeometry.actualFontSize - metricGeometry.projectionFontSize).toBeGreaterThanOrEqual(3);
});

test('Matchup week picker opens as a shared mobile selection sheet', async ({ page }) => {
  const viewport = { width: 390, height: 844 };
  await page.setViewportSize(viewport);
  await page.goto('/fantasy/matchups');

  await page.locator('.companion-matchup-week-trigger').click();
  const sheet = page.locator('.modal-overlay--mobile-sheet .matchup-week-picker-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.matchup-week-picker-option.is-active')).toHaveCount(1);
  await expect(sheet.getByRole('button', { name: /Week 6/i })).toBeVisible();

  await expectMobileSheetFillsBottom(sheet, viewport);
});

test('player statistics back button returns to the originating Fantasy view', async ({ page, isMobile }) => {
  await page.goto('/fantasy/rosters');
  await dismissWhatsNew(page);

  await page.getByRole('button', { name: 'Open Christopher Pocket Commander-Supercalifragilistic', exact: true }).click();
  // Phones preview the player in a sheet first.
  if (isMobile) await page.getByRole('button', { name: 'Open Full Statistics', exact: true }).click();
  await expect(page).toHaveURL(/\/statistics\/player\/1001\/christopher-pocket-commander-supercalifragilistic/);

  const backButton = page.getByRole('button', { name: 'Rosters', exact: true });
  await expect(backButton).toBeVisible();
  await backButton.click();

  await expect(page).toHaveURL(/\/fantasy\/rosters/);
  await expect(page.getByRole('button', { name: 'Open Christopher Pocket Commander-Supercalifragilistic', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Choose a league', exact: true })).toHaveCount(0);
});

async function expectMobileSheetFillsBottom(sheet, viewport) {
  const geometry = await sheet.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
    };
  });

  expect(geometry.left, 'mobile sheet should start at the viewport left edge').toBeLessThanOrEqual(1);
  expect(geometry.right, 'mobile sheet should reach the viewport right edge').toBeGreaterThanOrEqual(viewport.width - 1);
  expect(geometry.bottom, 'mobile sheet should sit on the viewport bottom edge').toBeGreaterThanOrEqual(viewport.height - 1);
  expect(geometry.width, 'mobile sheet should use the available mobile width').toBeGreaterThanOrEqual(viewport.width - 1);
}

async function expectNoDocumentOverflow(page, route) {
  const overflow = await page.evaluate(() => Math.max(
    document.documentElement.scrollWidth - document.documentElement.clientWidth,
    document.body.scrollWidth - document.body.clientWidth,
  ));
  expect(overflow, `${route} has document-level horizontal overflow`).toBeLessThanOrEqual(1);
}

async function expectNoContentAreaHorizontalOverflow(page, route) {
  const overflow = await page.evaluate(() => {
    const contentArea = document.querySelector('.content-area');
    return contentArea ? contentArea.scrollWidth - contentArea.clientWidth : 0;
  });
  expect(overflow, `${route} has main content horizontal overflow`).toBeLessThanOrEqual(1);
}

async function expectCompanionIdentityFits(page, route) {
  const offenders = await page.evaluate(() => (
    [...document.querySelectorAll('.companion-player-row__identity-label')]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      })
      .map((element) => {
        const style = getComputedStyle(element);
        const row = element.closest('.companion-player-row');
        const rowRect = row?.getBoundingClientRect();
        const rect = element.getBoundingClientRect();
        return {
          text: element.textContent?.trim(),
          textOverflow: style.textOverflow,
          whiteSpace: style.whiteSpace,
          // A one-line name may ellipsize when the full name is still available:
          // Rosters keep it in the title, Matchups (no native title, which would
          // cover the desktop hover card) in the row's accessible name.
          intentionalEllipsis: Boolean(
            (row?.matches('.companion-roster-player-row') && row.getAttribute('title')?.includes(element.textContent?.trim()))
            || (row?.matches('.companion-matchup-player-row') && row.getAttribute('aria-label')?.includes(element.textContent?.trim())),
          ),
          clippedByRow: rowRect
            ? rect.left < rowRect.left - 1 || rect.right > rowRect.right + 1
            : false,
        };
      })
      .filter((item) => (
        item.text
        && (item.clippedByRow || (!item.intentionalEllipsis && (item.textOverflow === 'ellipsis' || item.whiteSpace === 'nowrap')))
      ))
  ));

  expect(offenders, `${route} has clipped or ellipsized Companion identity text`).toEqual([]);
}

async function expectNoMatchupRowCrowding(page, route) {
  const offenders = await page.evaluate(() => (
    [...document.querySelectorAll('.companion-matchup-player-row')]
      .filter((row) => {
        const rect = row.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      })
      .map((row) => {
        const rowRect = row.getBoundingClientRect();
        const body = row.querySelector('.companion-player-row__body');
        const columns = row.querySelector('.companion-player-row__columns');
        const identity = row.querySelector('.companion-player-row__identity');
        const score = row.querySelector('.companion-player-row__metric-value');
        const bodyRect = body?.getBoundingClientRect();
        const columnsRect = columns?.getBoundingClientRect();
        const identityFont = identity ? Number.parseFloat(getComputedStyle(identity).fontSize) : null;
        const scoreFont = score ? Number.parseFloat(getComputedStyle(score).fontSize) : null;

        return {
          text: identity?.textContent?.trim(),
          bodyOverlapsScore: bodyRect && columnsRect ? bodyRect.right > columnsRect.left + 1 : false,
          scoreExitsRow: columnsRect ? columnsRect.right > rowRect.right + 1 : false,
          scoreTooDominant: Number.isFinite(identityFont) && Number.isFinite(scoreFont)
            ? scoreFont > identityFont + 3
            : false,
        };
      })
      .filter((item) => item.bodyOverlapsScore || item.scoreExitsRow || item.scoreTooDominant)
  ));

  expect(offenders, `${route} has Matchup rows where the score crowds or dominates identity`).toEqual([]);
}

async function expectRightCueCoversScrollableEdge(page, railSelector, cueSelector) {
  const geometry = await page.evaluate(({ railSelector: rail, cueSelector: cue }) => {
    const railElement = document.querySelector(rail);
    const cueElement = document.querySelector(cue);
    const railRect = railElement?.getBoundingClientRect();
    const cueRect = cueElement?.getBoundingClientRect();
    return railRect && cueRect
      ? { railRight: railRect.right, cueRight: cueRect.right, cueWidth: cueRect.width }
      : null;
  }, { railSelector, cueSelector });

  expect(geometry, 'scroll cue geometry should be measurable').not.toBeNull();
  expect(geometry.cueRight, 'right cue should cover the rail bleed edge').toBeGreaterThanOrEqual(geometry.railRight - 1);
  expect(geometry.cueWidth, 'right cue should be wide enough to mask tab text behind it').toBeGreaterThanOrEqual(54);
}

async function dismissWhatsNew(page) {
  const dismissButton = page.getByRole('button', { name: 'Dismiss' });
  const visible = await dismissButton.waitFor({ state: 'visible', timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  if (!visible) return;
  await dismissButton.click();
  await expect(dismissButton).toHaveCount(0);
}

function responsiveFixtureOverrides() {
  const responsiveLeague = {
    ...league,
    name: 'GridShift Extremely Long Responsive Test League',
    roster_positions: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'IDP_FLEX', 'K', 'BN', 'BN', 'BN'],
    settings: {
      ...league.settings,
      draft_rounds: 8,
      // Current-season progress must not limit the picker to completed weeks.
      last_scored_leg: 1,
    },
  };
  const previewLeague = {
    ...responsiveLeague,
    league_id: 'league-half-ppr-preview',
    name: 'GridShift Half PPR Preview League',
    scoring_settings: {
      ...responsiveLeague.scoring_settings,
      rec: 0.5,
      pass_td: 6,
    },
  };
  const responsiveUsers = [
    ...leagueUsers,
    ...Array.from({ length: 7 }, (_, index) => ({
      user_id: `responsive-user-${index + 1}`,
      display_name: `Manager With A Very Long Team Name ${index + 1}`,
      username: `responsive_${index + 1}`,
      metadata: { team_name: `Long Form Franchise Name ${index + 1}` },
      avatar: null,
    })),
  ];
  const responsiveRosters = [
    ...rosters.map((roster) => (
      roster.roster_id === 1
        ? { ...roster, keepers: [101, '103'] }
        : roster
    )),
    ...responsiveUsers.slice(3).map((user, index) => ({
      roster_id: index + 4,
      owner_id: user.user_id,
      players: [],
      reserve: [],
      settings: { wins: 1, losses: 5, ties: 0, fpts: 500 + index * 12, fpts_decimal: 0 },
    })),
  ];
  const responsivePlayers = {
    ...players,
    101: renamePlayer(players[101], 'Christopher Pocket Commander-Supercalifragilistic'),
    102: renamePlayer(players[102], 'Jonathan Volume Runner The Third'),
    103: renamePlayer(players[103], 'Amon-Ra Saint Brown Extended Test'),
    104: renamePlayer(players[104], 'Target Magnet With A Long Surname'),
    201: renamePlayer(players[201], 'Saquon Ultra Compact Row Stressor'),
    203: renamePlayer(players[203], 'Partner Receiver Double-Barrel Name'),
    301: renamePlayer(players[301], 'Third Runner Long Identity Label'),
  };
  const responsiveLeaguesBySeason = {
    ...leaguesBySeason,
    [TEST_SEASON]: [responsiveLeague, previewLeague],
  };
  const responsiveState = {
    ...persistedSleeperState(),
    league: responsiveLeague,
    leagues: [responsiveLeague, previewLeague],
    rosters: responsiveRosters,
    leagueUsers: responsiveUsers,
    leaguesBySeason: responsiveLeaguesBySeason,
  };
  const responsiveTradedPicks = [
    ...tradedPicks,
    ...responsiveRosters.flatMap((roster) => (
      [1, 2, 3, 4, 5, 6, 7, 8].map((round) => ({
        season: String(Number(TEST_SEASON) + 1 + (round % 3)),
        round,
        roster_id: roster.roster_id,
        owner_id: ((roster.roster_id + round) % responsiveRosters.length) + 1,
      }))
    )),
  ];
  const responsiveDrafts = drafts.map((draft) => ({
    ...draft,
    draft_order: {
      'user-third': 1,
      'user-me': 2,
      'user-partner': 3,
      ...Object.fromEntries(responsiveUsers.slice(3).map((user, index) => [user.user_id, index + 4])),
    },
  }));

  return {
    drafts: responsiveDrafts,
    league: responsiveLeague,
    leagueUsers: responsiveUsers,
    leaguesBySeason: responsiveLeaguesBySeason,
    persistedSleeperState: responsiveState,
    players: responsivePlayers,
    rosters: responsiveRosters,
    tradedPicks: responsiveTradedPicks,
  };
}

function renamePlayer(player, fullName) {
  const [first_name, ...lastParts] = fullName.split(' ');
  return {
    ...player,
    first_name,
    last_name: lastParts.join(' '),
    full_name: fullName,
  };
}

test('Rankings leaves unavailable players and backup quarterbacks without a weekly projection', async ({ page }) => {
  const projectionPlayers = {
    ...players,
    101: {
      ...players[101],
      first_name: 'Drew',
      last_name: 'Lock',
      full_name: 'Drew Lock',
      depth_chart_order: 2,
    },
    103: {
      ...players[103],
      first_name: 'Edgerrin',
      last_name: 'Cooper',
      full_name: 'Edgerrin Cooper',
      injury_status: 'Out',
      injury_body_part: 'Achilles',
    },
    202: {
      ...players[202],
      first_name: 'Case',
      last_name: 'Keenum',
      full_name: 'Case Keenum',
      depth_chart_order: 3,
    },
  };
  await page.route('https://api.sleeper.app/v1/players/nfl', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(projectionPlayers),
    });
  });
  await page.goto('/fantasy/rankings');
  await dismissWhatsNew(page);

  await page.getByRole('button', { name: 'Open rankings filters' }).click();
  // Phones show the sort options as a pill row; wider screens use a menu.
  const sortPills = page.getByRole('group', { name: 'Rankings sort options' });
  if (await sortPills.isVisible()) {
    await sortPills.getByRole('button', { name: 'Projected', exact: true }).click();
  } else {
    await page.getByRole('button', { name: /Sort rankings by Season Points/ }).click();
    await page.getByRole('listbox', { name: 'Rankings sort options' })
      .getByRole('option', { name: 'Projected Points', exact: true })
      .click();
  }

  const projectionValue = (name) => page.locator('.companion-player-row')
    .filter({ hasText: name })
    .locator('.companion-player-row__metric-value')
    .last();

  await expect(projectionValue('Drew Lock')).toHaveText('—');
  await expect(projectionValue('Case Keenum')).toHaveText('—');
  await expect(projectionValue('Edgerrin Cooper')).toHaveText('—');
  await expect(projectionValue('Third Quarterback')).toHaveText(/^\d+\.\d$/);
});


test('Standings and Rosters keep the design foundation visuals', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gridshift:installedVersion', '9.3.7');
    localStorage.setItem('gridshift:onboardingTour', 'complete');
  });
  await page.goto('/league/standings');
  await expect(page.getByRole('heading', { name: '2026 Standings' })).toBeVisible();
  await expect(page.locator('.gs-table')).toBeVisible();
  await page.goto('/fantasy/rosters');
  const tabs = page.getByRole('tablist', { name: 'Rosters content' });
  await expect(tabs).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Players', exact: true })).toHaveAttribute('aria-controls', 'roster-content-panel-roster');
  await expect(page.getByRole('tabpanel', { name: 'Players', exact: true })).toBeVisible();
  await tabs.getByRole('tab', { name: 'Draft Picks' }).click();
  await expect(tabs.getByRole('tab', { name: 'Draft Picks' })).toHaveAttribute('aria-selected', 'true');
  await tabs.getByRole('tab', { name: 'Players', exact: true }).click();
  await expect(page.locator('.companion-roster-player-row').first()).toBeVisible();
  await page.goto('/fantasy/matchups');
  await expect(page.locator('.companion-matchup-player-row').first()).toBeVisible();
});

for (const width of [320, 390, 430]) {
  test(`Phone rows reserve name space before ellipsis at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem('gridshift:installedVersion', '9.3.7');
      localStorage.setItem('gridshift:onboardingTour', 'complete');
    });
    for (const [route, selector] of [
      ['/fantasy/rosters', '.companion-roster-player-row'],
      ['/fantasy/matchups', '.companion-matchup-player-row'],
    ]) {
      await page.goto(route);
      await expect(page.locator(selector).first()).toBeVisible();
      const rows = await page.locator(selector).evaluateAll((elements) => elements.map((row) => {
        const label = row.querySelector('.companion-player-row__identity-label');
        const body = row.querySelector('.companion-player-row__body');
        const columns = row.querySelector('.companion-player-row__columns');
        const name = label.getBoundingClientRect();
        const facts = columns.getBoundingClientRect();
        const bounds = row.getBoundingClientRect();
        return {
          name: label.textContent.trim(), width: name.width, fits: label.scrollWidth <= label.clientWidth + 1,
          fullName: row.getAttribute('title'), accessibleName: row.getAttribute('aria-label'),
          whitespace: getComputedStyle(label).whiteSpace,
          overlap: body.getBoundingClientRect().right > facts.left + 1,
          metricsInside: facts.right <= bounds.right + 1,
        };
      }));
      for (const row of rows) {
        expect(row.whitespace, row.name).toBe('nowrap');
        const minimum = selector.includes('roster') ? (width === 320 ? 70 : 120) : (width === 320 ? 35 : 60);
        if (!row.fits) expect(row.width, `${route}: ${row.name}`).toBeGreaterThanOrEqual(minimum);
        // Matchups rows carry no native title (it would cover the desktop hover
        // card); the accessible name still holds the full name.
        if (!selector.includes('matchup')) expect(row.fullName).toContain(row.name);
        expect(row.accessibleName).toContain(row.name);
        expect(row.overlap, row.name).toBe(false);
        expect(row.metricsInside, row.name).toBe(true);
      }
      await expectNoDocumentOverflow(page, route);
    }
  });
}

test('Compact Matchups keep the injury hit target and a separate player action', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixtures = responsiveFixtureOverrides();
  await installTradeFixtures(page, {
    ...fixtures,
    installedVersion: '9.3.7',
    players: { ...fixtures.players, 101: { ...fixtures.players[101], injury_status: 'Questionable' } },
  });
  await page.addInitScript(() => localStorage.setItem('gridshift:onboardingTour', 'complete'));
  await page.goto('/fantasy/matchups');
  const link = page.locator('.companion-matchup-injury-link').first();
  await expect(link).toBeVisible();
  const hits = await link.evaluate((button) => {
    const bounds = button.getBoundingClientRect();
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    return [-21, 0, 21].flatMap((dy) => [-21, 0, 21].map((dx) => ({
      dx, dy, hit: document.elementFromPoint(x + dx, y + dy)?.closest('.companion-matchup-injury-link') === button,
    })));
  });
  expect(hits.filter((point) => !point.hit)).toEqual([]);
  const row = link.locator('xpath=ancestor::div[contains(@class,"companion-matchup-player-row")]');
  await expect(row.locator('.companion-player-row__primary-action')).toBeVisible();
  const rect = await link.boundingBox();
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2 - 20);
  await expect(page).toHaveURL(/\/fantasy\/injuries/);
  await page.goto('/fantasy/matchups');
  const primary = page.locator('.companion-matchup-player-row.has-separate-action .companion-player-row__primary-action').first();
  await expect(primary).toBeVisible();
  await primary.click({ position: { x: 4, y: 4 } });
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('Fantasy Rankings exposes and sorts by FG Long, FG %, XP %, and Overall % in kicker leagues', async ({ page }) => {
  const responsiveFixtures = responsiveFixtureOverrides();
  const kickerLeague = {
    ...responsiveFixtures.league,
    scoring_settings: {
      ...responsiveFixtures.league.scoring_settings,
      fgm: 3,
      fgmiss: -1,
      xpm: 1,
      xpmiss: -1,
    },
  };
  const kickerPlayers = {
    ...responsiveFixtures.players,
    k1: {
      player_id: 'k1', first_name: 'Brandon', last_name: 'Aubrey', full_name: 'Brandon Aubrey',
      position: 'K', fantasy_positions: ['K'], team: 'DAL', espn_id: '425001', active: true,
    },
    k2: {
      player_id: 'k2', first_name: 'Chris', last_name: 'Boswell', full_name: 'Chris Boswell',
      position: 'K', fantasy_positions: ['K'], team: 'PIT', espn_id: '425002', active: true,
    },
    k3: {
      player_id: 'k3', first_name: 'Cameron', last_name: 'Dicker', full_name: 'Cameron Dicker',
      position: 'K', fantasy_positions: ['K'], team: 'LAC', espn_id: '425003', active: true,
    },
    k4: {
      player_id: 'k4', first_name: 'Zero FG', last_name: 'Kicker', full_name: 'Zero FG Kicker',
      position: 'K', fantasy_positions: ['K'], team: 'SEA', espn_id: '425004', active: true,
    },
    k5: {
      player_id: 'k5', first_name: 'XP Only', last_name: 'Kicker', full_name: 'XP Only Kicker',
      position: 'K', fantasy_positions: ['K'], team: 'NYG', espn_id: '425005', active: true,
    },
  };
  const kickerRosters = responsiveFixtures.rosters.map((roster) => {
    if (roster.roster_id === 1) return { ...roster, players: [...roster.players, 'k1'] };
    if (roster.roster_id === 2) return { ...roster, players: [...roster.players, 'k2'] };
    return roster;
  });
  const kickerState = {
    ...responsiveFixtures.persistedSleeperState,
    league: kickerLeague,
    leagues: [kickerLeague],
    leaguesBySeason: { [TEST_SEASON]: [kickerLeague] },
    rosters: kickerRosters,
  };

  await page.unroute('https://api.sleeper.app/v1/**');
  await installTradeFixtures(page, {
    ...responsiveFixtures,
    league: kickerLeague,
    leaguesBySeason: kickerState.leaguesBySeason,
    persistedSleeperState: kickerState,
    players: kickerPlayers,
    rosters: kickerRosters,
  });

  const weekKickerStats = {
    1: {
      k1: { gp: 1, fgm: 3, fga: 3, fgm_lng: 65, xpm: 4, xpa: 4 },
      k2: { gp: 1, fgm: 4, fga: 4, fgm_lng: 57, xpm: 2, xpa: 2 },
      k3: { gp: 1, fgm: 2, fga: 2, fgm_lng: 52, xpm: 3, xpa: 3 },
      k4: { gp: 1, fga: 2, fgmiss: 2, fgm_lng: 0, xpm: 2, xpa: 2 },
      k5: { gp: 1, xpm: 3, xpa: 3 },
    },
    2: {
      k1: { gp: 1, fgm: 2, fga: 3, fgmiss: 1, fgm_lng: 51, xpm: 3, xpa: 3 },
      k2: { gp: 1, fgm: 2, fga: 2, fgm_lng: 49, xpm: 2, xpa: 3, xpmiss: 1 },
      k3: { gp: 1, xpm: 1, xpa: 1 },
    },
  };

  await page.route(`https://api.sleeper.com/stats/nfl/${TEST_SEASON}/*?season_type=regular`, async (route) => {
    const week = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    const baseStats = week <= 6 ? weeklyStatsForWeek(week) : {};
    const merged = { ...baseStats, ...(weekKickerStats[week] ?? {}) };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(Object.entries(merged).map(([id, values]) => {
        const player = kickerPlayers[id];
        return {
          player_id: id,
          stats: values,
          team: player?.team,
          opponent: player?.team === 'DAL' ? 'NYG' : 'DAL',
          player: { position: player?.position },
        };
      })),
    });
  });

  await page.goto('/fantasy/rankings');
  await dismissWhatsNew(page);
  await expect(page.locator('.companion-player-row').first()).toBeVisible();

  await page.getByRole('button', { name: /open rankings filters/i }).click();
  await page.getByRole('group', { name: 'Rankings position filter' }).getByRole('button', { name: 'K', exact: true }).click();

  const isMobileLayout = (page.viewportSize()?.width ?? 0) < 1024;
  const selectSort = async ({ menuLabel, pillLabel }) => {
    if (isMobileLayout) {
      await page.getByRole('group', { name: 'Rankings sort options' }).getByRole('button', { name: pillLabel, exact: true }).click();
    } else {
      await page.locator('#fantasy-rankings-filter-panel').getByRole('button', { name: /^Sort rankings by / }).click();
      await page.getByRole('listbox', { name: 'Rankings sort options' })
        .getByRole('option', { name: menuLabel, exact: true })
        .click();
    }
  };

  const getOrderedNames = async () => page.locator('.companion-player-row .companion-player-row__identity-label').allTextContents();
  const rowMetrics = (name) => page.locator('.companion-player-row').filter({ hasText: name });

  // 1. FG Long
  await selectSort({ menuLabel: 'Longest Field Goal', pillLabel: 'FG Long' });
  await expect(page).toHaveURL(/\/fantasy\/rankings\?pos=K&sort=fg_long$/);
  await expect(page.getByRole('group', { name: 'Choose stat sort value' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Rankings sort value mode' })).toHaveCount(0);
  await expect.poll(getOrderedNames).toEqual(['Brandon Aubrey', 'Chris Boswell', 'Cameron Dicker']);
  await expect(rowMetrics('Brandon Aubrey').locator('.companion-player-row__metric-value').last()).toHaveText('65 yd');
  if (isMobileLayout) {
    await expect(rowMetrics('Brandon Aubrey').locator('.companion-player-row__metric-label').last()).toHaveText('5/6');
  } else {
    await expect(rowMetrics('Brandon Aubrey').locator('.companion-player-row__metric-value').first()).toHaveText('5/6');
  }

  // 2. FG %
  await selectSort({ menuLabel: 'Field Goal %', pillLabel: 'FG %' });
  await expect(page).toHaveURL(/\/fantasy\/rankings\?pos=K&sort=fg_pct$/);
  await expect(page.getByRole('group', { name: 'Choose stat sort value' })).toHaveCount(0);
  await expect.poll(getOrderedNames).toEqual(['Chris Boswell', 'Cameron Dicker', 'Brandon Aubrey', 'Zero FG Kicker']);
  await expect(rowMetrics('Chris Boswell').locator('.companion-player-row__metric-value').last()).toHaveText('100%');
  await expect(rowMetrics('Zero FG Kicker').locator('.companion-player-row__metric-value').last()).toHaveText('0%');

  // 3. XP %
  await selectSort({ menuLabel: 'Extra Point %', pillLabel: 'XP %' });
  await expect(page).toHaveURL(/\/fantasy\/rankings\?pos=K&sort=xp_pct$/);
  await expect.poll(getOrderedNames).toEqual(['Brandon Aubrey', 'Cameron Dicker', 'XP Only Kicker', 'Zero FG Kicker', 'Chris Boswell']);
  await expect(rowMetrics('Chris Boswell').locator('.companion-player-row__metric-value').last()).toHaveText('80%');

  // 4. Overall %
  await selectSort({ menuLabel: 'Overall Kick %', pillLabel: 'Overall %' });
  await expect(page).toHaveURL(/\/fantasy\/rankings\?pos=K&sort=overall_pct$/);
  await expect.poll(getOrderedNames).toEqual(['Cameron Dicker', 'XP Only Kicker', 'Brandon Aubrey', 'Chris Boswell', 'Zero FG Kicker']);
  await expect(rowMetrics('Brandon Aubrey').locator('.companion-player-row__metric-value').last()).toHaveText('92.3%');
  if (isMobileLayout) {
    await expect(rowMetrics('Brandon Aubrey').locator('.companion-player-row__metric-label').last()).toHaveText('12/13');
  } else {
    await expect(rowMetrics('Brandon Aubrey').locator('.companion-player-row__metric-value').first()).toHaveText('12/13');
  }
});

test('Fantasy Rankings hides kicker sort filters when the league has no kicker slot', async ({ page }) => {
  const responsiveFixtures = responsiveFixtureOverrides();
  const noKickerLeague = {
    ...responsiveFixtures.league,
    roster_positions: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'BN', 'BN', 'BN'],
  };
  const noKickerState = {
    ...responsiveFixtures.persistedSleeperState,
    league: noKickerLeague,
    leagues: [noKickerLeague],
    leaguesBySeason: { [TEST_SEASON]: [noKickerLeague] },
  };
  await page.unroute('https://api.sleeper.app/v1/**');
  await installTradeFixtures(page, {
    ...responsiveFixtures,
    league: noKickerLeague,
    leaguesBySeason: noKickerState.leaguesBySeason,
    persistedSleeperState: noKickerState,
  });
  await page.route(`https://api.sleeper.com/stats/nfl/${TEST_SEASON}/*?season_type=regular`, async (route) => {
    const week = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    const baseStats = week <= 6 ? weeklyStatsForWeek(week) : {};
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(Object.entries(baseStats).map(([id, values]) => {
        const player = responsiveFixtures.players[id];
        return {
          player_id: id,
          stats: values,
          team: player?.team,
          opponent: 'NYJ',
          player: { position: player?.position },
        };
      })),
    });
  });

  await page.goto('/fantasy/rankings');
  await dismissWhatsNew(page);
  await page.getByRole('button', { name: /open rankings filters/i }).click();

  const isMobileLayout = (page.viewportSize()?.width ?? 0) < 1024;
  if (isMobileLayout) {
    const pills = page.getByRole('group', { name: 'Rankings sort options' });
    await expect(pills.getByRole('button', { name: 'FG Long', exact: true })).toHaveCount(0);
    await expect(pills.getByRole('button', { name: 'FG %', exact: true })).toHaveCount(0);
    await expect(pills.getByRole('button', { name: 'XP %', exact: true })).toHaveCount(0);
    await expect(pills.getByRole('button', { name: 'Overall %', exact: true })).toHaveCount(0);
  } else {
    await page.locator('#fantasy-rankings-filter-panel').getByRole('button', { name: /^Sort rankings by / }).click();
    const listbox = page.getByRole('listbox', { name: 'Rankings sort options' });
    await expect(listbox.getByRole('option', { name: 'Longest Field Goal', exact: true })).toHaveCount(0);
    await expect(listbox.getByRole('option', { name: 'Field Goal %', exact: true })).toHaveCount(0);
    await expect(listbox.getByRole('option', { name: 'Extra Point %', exact: true })).toHaveCount(0);
    await expect(listbox.getByRole('option', { name: 'Overall Kick %', exact: true })).toHaveCount(0);
  }
});
