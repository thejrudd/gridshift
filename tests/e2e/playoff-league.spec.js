import { expect, test } from '@playwright/test';
import { TEST_LEAGUE_ID, TEST_SEASON, players as basePlayers, sleeperUser, weeklyStatsForWeek } from '../fixtures/tradeFixtures.js';
import { installTradeFixtures } from './tradeTestHarness.js';

// Made-up leagues and people. Shapes follow Sleeper's Playoff League responses.
const LEAGUE_ID = '1000000000000000001';
const POINTS_ID = '1000000000000000002';
const REGULAR_ID = '1000000000000000003';
const DEFENSE = { KC: { player_id: 'KC', first_name: 'Kansas City', last_name: 'Chiefs', position: 'DEF', team: 'KC', active: true } };
const players = { ...basePlayers, ...DEFENSE };
const draftable = Object.keys(basePlayers).filter((id) => ['QB', 'RB', 'WR', 'TE'].includes(basePlayers[id].position) && basePlayers[id].team).slice(0, 6);

const league = (id, overrides = {}) => ({
  league_id: id,
  name: 'January Classic',
  season: TEST_SEASON,
  season_type: 'post',
  status: 'pre_draft',
  total_rosters: 3,
  draft_id: '9000000000000000001',
  settings: { type: 0, playoff_format: 2, num_teams: 3 },
  roster_positions: ['SUPER_FLEX', 'RB', 'DEF', 'BN'],
  scoring_settings: { rec: 1, rec_yd: 0.1, rush_yd: 0.1, rush_td: 6, rec_td: 6, pass_yd: 0.04, pass_td: 4 },
  ...overrides,
});

async function installPlayoffLeague(page, { drafted = true, mine = true, connected = true } = {}) {
  await installTradeFixtures(page, { players, ...(connected ? {} : { persistedSleeperState: {} }) });
  const users = [
    { user_id: mine ? sleeperUser.user_id : 'other', display_name: 'Casey', metadata: { team_name: 'Snow Plows' } },
    { user_id: 'u2', display_name: 'Riley', metadata: {} },
  ];
  const roster = (rosterId, ownerId, ids) => ({
    roster_id: rosterId,
    owner_id: ownerId,
    players: ids,
    starters: ids.length ? ids.slice(0, 3) : ['0', '0', '0'],
  });
  const rosters = [
    roster(1, users[0].user_id, drafted ? [draftable[0], draftable[1], 'KC', draftable[2]] : []),
    roster(2, 'u2', drafted ? [draftable[3], '0', '0', draftable[4]] : []),
    roster(3, null, []),
  ];
  const draft = {
    draft_id: '9000000000000000001',
    status: drafted ? 'complete' : 'pre_draft',
    start_time: Date.UTC(2027, 0, 12, 1),
    draft_order: null,
    settings: { teams: 3, rounds: 4, pick_timer: 120 },
  };
  const picks = [draftable[0], draftable[3], 'KC', draftable[1]].map((id, index) => ({
    round: index < 3 ? 1 : 2,
    pick_no: index + 1,
    player_id: id,
    roster_id: index === 1 ? 2 : 1,
  }));
  // The stats host is separate from the league host.
  await page.route('https://api.sleeper.com/**', (route) => {
    const [, season, week] = new URL(route.request().url()).pathname.match(/^\/stats\/nfl\/(\d+)\/(\d+)$/) ?? [];
    return route.fulfill({
      json: season === TEST_SEASON
        ? Object.entries(weeklyStatsForWeek(Number(week))).map(([id, stats]) => ({ player_id: id, stats, team: players[id]?.team, player: { position: players[id]?.position } }))
        : [],
    });
  });
  const reply = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('https://api.sleeper.app/v1/league/10000000000000*', (route) => {
    const id = new URL(route.request().url()).pathname.split('/')[3];
    if (id === LEAGUE_ID) return reply(route, league(id));
    if (id === POINTS_ID) return reply(route, league(id, { name: 'Total Points', settings: { type: 0, playoff_format: 1 } }));
    if (id === REGULAR_ID) return reply(route, league(id, { season_type: 'regular' }));
    return reply(route, null, 404);
  });
  await page.route('https://api.sleeper.app/v1/league/10000000000000*/rosters*', (route) => reply(route, rosters));
  await page.route('https://api.sleeper.app/v1/league/10000000000000*/users*', (route) => reply(route, users));
  await page.route('https://api.sleeper.app/v1/league/10000000000000*/drafts*', (route) => reply(route, [draft]));
  await page.route('https://api.sleeper.app/v1/draft/9000000000000000001/picks*', (route) => reply(route, picks));
}

