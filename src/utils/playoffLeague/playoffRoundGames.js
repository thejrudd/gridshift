/*
 * NFL playoff games for one round. No key is needed. Three sources, in order:
 * GridShift's server copy of the ESPN scoreboard, ESPN from the browser (ESPN
 * refuses some browser requests), then Sleeper's playoff schedule, which has
 * each game's state but no kickoff time, clock, or score.
 * Rounds count 1–4 as Sleeper does; nflPostseason.js finds the Super Bowl week.
 */
import { getPostseasonSchedule } from '../../api/sleeperApi.js';
import { normalizeEspnScoreboardEvent } from '../espnNflScoreboard.js';
import { POSTSEASON_PHASE, fetchPostseasonRoundScoreboard, isPlayoffMatchup } from '../nflPostseason.js';

const SERVER_URL = '/api/statistics/scores/espn-week';
const SCOREBOARD_URL = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';
const POSTSEASON_TYPE = '3';
const ROUND_LEAD_MS = 3 * 24 * 60 * 60_000;
const SLEEPER_STATES = {
  pre_game: { status: 'scheduled', statusLabel: 'Scheduled' },
  in_game: { status: 'live', statusLabel: 'Live' },
  complete: { status: 'final', statusLabel: 'Final' },
};

/** The round in play: the last one whose window has opened, or null when unknown. */
export function getPlayoffRoundFromCalendar(scoreboard, nowMs = Date.now()) {
  const calendar = scoreboard?.leagues?.[0]?.calendar ?? [];
  const entries = calendar.find((entry) => String(entry?.value) === POSTSEASON_TYPE)?.entries ?? [];
  const starts = entries
    .filter((entry) => !/pro bowl/i.test(entry?.label ?? ''))
    .map((entry) => Date.parse(entry?.startDate));
  if (starts.length !== 4 || starts.some(Number.isNaN)) return null;
  return Math.max(1, starts.filter((start) => start <= nowMs).length);
}

async function readJson(response) {
  if (!response?.ok) throw new Error(`Scoreboard request failed (${response?.status ?? 'unknown'}).`);
  return response.json();
}

async function fetchServerScoreboard(season, round, fetcher) {
  const params = new URLSearchParams({ season: String(season), phase: POSTSEASON_PHASE, week: String(round) });
  const payload = await readJson(await fetcher(`${SERVER_URL}?${params}`, { headers: { Accept: 'application/json' } }));
  // A server without playoff rounds answers with the regular-season week.
  if (payload?.phase !== POSTSEASON_PHASE || !Array.isArray(payload.scoreboard?.events)) {
    throw new Error('The server has no playoff scoreboard.');
  }
  return payload.scoreboard;
}

function fetchBrowserScoreboard(season, round, fetcher) {
  return fetchPostseasonRoundScoreboard(round, async (week) => {
    const params = new URLSearchParams({ seasontype: POSTSEASON_TYPE, week: String(week), dates: String(season) });
    return readJson(await fetcher(`${SCOREBOARD_URL}?${params}`, { cache: 'no-store' }));
  });
}

/** Sleeper's schedule in the scoreboard's shape. Undecided and canceled games are left out. */
export function normalizeSleeperPlayoffSchedule(schedule, round, nowMs = Date.now()) {
  const rows = Array.isArray(schedule) ? schedule : [];
  const opened = [2, 3, 4].filter((number) => {
    const dates = rows.filter((row) => Number(row.week) === number).map((row) => Date.parse(row.date));
    return dates.length > 0 && Math.min(...dates) - ROUND_LEAD_MS <= nowMs;
  });
  const isTeam = (id) => /^[A-Z]{2,3}$/.test(id ?? '');
  return {
    currentRound: rows.length > 0 ? Math.max(1, ...opened) : null,
    games: rows
      .filter((row) => Number(row.week) === round && SLEEPER_STATES[row.status]
        && isTeam(row.away) && isTeam(row.home) && isPlayoffMatchup(row.away, row.home))
      .map((row) => ({
        id: String(row.game_id),
        ...SLEEPER_STATES[row.status],
        away: { id: row.away },
        home: { id: row.home },
        awayScore: null,
        homeScore: null,
        kickoff: null,
      })),
  };
}

export async function fetchPlayoffRoundGames(season, round, { fetcher = fetch, getSchedule = getPostseasonSchedule, nowMs = Date.now() } = {}) {
  let scoreboard;
  try {
    scoreboard = await fetchServerScoreboard(season, round, fetcher)
      .catch(() => fetchBrowserScoreboard(season, round, fetcher));
  } catch {
    return normalizeSleeperPlayoffSchedule(await getSchedule(season), round, nowMs);
  }
  return {
    currentRound: getPlayoffRoundFromCalendar(scoreboard, nowMs),
    games: (scoreboard?.events ?? [])
      .map((event) => normalizeEspnScoreboardEvent(event, { phase: POSTSEASON_PHASE }))
      .filter((game) => game && isPlayoffMatchup(game.away.id, game.home.id)),
  };
}
