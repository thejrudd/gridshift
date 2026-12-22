import { expect, test } from '@playwright/test';
import { installTradeFixtures } from './tradeTestHarness.js';
import { playoffFixtureOverrides, playoffRosters, playoffSeeds, playoffUsers } from '../fixtures/playoffFixtures.js';

// 10 teams, two divisions, 14-week regular season, 6-team bracket. Higher
// roster ids score more, so the race settles early and predictably.

// The NFL scoreboard says whether a playoff week's games are all final.
async function mockNflWeek(page, { completed }) {
  await page.route('**/api/statistics/scores/espn-week?*', (route) => route.fulfill({
    json: {
      ok: true,
      phase: 'regular',
      scoreboard: { events: [{ id: '1', competitions: [{ status: { type: { completed } } }] }] },
    },
  }));
}

async function openStandings(page) {
  await page.goto('/league/standings');
  await expect(page.locator('.league-standings-table')).toBeVisible();
}

test('Standings shows no playoff picture until a team clinches or is eliminated', async ({ page }) => {
  await installTradeFixtures(page, playoffFixtureOverrides({ lastScored: 2 }));
  await openStandings(page);
  await expect(page.getByRole('heading', { name: 'Projected bracket' })).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Playoff key' })).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: 'GB' })).toHaveCount(0);
  // The Fantasy tabs have no Playoffs view.
  await page.goto('/fantasy/matchups');
  await expect(page.getByRole('tablist', { name: 'Fantasy views' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Playoffs' })).toHaveCount(0);
});

test('Race adds marks, locks, games behind, and the projected bracket to Standings', async ({ page }) => {
  await installTradeFixtures(page, playoffFixtureOverrides({ lastScored: 12 }));
  await openStandings(page);

  await expect(page.getByRole('heading', { name: 'Projected bracket' })).toBeVisible();
  await expect(page.locator('.league-playoffs-banner')).toContainText(/of 6 seeds locked/);
  // Seeds 1 and 2 hold byes; 3v6 and 4v5 play.
  await expect(page.locator('.league-bracket-matchup.is-bye')).toHaveCount(2);
  await expect(page.locator('[data-bracket-round="1"] .league-bracket-matchup:not(.is-bye)')).toHaveCount(2);
  // The table carries the marks and the games-behind column.
  await expect(page.getByRole('columnheader', { name: 'GB' })).toBeVisible();
  await expect(page.locator('.league-standings-table .league-standing-mark').first()).toBeVisible();
  // The key explains every mark on the page (the touch answer for titles).
  const key = page.getByRole('list', { name: 'Playoff key' });
  await expect(key).toBeVisible();
  await expect(key).toContainText('Eliminated');
});

test('Playoff week shows the Sleeper bracket with live scores', async ({ page }) => {
  await installTradeFixtures(page, playoffFixtureOverrides({ lastScored: 14, nflWeek: 15, bracket: true }));
  await mockNflWeek(page, { completed: false });
  await openStandings(page);
  await expect(page.getByRole('heading', { name: 'Championship bracket' })).toBeVisible();
  const live = page.locator('.league-bracket-matchup.is-live');
  await expect(live).toHaveCount(2);
  await expect(live.first().locator('.league-bracket-matchup__status')).toHaveText('Live');
  await expect(live.first().locator('.league-bracket-matchup__score').first()).not.toHaveText('—');
  await expect(page.getByRole('columnheader', { name: 'GB' })).toHaveCount(0);
});

test('A round fills the next round once its NFL games are final', async ({ page }) => {
  await installTradeFixtures(page, playoffFixtureOverrides({ lastScored: 14, nflWeek: 15, bracket: true }));
  await mockNflWeek(page, { completed: true });
  await openStandings(page);
  await expect(page.getByRole('heading', { name: 'Championship bracket' })).toBeVisible();
  // Sleeper has not recorded a winner, but week 15 is final.
  await expect(page.locator('.league-bracket-matchup.is-live')).toHaveCount(0);
  const semifinals = page.locator('[data-bracket-round="2"] .league-bracket-matchup');
  await expect(semifinals).toHaveCount(2);
  await expect(semifinals.filter({ hasText: 'Awaiting result' })).toHaveCount(0);
  await expect(page.locator('[data-bracket-round="3"] .league-bracket-matchup')).toContainText('Awaiting result');
});

test('Standings freeze at the end of the regular season and move below the bracket', async ({ page }) => {
  // Week 15, the first playoff week, is scored.
  await installTradeFixtures(page, playoffFixtureOverrides({ lastScored: 15, nflWeek: 16, bracket: true }));
  await mockNflWeek(page, { completed: false });
  await openStandings(page);
  const bracket = page.getByRole('heading', { name: 'Championship bracket' });
  const regularSeason = page.getByRole('heading', { name: 'Regular season' });
  await expect(bracket).toBeVisible();
  await expect(regularSeason).toBeVisible();
  await expect(page.getByText('Through Week 14')).toBeVisible();
  expect((await bracket.boundingBox()).y).toBeLessThan((await regularSeason.boundingBox()).y);

  // Playoff games add nothing to a record, and the seeds stay as they were.
  const rows = await page.locator('.league-standings-table tr:has(.league-standing-record)').evaluateAll((entries) => entries.map((row) => ({
    seed: Number.parseInt(row.querySelector('.league-seed').textContent, 10),
    team: row.querySelector('.league-standing-team strong').getAttribute('title'),
    games: row.querySelector('.league-standing-record').textContent.split('-').reduce((sum, value) => sum + Number(value), 0),
  })));
  expect(rows.map((row) => row.games)).toEqual(Array(10).fill(14));
  const names = new Map(playoffRosters().map((roster) => [
    roster.roster_id,
    playoffUsers().find((user) => user.user_id === roster.owner_id).metadata.team_name,
  ]));
  expect(rows.sort((left, right) => left.seed - right.seed).map((row) => row.team)).toEqual(playoffSeeds().map((id) => names.get(id)));
});

test('Standings stay above the projected bracket before the playoffs', async ({ page }) => {
  await installTradeFixtures(page, playoffFixtureOverrides({ lastScored: 12 }));
  await openStandings(page);
  const bracket = page.getByRole('heading', { name: 'Projected bracket' });
  await expect(bracket).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Regular season' })).toHaveCount(0);
  expect((await page.locator('.league-standings-table').boundingBox()).y).toBeLessThan((await bracket.boundingBox()).y);
});
