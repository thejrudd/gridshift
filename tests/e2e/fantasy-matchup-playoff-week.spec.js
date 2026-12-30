import { expect, test } from '@playwright/test';
import {
  TEST_SEASON,
  league,
  matchupsForWeek,
  persistedSleeperState,
  players,
} from '../fixtures/tradeFixtures.js';
import { installTradeFixtures } from './tradeTestHarness.js';

// Week 15 has just ended and Week 16, a playoff week, has not started.
const NOW = new Date('2026-12-22T07:30:00Z');
const PENDING_TEXT = 'Opponent details are not available for this week yet.';
const SEMIFINALS = [
  { r: 1, m: 1, t1: 1, t2: 4, w: 1, l: 4 },
  { r: 1, m: 2, t1: 2, t2: 3, w: null, l: null },
];
const UNDECIDED = [...SEMIFINALS, { r: 2, m: 3, t1: 1, t2: null, t2_from: { w: 2 } }];
const DECIDED = [...SEMIFINALS, { r: 2, m: 3, t1: 1, t2: 2 }];
// Roster 1 has a first-round bye: every Week 16 slot is set without it.
const BYE = [{ r: 1, m: 1, t1: 4, t2: 5 }, { r: 2, m: 3, t1: 2, t2: 3 }];

async function openMatchups(page, { path = '/fantasy/matchups', displayWeek, winnersBracket, stateDelayMs = 0, lastScoredLeg = 14, nflState = null }) {
  await page.clock.install({ time: NOW });
  const playoffLeague = {
    ...league,
    settings: { ...league.settings, playoff_week_start: 15, playoff_teams: 4, last_scored_leg: lastScoredLeg },
  };
  const leaguesBySeason = { [TEST_SEASON]: [playoffLeague] };
  await page.addInitScript(() => {
    window.__projectionWrites = 0;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function countWrites(key, value) {
      if (String(key).startsWith('gridshift-matchup-projection-baselines')) window.__projectionWrites += 1;
      return setItem.call(this, key, value);
    };
  });
  await installTradeFixtures(page, {
    persistedSleeperState: { ...persistedSleeperState(), league: playoffLeague, leagues: [playoffLeague], leaguesBySeason },
    league: playoffLeague,
    leaguesBySeason,
    nflState: nflState ?? {
      season: TEST_SEASON, season_type: 'regular', week: 16, leg: 16, display_week: displayWeek, league_season: TEST_SEASON,
    },
    winnersBracket,
    matchupsForWeek: (week) => matchupsForWeek(week).map((row) => (week < 16 ? row : {
      ...row,
      points: 0,
      players_points: Object.fromEntries(row.players.map((id) => [id, 0])),
    })),
  });
  // Published projections make the page record a pregame baseline per player.
  await page.route('https://api.sleeper.com/projections/nfl/**', (route) => route.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    json: Object.values(players).map((player) => ({
      player_id: player.player_id,
      season: TEST_SEASON,
      week: 16,
      season_type: 'regular',
      category: 'proj',
      team: player.team,
      stats: { gp: 1, rec: 4, rec_yd: 50, rush_yd: 30 },
    })),
  }));
  await page.route('https://api.sleeper.com/stats/nfl/**', (route) => route.fulfill({
    headers: { 'access-control-allow-origin': '*' }, json: [],
  }));
  if (stateDelayMs) {
    await page.route('https://api.sleeper.app/v1/state/nfl*', async (route) => {
      await new Promise((resolve) => { setTimeout(resolve, stateDelayMs); });
      await route.fallback();
    });
  }
  await page.goto(path);
}

async function expectProjectionWritesToStop(page) {
  await expect.poll(() => page.evaluate(() => window.__projectionWrites), { timeout: 15000 }).toBeGreaterThan(0);
  await page.waitForTimeout(2000);
  const settled = await page.evaluate(() => window.__projectionWrites);
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.__projectionWrites)).toBe(settled);
}

test('A playoff week with an undecided opponent settles and stays usable', async ({ page }) => {
  await openMatchups(page, { path: '/fantasy/matchups?week=16', displayWeek: 16, winnersBracket: UNDECIDED });
  await expect(page.getByText(PENDING_TEXT)).toBeVisible();
  await expectProjectionWritesToStop(page);
  await page.getByRole('button', { name: /Choose matchup week/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('A playoff bye week settles', async ({ page }) => {
  await openMatchups(page, { path: '/fantasy/matchups?week=16', displayWeek: 16, winnersBracket: BYE });
  await expect(page.getByRole('button', { name: /Week 16 selected/ })).toBeVisible();
  await expectProjectionWritesToStop(page);
});

test('Matchups opens on the finished week while Sleeper still displays it', async ({ page }) => {
  await openMatchups(page, { displayWeek: 15, winnersBracket: DECIDED });
  await expect(page.getByRole('button', { name: /Week 15 selected/ })).toBeVisible();
  await expect(page.getByText(PENDING_TEXT)).toHaveCount(0);
});

test('Matchups stays on the finished week until every playoff opponent is decided', async ({ page }) => {
  await openMatchups(page, { displayWeek: 16, winnersBracket: UNDECIDED });
  await expect(page.getByRole('button', { name: /Week 15 selected/ })).toBeVisible();
  await expect(page.getByText(PENDING_TEXT)).toHaveCount(0);
});

test('Matchups opens the next playoff week once it is decided', async ({ page }) => {
  await openMatchups(page, { displayWeek: 16, winnersBracket: DECIDED });
  await expect(page.getByRole('button', { name: /Week 16 selected/ })).toBeVisible();
});

// The saved league can date from September: nothing reloads it on open.
[1, 16].forEach((lastScoredLeg) => test(`Matchups opens on the last league week during the NFL playoffs, saved after week ${lastScoredLeg}`, async ({ page }) => {
  await openMatchups(page, {
    winnersBracket: DECIDED,
    lastScoredLeg,
    nflState: { season: TEST_SEASON, season_type: 'post', week: 1, leg: 1, display_week: 1, league_season: TEST_SEASON },
  });
  await expect(page.getByRole('button', { name: /Week 16 selected/ })).toBeVisible();
}));

test('Matchups never opens the next week first while Sleeper state is still loading', async ({ page }) => {
  await openMatchups(page, { displayWeek: 15, winnersBracket: DECIDED, stateDelayMs: 1500, lastScoredLeg: 15 });
  await page.waitForTimeout(1000);
  await expect(page.getByRole('button', { name: /Week 16 selected/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Week 15 selected/ })).toBeVisible();
});
