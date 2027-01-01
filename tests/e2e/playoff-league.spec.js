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
  await page.route('https://api.sleeper.app/v1/league/10000000000000*/matchups/*', (route) => reply(route, []));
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
  await expect(page.getByRole('heading', { name: 'Playoff Leagues Beta' })).toBeVisible();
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
    await expect(page.locator('.gs-page-header').getByText('Beta', { exact: true })).toBeVisible();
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

// ── Live scores ─────────────────────────────────────────────────────────────
const SCORE_IDS = Object.keys(basePlayers).filter((id) => ['QB', 'RB', 'WR', 'TE'].includes(basePlayers[id].position) && basePlayers[id].team).slice(0, 5);
const TEAM_NAMES = ['Snow Plows', 'Ice Picks', 'Cold Cuts', 'Frost Bites', 'Deep Freeze'];

function scoreboardEvent(id, away, home, state, scores = ['0', '0']) {
  return {
    id, date: '2027-01-16T21:30Z',
    status: { period: 3, displayClock: '8:41', type: { state, completed: state === 'post', name: state === 'in' ? 'STATUS_IN_PROGRESS' : 'STATUS', shortDetail: state === 'in' ? '8:41 - 3rd' : state === 'post' ? 'Final' : 'Sat' } },
    competitions: [{ competitors: [
      { homeAway: 'away', score: scores[0], team: { abbreviation: away } },
      { homeAway: 'home', score: scores[1], team: { abbreviation: home } },
    ] }],
  };
}

async function installLiveScores(page, { format = 2, currentRound = 1 } = {}) {
  await installPlayoffLeague(page);
  const live = { points: [80, 90, 70, 60, 50], failMatchups: false, eliminated: {}, state: 'in', requests: 0 };
  const reply = (route, body) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  const base = `https://api.sleeper.app/v1/league/${LEAGUE_ID}`;
  await page.route(base, (route) => reply(route, league(LEAGUE_ID, {
    status: 'in_season', total_rosters: 5, settings: { type: 0, playoff_format: format }, roster_positions: ['SUPER_FLEX', 'BN'],
  })));
  await page.route(`${base}/rosters*`, (route) => reply(route, SCORE_IDS.map((id, index) => ({
    roster_id: index + 1, owner_id: index === 0 ? sleeperUser.user_id : `u${index}`, players: [id], starters: [id],
    settings: { eliminated: live.eliminated[index + 1] ?? null },
  }))));
  await page.route(`${base}/users*`, (route) => reply(route, SCORE_IDS.map((_, index) => ({
    user_id: index === 0 ? sleeperUser.user_id : `u${index}`, display_name: `m${index}`, metadata: { team_name: TEAM_NAMES[index] },
  }))));
  await page.route(`${base}/matchups/*`, (route) => {
    live.requests += 1;
    if (live.failMatchups === 'malformed') return reply(route, {});
    if (live.failMatchups) return route.abort();
    return reply(route, SCORE_IDS.map((id, index) => ({
      roster_id: index + 1, points: live.points[index], players: [id], starters: [id], players_points: { [id]: live.points[index] },
    })));
  });
  // Round windows sit around today, so the test does not depend on its date.
  const day = 86_400_000;
  const entries = ['Wild Card', 'Divisional Round', 'Conference Championships', 'Super Bowl'].map((label, index) => ({
    label, startDate: new Date(Date.now() + (index + 1 - currentRound) * 7 * day - day).toISOString(),
  }));
  // The server route is live in development, so refuse it and use the mocked scoreboard below.
  await page.route('**/api/statistics/scores/live-week*', (route) => reply(route, { ok: false }));
  await page.route('https://site.api.espn.com/**/scoreboard?*seasontype=3*', (route) => {
    const week = Number(new URL(route.request().url()).searchParams.get('week'));
    const teams = SCORE_IDS.map((id) => basePlayers[id].team);
    const events = week === 1
      ? [...new Set(teams)].map((team, index) => scoreboardEvent(String(index), `X${index}`, team, currentRound > 1 ? 'post' : live.state, ['3', '10']))
      : [];
    return reply(route, { leagues: [{ calendar: [{ value: '3', entries }] }], events });
  });
  return live;
}

const scoreRow = (page, name) => page.getByTestId('playoff-score-row').filter({ hasText: name });

