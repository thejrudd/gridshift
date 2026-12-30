// NFL playoff rounds in Statistics Scores, with and without the live provider.
import { expect, test } from '@playwright/test';

const ROUNDS = [
  { id: 'wc', tab: 'WC', feedWeek: 1, day: '2027-01-16', away: 'BUF', home: 'JAX', gameId: 9001 },
  { id: 'div', tab: 'DIV', feedWeek: 2, day: '2027-01-23', away: 'HOU', home: 'NE', gameId: 9002 },
  { id: 'conf', tab: 'CONF', feedWeek: 3, day: '2027-01-31', away: 'LAR', home: 'SEA', gameId: 9003 },
  // The 2026 season has no Pro Bowl week, so its Super Bowl is feed week 4.
  { id: 'sb', tab: 'SB', feedWeek: 4, day: '2027-02-14', away: 'SEA', home: 'NE', gameId: 9004 },
];
const CAPABILITIES = { games: true, stats: true, teamStats: true, plays: true, liveScores: true };
const CADENCE = { scoresLiveEnabled: true, scoresLiveMs: 8000, scoresIdleMs: 30000, maxBackoffMs: 120000 };

// Week 1 repeats a playoff week number; Week 18 closes the regular season.
function gamesDuring(roundIndex) {
  return [
    { week: 1, day: '2026-09-13', away: 'CLE', home: 'CIN', gameId: 8001, final: true },
    { week: 18, day: '2027-01-10', away: 'DAL', home: 'PHI', gameId: 8018, final: true },
    ...ROUNDS.slice(0, roundIndex + 1).map((round, index) => ({
      ...round, week: round.feedWeek, postseason: true, final: index < roundIndex,
    })),
  ];
}

const bdlGame = (game) => ({
  id: game.gameId,
  season: 2026,
  week: game.week,
  postseason: Boolean(game.postseason),
  date: `${game.day}T21:30:00.000Z`,
  visitor_team: { abbreviation: game.away, full_name: game.away },
  home_team: { abbreviation: game.home, full_name: game.home },
  visitor_team_score: 20,
  home_team_score: 17,
  status_state: game.final ? 'final' : 'in_progress',
  status: game.final ? 'Final' : '4:12 - 3rd',
});

const espnEvent = (game) => ({
  id: String(game.gameId),
  date: `${game.day}T21:30:00.000Z`,
  status: game.final
    ? { type: { state: 'post', completed: true, name: 'STATUS_FINAL', shortDetail: 'Final' } }
    : { period: 3, displayClock: '4:12', type: { state: 'in', name: 'STATUS_IN_PROGRESS', shortDetail: '4:12 - 3rd' } },
  competitions: [{ competitors: [
    { homeAway: 'away', score: '20', team: { abbreviation: game.away, shortDisplayName: game.away } },
    { homeAway: 'home', score: '17', team: { abbreviation: game.home, shortDisplayName: game.home } },
  ] }],
});

function followLink(page, path) {
  return page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

async function openDuring(page, roundIndex, source) {
  const games = gamesDuring(roundIndex);
  const requests = [];
  // A saved Preseason choice must not decide what an alert opens.
  await page.addInitScript(() => {
    localStorage.setItem('gridshift.statisticsNflPhase', 'preseason');
    localStorage.setItem('gridshift:installedVersion', '8.6.0');
  });
  await page.clock.install({ time: new Date(`${ROUNDS[roundIndex].day}T23:00:00.000Z`) });
  const scoreboard = (params, typeKey) => ({ events: games
    .filter((game) => Boolean(game.postseason) === (params.get(typeKey) === '3' || params.get(typeKey) === 'postseason')
      && String(game.week) === params.get('week'))
    .map(espnEvent) });
  await page.route('https://site.api.espn.com/**', (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({ json: url.pathname.endsWith('/scoreboard') ? scoreboard(url.searchParams, 'seasontype') : {} });
  });
  await page.route('**/api/statistics/scores/**', (route) => {
    const url = new URL(route.request().url());
    const phase = url.searchParams.get('phase');
    requests.push(`${url.pathname.split('/scores/')[1]}?phase=${phase}&week=${url.searchParams.get('week')}`);
    const freshness = { ageMs: 0, stale: false, refreshAfterMs: 8000 };
    const base = { ok: true, provider: 'balldontlie', season: 2026, phase, capabilities: CAPABILITIES, cadence: CADENCE, freshness };
    if (url.pathname.endsWith('/status')) return route.fulfill({ json: { ...base, available: true, apiKeyReady: true } });
    if (url.pathname.endsWith('/espn-week')) {
      return route.fulfill({ json: { ok: true, provider: 'espn', phase, scoreboard: scoreboard(url.searchParams, 'phase') } });
    }
    if (url.pathname.endsWith('/live-week')) {
      const week = Number(url.searchParams.get('week'));
      const live = games.filter((game) => Boolean(game.postseason) === (phase === 'postseason') && game.week === week);
      return route.fulfill({ json: { ...base, week, games: live.map(bdlGame), liveGameSnapshots: [] } });
    }
    if (url.pathname.endsWith('/detail')) {
      const id = Number(url.pathname.split('/').at(-2));
      return route.fulfill({ json: { ...base, game: bdlGame(games.find((game) => game.gameId === id)), teamStats: [], playerStats: [], plays: [], scoringPlays: [], coverage: {} } });
    }
    return route.fulfill({ json: { ...base, games: games.map(bdlGame) } });
  });
  await page.goto('/statistics/scores?season=2026&phase=regular');
  // The page starts on the local fixture, which writes its own week to the URL.
  await expect(page).toHaveURL(/week=7/);
  await page.getByRole('group', { name: 'Data source' }).getByRole('button', { name: source }).click();
  await expect(page.locator('[data-week-id="reg-18"]')).toBeVisible();
  await followLink(page, '/statistics/scores?season=2026&phase=regular');
  return requests;
}

ROUNDS.forEach((round, index) => {
  test(`${round.tab} is the current round without the live provider`, async ({ page }) => {
    await openDuring(page, index, 'ESPN live');
    await expect(page.getByRole('tab', { name: `${round.tab} Now` })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.scores-scorebug')).toHaveCount(1);
    await expect(page.locator('.scores-scorebug')).toHaveAttribute('aria-label', `${round.away} at ${round.home}`);
    await expect(page.locator('[data-week-id]')).toHaveCount(18 + index + 1);
    await expect(page).toHaveURL(new RegExp(`week=${round.id}`));
  });

  test(`a ${round.tab} alert opens its own game`, async ({ page }) => {
    const requests = await openDuring(page, index, 'BALLDONTLIE API');
    await expect(page.getByRole('tab', { name: `${round.tab} Now` })).toHaveAttribute('aria-selected', 'true');
    // Leave the round, then follow the alert's link inside the running app.
    await page.getByRole('tab', { name: 'W1 Week', exact: true }).click();
    await expect(page.locator('.scores-scorebug')).toHaveAttribute('aria-label', /CLE/);
    await followLink(page, `/statistics/scores?season=2026&phase=regular&week=${round.id}&game=${round.gameId}`);
    await expect(page.getByRole('button', { name: 'Back to Scores' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`week=${round.id}&game=${round.gameId}`));
    await expect.poll(() => requests).toContain(`game/${round.gameId}/detail?phase=postseason&week=null`);
    expect(requests).toContain(`live-week?phase=postseason&week=${index + 1}`);
  });
});