const tab = (page, name) => page.getByRole('tablist', { name: 'Playoff League views' }).getByRole('tab', { name, exact: true });
const mainTab = (page, name) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
const playoffPath = (view = '') => `/fantasy/playoff-league?league=${LEAGUE_ID}${view ? `&view=${view}` : ''}`;

async function openSwitcher(page) {
  await expect(page.locator('.league-subnav')).toBeVisible();
  const direct = page.getByRole('button', { name: 'Switch league' }).filter({ visible: true });
  if (await direct.count()) return direct.first().click();
  await page.getByRole('button', { name: /menu|actions/i }).filter({ visible: true }).first().click();
  return page.getByRole('button', { name: 'Switch League' }).click();
}

test('adds a Playoff League by ID, survives a reload, and returns to the regular league', async ({ page }) => {
  await installPlayoffLeague(page);
  await page.goto('/fantasy/rosters');
  await openSwitcher(page);
  const input = page.getByRole('textbox', { name: 'Playoff League ID or link' });
  const add = page.getByRole('button', { name: 'Add', exact: true });
  for (const [value, message] of [
    ['my league', 'Enter a Sleeper league ID or league link.'],
    [LEAGUE_ID.slice(0, -1), 'This ID looks incomplete. Copy it again from Sleeper.'],
    ['1000000000000000009', 'Sleeper did not find this league. Check the ID.'],
    [REGULAR_ID, 'This is not a Playoff League. Choose it from your league list.'],
  ]) {
    await input.fill(value);
    await add.click();
    await expect(page.getByRole('alert')).toHaveText(message);
  }
  await input.fill(`https://sleeper.com/leagues/${LEAGUE_ID}/predraft`);
  await add.click();

  await expect(page).toHaveURL(new RegExp(`/fantasy/playoff-league\\?league=${LEAGUE_ID}`));
  await expect(page.getByRole('heading', { level: 1, name: 'Snow Plows' })).toBeVisible();
  await expect(tab(page, 'My Team')).toHaveAttribute('aria-selected', 'true');
  for (const name of ['League', 'Trade', 'Draft', 'Predict']) await expect(mainTab(page, name)).toHaveCount(0);

  // Statistics keeps the Playoff League open, and the site root reopens it.
  await mainTab(page, /^(Statistics|Stats)$/).first().click();
  await expect(page).toHaveURL(/\/statistics/);
  await expect(mainTab(page, 'Trade')).toHaveCount(0);
  await mainTab(page, 'Fantasy').first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Snow Plows' })).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(/\/fantasy\/playoff-league/);

  const selected = await page.evaluate(() => JSON.parse(localStorage.getItem('sleeper_state_v1')).selectedLeagueId);
  expect(String(selected)).toBe(String(TEST_LEAGUE_ID));

  await openSwitcher(page);
  await page.getByRole('button', { name: 'Remove January Classic' }).click();
  await expect(page).not.toHaveURL(/playoff-league/);
  await expect(page.getByRole('button', { name: 'Remove January Classic' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close league switcher' }).click();
  await expect(mainTab(page, 'Trade').first()).toBeVisible();
});

test('a regular league choice leaves the Playoff League', async ({ page }) => {
  await installPlayoffLeague(page);
  await page.goto(playoffPath());
  await expect(page.getByTestId('playoff-league')).toBeVisible();
  await openSwitcher(page);
  await page.locator('.companion-league-switcher__choices .companion-league-switch-row__select').first().click();
  await expect(page).toHaveURL(/\/fantasy\/matchups/);
  await expect(mainTab(page, 'Trade').first()).toBeVisible();
});

test('opens by link without a connected account and starts on Scores', async ({ page }) => {
  await installPlayoffLeague(page, { connected: false });
  await page.goto(playoffPath());
  await expect(tab(page, 'Scores')).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, 'My Team')).toHaveCount(0);
  await expect(page.getByText('Open spot')).toBeVisible();

  // Several teams stay open together, and photos load only for open teams.
  await expect(page.getByTestId('playoff-player-row')).toHaveCount(0);
  const plows = page.getByRole('button', { name: /Snow Plows/ });
  const riley = page.getByRole('button', { name: /Riley/ });
  await plows.click();
  await riley.click();
  await expect(plows).toHaveAttribute('aria-expanded', 'true');
  await expect(riley).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('playoff-player-row')).toHaveCount(6);
});

