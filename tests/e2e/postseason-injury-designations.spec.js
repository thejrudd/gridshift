import { expect, test } from '@playwright/test';
import { TEST_SEASON, players } from '../fixtures/tradeFixtures.js';
import { installTradeFixtures } from './tradeTestHarness.js';

// Sleeper restarts `week` at 1 in the NFL playoffs, and designations exist only
// for regular-season weeks, so a playoff week must never ask for them.
const OUTSIDE_REGULAR_SEASON = [
  ...[1, 2, 3, 4].map((week) => ({ season_type: 'post', week })),
  { season_type: 'off', week: 0 },
  { season_type: 'off', week: 1 },
];

async function open(page, path, { season_type, week }) {
  const optionalRequests = [];
  await installTradeFixtures(page, {
    nflState: {
      season: TEST_SEASON, league_season: TEST_SEASON, season_type, week, leg: week, display_week: week,
    },
    players: { ...players, 101: { ...players[101], injury_status: 'Out' } },
  });
  await page.route('**/api/fantasy/player-designations**', (route) => {
    optionalRequests.push(route.request().url());
    return route.fulfill({ json: {
      ok: true,
      season: Number(TEST_SEASON),
      week,
      freshness: { stale: false, providerFetchedAt: '2027-01-17T12:00:00Z' },
      data: [{
        season: Number(TEST_SEASON),
        week,
        player: { id: 101, first_name: 'Pocket', last_name: 'Commander', position_abbreviation: 'QB' },
        team: { abbreviation: 'BUF' },
        game_status: 'Questionable',
        injury: 'September ankle',
        practice_reports: [{ date: '2026-09-09', status: 'Limited Participation' }],
      }],
    } });
  });
  await page.route('**/api/fantasy/projections**', (route) => {
    optionalRequests.push(route.request().url());
    return route.fulfill({ status: 503, json: { ok: false } });
  });
  await page.goto(path);
  return optionalRequests;
}

for (const state of OUTSIDE_REGULAR_SEASON) {
  const name = `${state.season_type} week ${state.week}`;

  test(`Fantasy Injuries shows no report in ${name}`, async ({ page }) => {
    const requests = await open(page, '/fantasy/injuries?player=101', state);
    await expect(page.getByText('Injuries returns with the next regular season.')).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1000);
    await expect(page.locator('.fantasy-injuries-source')).toHaveCount(0);
    await expect(page.locator('[data-testid^="fantasy-injury-player-"]')).toHaveCount(0);
    expect(requests).toEqual([]);
  });

  test(`Trade asks for no weekly designations in ${name}`, async ({ page }) => {
    const requests = await open(page, '/trade/agent', state);
    await expect(page.getByTestId('trade-shelf-yours-player-101').filter({ visible: true })).toBeVisible({ timeout: 15000 });
    // The optional load follows the Trade page's own NFL state read.
    await page.waitForTimeout(3000);
    // Trade still values players from Sleeper-only data.
    await expect(page.getByTestId('trade-shelf-yours-player-101').filter({ visible: true })).toContainText(/Pocket Commander\D*[1-9]\d/);
    expect(requests).toEqual([]);
  });
}

test('Regular-season weeks still load designations in Fantasy Injuries', async ({ page }) => {
  const requests = await open(page, '/fantasy/injuries', { season_type: 'regular', week: 7 });
  await expect(page.locator('.fantasy-injuries-practice-status')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.fantasy-injuries-source')).toContainText('Week 7');
  expect(requests.length).toBeGreaterThan(0);
});

test('Regular-season weeks still load designations in Trade', async ({ page }) => {
  const requests = await open(page, '/trade/agent', { season_type: 'regular', week: 7 });
  await expect.poll(() => requests.filter((url) => url.includes('player-designations')).length, { timeout: 15000 })
    .toBeGreaterThan(0);
});