test('live games come from the server provider when it has a key, without ESPN', async ({ page }) => {
  await installLiveScores(page);
  let espnRequests = 0;
  await page.route('https://site.api.espn.com/**/scoreboard?*seasontype=3*', (route) => { espnRequests += 1; return route.abort(); });
  await page.route('**/api/statistics/scores/live-week*', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      ok: true, provider: 'balldontlie', phase: 'postseason',
      games: [...new Set(SCORE_IDS.map((id) => basePlayers[id].team))].map((team, index) => ({
        id: index + 1, week: 1, season: 2026, postseason: true, date: '2027-01-16T21:30:00.000Z',
        status: '6:05 - 2nd', status_state: 'in_progress', visitor_team_score: 3, home_team_score: 10,
        visitor_team: { abbreviation: `X${index}` }, home_team: { abbreviation: team },
      })),
    }),
  }));
  await page.goto(playoffPath('scores'));
  await scoreRow(page, 'Snow Plows').getByRole('button').first().click();
  await expect(scoreRow(page, 'Snow Plows').getByTestId('playoff-player-row')).toContainText('6:05');
  expect(espnRequests).toBe(0);
});

test('Chopped shows the cut line, and a live update keeps open teams open', async ({ page }) => {
  await page.clock.install();
  const live = await installLiveScores(page);
  await page.goto(playoffPath('scores'));
  await expect(page.getByTestId('playoff-cut')).toHaveText('Cut line 60.0 · Bottom 1 in danger');
  await expect(page.getByTestId('playoff-summary')).toContainText('2nd');
  await expect(page.getByTestId('playoff-summary')).toContainText('20.0 above the cut');
  await expect(scoreRow(page, 'Deep Freeze')).toHaveAttribute('data-state', 'danger');
  await expect(page.getByRole('button', { name: 'Divisional' })).toBeDisabled();

  const mine = scoreRow(page, 'Snow Plows').getByRole('button').first();
  await mine.click();
  await expect(scoreRow(page, 'Snow Plows').getByTestId('playoff-player-row')).toContainText('8:41 - 3rd');
  await expect(scoreRow(page, 'Snow Plows').getByTestId('playoff-player-row')).toContainText('80.0');

  live.points = [40, 90, 70, 60, 50];
  await page.clock.runFor(31_000);
  await expect(page.getByTestId('playoff-summary')).toContainText('10.0 below the cut');
  await expect(page.getByTestId('playoff-score-row').last()).toContainText('Snow Plows');
  await expect(mine).toHaveAttribute('aria-expanded', 'true');

  // A failed refresh keeps the scores and says so.
  live.failMatchups = true;
  await page.clock.runFor(31_000);
  await expect(page.getByRole('status').filter({ hasText: 'Updates are delayed.' })).toBeVisible();
  await expect(page.getByTestId('playoff-summary')).toContainText('10.0 below the cut');

  await tab(page, 'My Team').click();
  await expect(page.getByTestId('playoff-hero')).toContainText('5th of 5 · 10.0 below the cut');
  await expect(page.getByTestId('playoff-hero')).toContainText('40.0');
});

test('a chopped team keeps My Team on its last round', async ({ page }) => {
  const live = await installLiveScores(page, { currentRound: 2 });
  live.eliminated = { 1: 1 };
  await page.goto(playoffPath('team'));
  await expect(page.getByTestId('playoff-hero')).toContainText('Chopped in Wild Card');
  await expect(page.getByRole('button', { name: 'Wild Card' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('playoff-player-row')).toHaveCount(1);
  await tab(page, 'Scores').click();
  await expect(page.getByRole('button', { name: 'Divisional' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('playoff-summary')).toContainText('4 teams left');
  await expect(page.getByTestId('playoff-score-row').last()).toContainText('Snow Plows');
});

test('Points ranks by total or by round and has no cut line', async ({ page }) => {
  await installLiveScores(page, { format: 1, currentRound: 2 });
  await page.goto(playoffPath('scores'));
  await expect(page.getByTestId('playoff-summary')).toContainText('20.0 behind 1st');
  await expect(page.getByTestId('playoff-cut')).toHaveCount(0);
  await expect(scoreRow(page, 'Ice Picks')).toContainText('180.0');
  await page.getByRole('button', { name: 'This round', exact: true }).click();
  await expect(scoreRow(page, 'Ice Picks')).toContainText('180.0 total');
  await tab(page, 'My Team').click();
  await expect(page.getByTestId('playoff-hero')).toContainText('160.0');
  await expect(page.locator('.playoff-facts')).toContainText('Divisional');
  const overflow = await page.locator('#main-content').evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('a failed first score load offers Try again', async ({ page }) => {
  const live = await installLiveScores(page);
  live.failMatchups = 'malformed';
  await page.goto(playoffPath('scores'));
  await expect(page.getByText('Sleeper did not return scores.')).toBeVisible();
  live.failMatchups = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('playoff-score-row')).toHaveCount(5);
});