test('every player row has a team gradient and a photo, a logo, or initials', async ({ page }) => {
  await installPlayoffLeague(page);
  for (const view of ['team', 'draft', 'rankings']) {
    await page.goto(playoffPath(view));
    const rows = page.getByTestId('playoff-player-row');
    await expect(rows.first()).toBeVisible({ timeout: 20_000 });
    const plain = await rows.evaluateAll((nodes) => nodes.filter((node) => (
      !node.classList.contains('has-team-gradient') || !node.querySelector('.companion-player-row__avatar')
    )).length);
    expect(plain, view).toBe(0);
    await expect(rows.first().locator('.companion-player-row__meta')).toBeVisible();
  }
});

test('Rankings ranks regular season points, keeps the rank after a filter, and shows fantasy teams', async ({ page }) => {
  await installPlayoffLeague(page);
  await page.goto(playoffPath('rankings'));
  const rows = page.getByTestId('playoff-player-row');
  await expect(rows.first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Regular season' })).toBeVisible();
  await expect(page.getByText('Snow Plows').first()).toBeVisible();
  const last = rows.last();
  const name = await last.locator('.companion-player-row__identity-label').innerText();
  const rank = await last.locator('.playoff-rank').innerText();
  expect(Number(rank)).toBeGreaterThan(1);
  await page.getByRole('textbox', { name: 'Search players' }).fill(name);
  await expect(rows.first().locator('.playoff-rank')).toHaveText(rank);
});

test('before the draft, My Team shows the draft time and Draft shows its settings', async ({ page }) => {
  await installPlayoffLeague(page, { drafted: false });
  await page.goto(playoffPath());
  await expect(page.getByText(/^Draft starts /)).toBeVisible();
  await page.getByRole('button', { name: 'Open draft' }).click();
  await expect(tab(page, 'Draft')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('2 min')).toBeVisible();
  await expect(page.getByText('Not set', { exact: true })).toBeVisible();
  await expect(page.locator('.playoff-list > li')).toHaveCount(3);
});

test('shows Playoff Points, and no page overflows sideways', async ({ page }) => {
  await installPlayoffLeague(page);
  await page.goto(`/fantasy/playoff-league?league=${POINTS_ID}`);
  await expect(page.getByText('Total Points · Playoff Points')).toBeVisible();
  for (const name of ['My Team', 'Scores', 'Rankings', 'Draft']) {
    await tab(page, name).click();
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
    const overflow = await page.locator('#main-content').evaluate((node) => node.scrollWidth - node.clientWidth);
    expect(overflow, name).toBeLessThanOrEqual(1);
  }
});

test('a failed load offers Try again', async ({ page }) => {
  await installPlayoffLeague(page);
  let fail = true;
  await page.route(`https://api.sleeper.app/v1/league/${LEAGUE_ID}`, (route) => (fail ? route.abort() : route.fallback()));
  await page.goto(playoffPath());
  await expect(page.getByText('Sleeper did not respond. Try again.')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Snow Plows' })).toBeVisible();
});
