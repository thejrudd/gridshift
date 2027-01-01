import { expect, test } from '@playwright/test';
import { installTradeFixtures } from './tradeTestHarness.js';
import { playoffFixtureOverrides, playoffRosters, playoffSeeds, playoffUsers } from '../fixtures/playoffFixtures.js';

// 10 teams, two divisions, 14-week regular season, 6-team bracket. Higher
// roster ids score more, so the race settles early and predictably.

// The NFL scoreboard says whether a playoff week's games are all final.
async function mockNflWeek(page, { completed, playing = null }) {
  await page.route('https://site.api.espn.com/**/scoreboard*', (route) => route.abort());
  await page.route('**/api/statistics/scores/espn-week?*', (route) => route.fulfill({
    json: {
      ok: true,
      phase: 'regular',
      scoreboard: {
        events: [{
          id: '1',
          competitions: [{
            status: { type: { completed, state: playing ? 'in' : completed ? 'post' : 'pre' } },
            competitors: (playing ?? []).map((abbreviation) => ({ team: { abbreviation } })),
          }],
        }],
      },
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

// Seed 3 has the Eagles defense; no other roster has a player in the game.
function withEaglesDefense(overrides) {
  return {
    ...overrides,
    matchupsForWeek: (week) => overrides.matchupsForWeek(week)
      .map((row) => ({ ...row, players: row.roster_id === playoffSeeds()[2] ? ['PHI'] : [], starters: [] })),
  };
}

test('A playoff game shows Live only while one of its rosters is playing', async ({ page }) => {
  await installTradeFixtures(page, withEaglesDefense(playoffFixtureOverrides({ lastScored: 14, nflWeek: 15, bracket: true })));
  await mockNflWeek(page, { completed: false, playing: ['PHI', 'WSH'] });
  await openStandings(page);
  await expect(page.getByRole('heading', { name: 'Championship bracket' })).toBeVisible();
  const live = page.locator('.league-bracket-matchup.is-live');
  await expect(live).toHaveCount(1);
  await expect(live.locator('.league-bracket-matchup__status')).toHaveText('Live');
  await expect(live.locator('.league-bracket-matchup__score').first()).not.toHaveText('—');
  await expect(page.getByRole('columnheader', { name: 'GB' })).toHaveCount(0);
});

test('An open playoff week shows scores without Live when no NFL game is on', async ({ page }) => {
  await installTradeFixtures(page, withEaglesDefense(playoffFixtureOverrides({ lastScored: 14, nflWeek: 15, bracket: true })));
  const scoreboard = page.waitForResponse('**/api/statistics/scores/espn-week?*');
  await mockNflWeek(page, { completed: false });
  await openStandings(page);
  await scoreboard;
  await expect(page.locator('.league-bracket-matchup__score').first()).not.toHaveText('—');
  await expect(page.locator('.league-bracket-matchup.is-live')).toHaveCount(0);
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

// 16 teams, 7 playoff teams, re-seeded, consolation bracket. Roster id = seed.
// Sleeper publishes round 2 with no teams and no links to round 1.
function reseedConsolationOverrides() {
  const base = playoffFixtureOverrides({ lastScored: 14, nflWeek: 15 });
  const ids = Array.from({ length: 16 }, (_, index) => index + 1);
  const league = {
    ...base.league,
    total_rosters: 16,
    settings: { ...base.league.settings, playoff_teams: 7, playoff_seed_type: 1, playoff_type: 1, divisions: 0 },
  };
  const leagueUsers = ids.map((id) => ({ ...(base.leagueUsers[id - 1] ?? { user_id: `user-${id}`, display_name: `Manager ${id}`, avatar: null }), metadata: { team_name: `Seed ${id}` } }));
  const rosters = ids.map((id) => {
    const roster = base.rosters[id - 1] ?? { roster_id: id, owner_id: `user-${id}`, players: [], reserve: [] };
    return { ...roster, owner_id: leagueUsers[id - 1].user_id, settings: { ...(roster.settings ?? {}), division: null } };
  });
  const leaguesBySeason = { ...base.leaguesBySeason, [league.season]: [league] };
  const playoffPoints = { 8: 202.39, 15: 141.87, 9: 148.26, 14: 212.31, 10: 180.84, 13: 167.06, 11: 129.83, 12: 125.46 };
  const open = (r, m, extra = {}) => ({ r, m, t1: null, t2: null, w: null, l: null, ...extra });
  const game = (m, t1, t2) => ({ r: 1, m, t1, t2, w: null, l: null });
  return {
    ...base,
    league,
    leagueUsers,
    rosters,
    leaguesBySeason,
    persistedSleeperState: { ...base.persistedSleeperState, league, leagues: [league], rosters, leagueUsers, leaguesBySeason },
    matchupsForWeek: (week) => (week > 15 ? [] : ids.map((id) => ({
      roster_id: id,
      matchup_id: Math.min(id, 17 - id),
      points: week === 15 ? playoffPoints[id] ?? 150 - id : 150 - id,
      starters: [],
      players: [],
    }))),
    winnersBracket: [
      game(1, 4, 5), game(2, 2, 7), game(3, 3, 6), open(2, 4, { t1: 1 }), open(2, 5), open(2, 6),
      open(3, 7, { p: 1, t1_from: { w: 4 }, t2_from: { w: 5 } }), open(3, 8, { p: 3, t1_from: { l: 4 }, t2_from: { l: 5 } }),
      open(3, 9, { p: 5, t1_from: { l: 1 }, t2_from: { w: 6 } }),
    ],
    losersBracket: [
      game(1, 8, 15), game(2, 11, 12), game(3, 10, 13), game(4, 9, 14), open(2, 5), open(2, 6), open(2, 7), open(2, 8),
      open(3, 9, { p: 1, t1_from: { w: 5 }, t2_from: { w: 6 } }), open(3, 10, { p: 3, t1_from: { l: 5 }, t2_from: { l: 6 } }),
      open(3, 11, { p: 5, t1_from: { w: 7 }, t2_from: { w: 8 } }), open(3, 12, { p: 7, t1_from: { l: 7 }, t2_from: { l: 8 } }),
    ],
  };
}

test('A re-seeded consolation bracket fills its next round once the NFL games are final', async ({ page }) => {
  await installTradeFixtures(page, reseedConsolationOverrides());
  await mockNflWeek(page, { completed: true });
  await openStandings(page);
  const bracket = page.locator('.league-bracket-section').filter({ has: page.getByRole('heading', { name: 'Consolation Bracket' }) });
  const cell = (id) => bracket.locator(`[data-bracket-matchup="${id}"]`);
  await expect(bracket.locator('[data-bracket-lane="main"][data-bracket-round="1"]')).toHaveCount(4);
  // Winners 8, 10, 11, and 14 pair best against worst; the losers do the same.
  for (const [id, first, second] of [[5, 8, 14], [6, 10, 11], [7, 9, 15], [8, 12, 13]]) {
    await expect(cell(id)).toContainText(`Seed ${first}`);
    await expect(cell(id)).toContainText(`Seed ${second}`);
  }
  await expect(cell(9)).toContainText('Awaiting result');
});

test('An open page picks up a stat correction after Sleeper scores the week', async ({ page }) => {
  await page.clock.install();
  const base = reseedConsolationOverrides();
  const league = { ...base.league, settings: { ...base.league.settings, last_scored_leg: 15 } };
  const leaguesBySeason = { ...base.leaguesBySeason, [league.season]: [league] };
  let corrected = false;
  await installTradeFixtures(page, {
    ...base,
    league,
    leaguesBySeason,
    persistedSleeperState: { ...base.persistedSleeperState, league, leagues: [league], leaguesBySeason },
    nflState: { ...base.nflState, week: 16, leg: 16, display_week: 16 },
    matchupsForWeek: (week) => base.matchupsForWeek(week).map((row) => (
      corrected && week === 15 && row.roster_id === 15 ? { ...row, points: 202.4 } : row
    )),
  });
  await mockNflWeek(page, { completed: false });
  await openStandings(page);
  const semifinal = page.locator('.league-bracket-section')
    .filter({ has: page.getByRole('heading', { name: 'Consolation Bracket' }) })
    .locator('[data-bracket-matchup="5"]');
  await expect(semifinal).toContainText('Seed 8');
  corrected = true;
  await page.clock.fastForward('05:01');
  await expect(semifinal).toContainText('Seed 15');
  await expect(semifinal).not.toContainText('Seed 8');
});

test('A 7-team championship bracket shows and fills its 5th place games', async ({ page }) => {
  await installTradeFixtures(page, reseedConsolationOverrides());
  await mockNflWeek(page, { completed: true });
  await openStandings(page);
  const bracket = page.locator('.league-bracket-section')
    .filter({ has: page.getByRole('heading', { name: 'Championship bracket' }) });
  const lane = bracket.locator('[data-bracket-lane="placement"]');
  await expect(lane).toHaveCount(2);
  // Seeds 5, 6, and 7 lost: the best of them waits for the 5th place game.
  await expect(bracket.locator('[data-bracket-matchup="6"]')).toContainText('Seed 6');
  await expect(bracket.locator('[data-bracket-matchup="6"]')).toContainText('Seed 7');
  await expect(bracket.locator('[data-bracket-matchup="9"]')).toContainText('5th place');
  await expect(bracket.locator('[data-bracket-matchup="9"]')).toContainText('Seed 5');
  await expect(bracket.locator('.league-bracket-third')).toContainText('Third place');
  // The 10th and 14th place games have no line of their own; 12th joins its two games.
  const consolation = page.locator('.league-bracket-section')
    .filter({ has: page.getByRole('heading', { name: 'Consolation Bracket' }) });
  const lines = consolation.locator('.is-placement-lane .league-bracket-connector');
  await expect(lines).toHaveCount(1);
  await expect(lines).toHaveAttribute('data-target-matchup', '11');
});
