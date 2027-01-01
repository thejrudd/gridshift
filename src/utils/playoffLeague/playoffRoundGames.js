/*
 * NFL playoff games for one round. No key is needed. Sources, in order:
 * the live scoreboard that Statistics Scores uses (BALLDONTLIE when the server
 * has a key, else ESPN from the browser, else ESPN from the server), then
 * Sleeper's playoff schedule, which has each game's state but no kickoff time,
 * clock, or score.
 * Rounds count 1–4 as Sleeper does; nflPostseason.js finds the Super Bowl week.
 */
import { getPostseasonSchedule } from '../../api/sleeperApi.js';
import { getStatisticsScoresEspnWeek, getStatisticsScoresLiveWeek } from '../../api/statisticsScoresApi.js';
import { normalizeBdlScoreboardSeason } from '../balldontlieNflScoreboard.js';
import { normalizeEspnScoreboardEvent } from '../espnNflScoreboard.js';
import { POSTSEASON_PHASE, isPlayoffMatchup, toSeasonWeek } from '../nflPostseason.js';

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

function readEspnRound(scoreboard, nowMs) {
  return {
    currentRound: getPlayoffRoundFromCalendar(scoreboard, nowMs),
    games: (scoreboard?.events ?? [])
      .map((event) => normalizeEspnScoreboardEvent(event, { phase: POSTSEASON_PHASE }))
      .filter((game) => game && isPlayoffMatchup(game.away.id, game.home.id)),
  };
}

async function fetchScoreboardRound(season, round, { getSchedule, nowMs }) {
  const query = { season, phase: POSTSEASON_PHASE, week: round };
  const payload = await getStatisticsScoresLiveWeek(query);
  if (payload.scoreboard) return readEspnRound(payload.scoreboard, nowMs);

  const games = normalizeBdlScoreboardSeason(payload, { season }).weeks
    .find((week) => week.week === toSeasonWeek(round))?.games ?? [];
  if (games.length === 0) return readEspnRound((await getStatisticsScoresEspnWeek(query)).scoreboard, nowMs);
  // These games come without a calendar. Callers read the current round from round 1.
  const schedule = round === 1 ? await getSchedule(season).catch(() => null) : null;
  return { currentRound: normalizeSleeperPlayoffSchedule(schedule, round, nowMs).currentRound, games };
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

export async function fetchPlayoffRoundGames(season, round, { getSchedule = getPostseasonSchedule, nowMs = Date.now() } = {}) {
  try {
    return await fetchScoreboardRound(season, round, { getSchedule, nowMs });
  } catch {
    return normalizeSleeperPlayoffSchedule(await getSchedule(season), round, nowMs);
  }
}
