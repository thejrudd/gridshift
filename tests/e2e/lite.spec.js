import { expect, test } from '@playwright/test';

const updatedAt = '2026-10-25T19:42:00Z';
const leagueId = '12345678';

async function expectNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test('loads Lite scores without full-app assets and refreshes on demand', async ({ page }) => {
  const requests = [];
  page.on('request', (request) => requests.push(request));
  const now = new Date(updatedAt);
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now.getTime() + 1000);
  let scoreReads = 0;
  await page.route('**/api/lite/scores*', (route) => {
    scoreReads += 1;
    return route.fulfill({
      json: {
        week: 8,
        updatedAt,
        games: [{
          home: 'Green Bay Packers',
          away: 'Minnesota Vikings',
          homeScore: 20 + scoreReads,
          awayScore: 14,
          state: 'live',
          status: 'Q3',
          detail: '6:08 remaining',
        }],
      },
    });
  });

  await page.goto('/lite/');
  await expect(page.getByText('Green Bay Packers')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.clock.fastForward(5 * 60 * 1000);
  expect(scoreReads).toBe(1);

  const refreshResponse = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/lite/scores',
  );
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await refreshResponse;
  await expect(page.getByText('22', { exact: true })).toBeVisible();
  expect(scoreReads).toBe(2);

  const heavyAssets = requests.filter((request) => {
    const { pathname } = new URL(request.url());
    return ['font', 'image', 'media'].includes(request.resourceType())
      || /^\/src\/(?!lite\/)/.test(pathname)
      || /^\/(?:assets\/)?(?:main|index|vendor|react|app)(?:[-.])[^/]*\.js$/i.test(pathname);
  });
  expect(heavyAssets.map((request) => request.url())).toEqual([]);
});

test('reads scores from the browser when the server has none', async ({ page }) => {
  let direct = 0;
  await page.route('**/api/lite/scores*', (route) => route.fulfill({
    status: 503, json: { error: { code: 'scores_unavailable', message: 'NFL scores are unavailable.' } },
  }));
  await page.route('https://site.api.espn.com/**', (route) => {
    direct += 1;
    return direct > 1 ? route.abort() : route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { week: { number: 17 }, events: [{
        status: { type: { state: 'post', completed: true, shortDetail: 'Final/OT' } },
        competitions: [{ broadcasts: [{ names: ['Prime Video'] }], competitors: [
          { homeAway: 'home', score: '37', team: { abbreviation: 'CIN' } },
          { homeAway: 'away', score: '30', team: { abbreviation: 'BAL' } },
        ] }],
      }] },
    });
  });
  await page.goto('/lite/');
  await expect(page.getByText('CIN', { exact: true })).toBeVisible();
  await expect(page.getByText('37', { exact: true })).toBeVisible();
  await expect(page.getByText('Week 17')).toBeVisible();

  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByText('NFL scores are unavailable.')).toBeVisible();
  await expect(page.getByText('37', { exact: true })).toBeVisible();
});

test('shows public league views with read-only rosters', async ({ page }) => {
  const writes = [];
  page.on('request', (request) => {
    if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.url());
  });
  const team = {
    id: '1',
    name: 'Lake Effect',
    wins: 5,
    losses: 2,
    ties: 0,
    pointsFor: 960.2,
    score: 108.2,
    opponentId: '2',
    players: [{
      id: 'a',
      name: 'Chris Carter',
      position: 'WR',
      slot: 'FLEX',
      points: 12.4,
      detail: '4 REC',
      locked: false,
    }],
  };
  await page.route(`**/api/lite/leagues/${leagueId}**`, (route) => route.fulfill({
    json: {
      name: 'North Shore League',
      week: 8,
      updatedAt,
      teams: [team, { ...team, id: '2', name: 'Harbor Hawks', opponentId: '1', players: [] }],
    },
  }));

  await page.goto(`/lite/?league=${leagueId}&view=rosters`);
  await expect(page.getByText('Chris Carter')).toBeVisible();
  await expect(page.getByRole('button', { name: /swap|save|edit/i })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Lineup', exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  for (const view of ['Matchups', 'Standings']) {
    await page.getByRole('link', { name: view, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]view=${view.toLowerCase()}(?:&|$)`));
    await expect(page.getByText('Harbor Hawks')).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  expect(writes).toEqual([]);
});
