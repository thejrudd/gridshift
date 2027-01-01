import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { normalizeSeasonSchedule, SCHEDULE_STATE_HEADER } from '../src/utils/seasonSchedule.js';
import {
  getScheduleRefreshWeeks,
  mergeSeasonScheduleResults,
} from '../src/utils/seasonScheduleResults.js';
import { createScheduleFingerprint } from '../src/utils/predictionSnapshot.js';
import { getTeamAbbr } from '../src/utils/liveScoringFeed.js';
import { createEspnCoreScheduleLoader } from './espnCoreSchedule.js';
import { fetchStatisticsScoresEspnWeek } from './statisticsScoresHandlers.js';

const REFRESH_MS = 15 * 60_000;
// The fallback asks for each game on its own, so it runs less often.
const FALLBACK_REFRESH_MS = 60 * 60_000;
// A game can move shortly before its listed kickoff; after this it is under way.
const FALLBACK_STARTED_MS = 6 * 60 * 60_000;
// Browsers check kickoff times themselves once the server is this far behind.
const STALE_MS = 2 * 60 * 60_000;
const SEED = new URL('../public/season-schedule.json', import.meta.url);

function snapshotFor(schedule) {
  const body = JSON.stringify({ season: schedule.season, weeks: schedule.weeks });
  const etag = `"${createHash('sha256').update(body).digest('hex')}"`;
  return { body, etag };
}

function fetchWeek({ season, week }) {
  return fetchStatisticsScoresEspnWeek({
    season, week, phase: 'regular',
    fetcher: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(10_000) }),
  });
}

function loadSavedSchedule(file, seed, logger) {
  try {
    const stored = JSON.parse(readFileSync(file, 'utf8'));
    const normalized = normalizeSeasonSchedule(stored);
    if (createScheduleFingerprint(normalized) === createScheduleFingerprint(seed)) return normalized;
  } catch (error) {
    if (error.code !== 'ENOENT') logger.warn('Could not read saved NFL schedule:', error.message);
  }
  return seed;
}

async function saveSchedule(file, directory, body) {
  const temp = `${file}.${randomUUID()}.tmp`;
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(temp, body, { flag: 'wx', flush: true });
    await rename(temp, file);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

export function createSeasonScheduleService({
  base = JSON.parse(readFileSync(SEED, 'utf8')),
  directory = process.env.GRIDSHIFT_SCHEDULE_DATA_DIR
    || (process.env.NODE_ENV === 'production' ? '/data' : join(tmpdir(), 'gridshift-schedule')),
  loadWeek = fetchWeek,
  loadFallbackGames = createEspnCoreScheduleLoader(),
  now = Date.now,
  logger = console,
} = {}) {
  const seed = normalizeSeasonSchedule(base);
  const file = join(directory, `nfl-schedule-${seed.season}.json`);
  let schedule = loadSavedSchedule(file, seed, logger);
  let snapshot = snapshotFor(schedule);
  let inFlight = null;
  let unsaved = false;
  // Nothing is confirmed until the first check after a start.
  let checkedAt = null;
  const gameConfirmedAt = new Map();

  // Resolves to the week's scoreboard (null when there is nothing new to merge)
  // and when its times were last confirmed (null when they were not).
  async function checkWeek(week, timestamp) {
    try {
      const { scoreboard } = await loadWeek({ season: seed.season, week }) ?? {};
      if (!Array.isArray(scoreboard?.events)) throw new Error('The scoreboard has no game list.');
      return { scoreboard, confirmedAt: timestamp };
    } catch (error) {
      logger.warn(`NFL schedule refresh failed for Week ${week}:`, error?.message ?? error);
    }

    const games = (schedule.weeks.find((entry) => entry.week === week)?.games ?? []).filter(({ kickoff }) => {
      const time = Date.parse(kickoff);
      return !Number.isFinite(time) || time > timestamp - FALLBACK_STARTED_MS;
    });
    // Each game keeps its own clock, so one that fails is the only one retried.
    const due = games.filter(({ espnEventId }) => (
      espnEventId && timestamp - (gameConfirmedAt.get(espnEventId) ?? -Infinity) >= FALLBACK_REFRESH_MS
    ));
    let scoreboard = null;
    if (due.length) {
      try {
        const answer = await loadFallbackGames(due);
        scoreboard = answer.scoreboard;
        for (const id of answer.confirmedIds) gameConfirmedAt.set(id, timestamp);
      } catch (error) {
        logger.warn(`NFL schedule fallback failed for Week ${week}:`, error?.message ?? error);
      }
    }
    const times = games.map(({ espnEventId }) => gameConfirmedAt.get(espnEventId) ?? null);
    return { scoreboard, confirmedAt: times.includes(null) ? null : Math.min(timestamp, ...times) };
  }

  function refresh() {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const timestamp = now();
      // Keep checking the original slot as well when the source moves a week
      // outside the usual window or leaves a game time TBD.
      const weeks = [...new Set([
        ...getScheduleRefreshWeeks(seed, timestamp),
        ...getScheduleRefreshWeeks(schedule, timestamp),
      ])];
      const checks = await Promise.all(weeks.map((week) => checkWeek(week, timestamp)));
      const scoreboards = new Map(checks.flatMap(({ scoreboard }, index) => (
        scoreboard ? [[weeks[index], scoreboard]] : []
      )));
      const merged = mergeSeasonScheduleResults(schedule, scoreboards, { mode: 'schedule' });
      if (merged !== schedule) {
        schedule = normalizeSeasonSchedule(merged);
        snapshot = snapshotFor(schedule);
        unsaved = true;
      }
      if (checks.every(({ confirmedAt }) => confirmedAt != null)) {
        checkedAt = Math.min(timestamp, ...checks.map(({ confirmedAt }) => confirmedAt));
      }
      // A full or read-only disk must not hold back the times; the next check
      // tries the save again.
      if (unsaved) {
        await saveSchedule(file, directory, snapshot.body);
        unsaved = false;
      }
    })().catch((error) => {
      logger.warn('Could not save updated NFL schedule:', error.message);
    }).finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  function send(req, res) {
    res.set({
      'Cache-Control': 'private, no-cache',
      ETag: snapshot.etag,
      [SCHEDULE_STATE_HEADER]: checkedAt == null || now() - checkedAt > STALE_MS ? 'stale' : 'current',
    });
    const known = req.get('If-None-Match')?.split(/\s*,\s*/);
    if (known?.some((tag) => tag === '*' || tag.replace(/^W\//, '') === snapshot.etag)) {
      return res.status(304).end();
    }
    return res.type('application/json').send(snapshot.body);
  }

  function applyKickoffs(games, { season, week } = {}) {
    if (!Array.isArray(games)) return games;
    return games.map((game) => {
      if (Number(game.season ?? season) !== schedule.season || game.postseason === true) return game;
      const seasonType = String(game.season_type ?? game.seasonType ?? '').toLowerCase();
      if (seasonType && seasonType !== '2' && seasonType !== 'regular') return game;
      const slate = schedule.weeks.find((entry) => entry.week === Number(game.week ?? week));
      const away = getTeamAbbr(game.visitor_team);
      const home = getTeamAbbr(game.home_team);
      const matchup = slate?.games.find((entry) => getTeamAbbr(entry.awayTeam) === away && getTeamAbbr(entry.homeTeam) === home);
      if (!matchup?.kickoff || Date.parse(matchup.kickoff) === Date.parse(game.date)) return game;
      return { ...game, date: matchup.kickoff };
    });
  }

  function getSchedule() {
    return { season: schedule.season, weeks: schedule.weeks };
  }

  function start() {
    void refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    timer.unref();
    return () => clearInterval(timer);
  }

  return { start, refresh, send, applyKickoffs, getSchedule };
}
