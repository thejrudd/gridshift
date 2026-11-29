import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { normalizeSeasonSchedule } from '../src/utils/seasonSchedule.js';
import {
  getUpcomingScheduleWeeks,
  mergeSeasonScheduleResults,
} from '../src/utils/seasonScheduleResults.js';
import { createScheduleFingerprint } from '../src/utils/predictionSnapshot.js';
import { getTeamAbbr } from '../src/utils/liveScoringFeed.js';
import { fetchStatisticsScoresEspnWeek } from './statisticsScoresHandlers.js';

const REFRESH_MS = 15 * 60_000;
const RECENT_MS = 7 * 24 * 60 * 60_000;
const SEED = new URL('../public/season-schedule.json', import.meta.url);

function snapshotFor(schedule) {
  const body = JSON.stringify({ season: schedule.season, weeks: schedule.weeks });
  const etag = `"${createHash('sha256').update(body).digest('hex')}"`;
  return { body, etag };
}

function getRefreshWeeks(schedule, now) {
  const recentWeeks = schedule.weeks.filter(({ games }) => games.some(({ kickoff }) => {
    const time = Date.parse(kickoff);
    return time <= now && time >= now - RECENT_MS;
  })).map(({ week }) => week);
  return [...new Set([...recentWeeks, ...getUpcomingScheduleWeeks(schedule, now)])];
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
  now = Date.now,
  logger = console,
} = {}) {
  const seed = normalizeSeasonSchedule(base);
  const file = join(directory, `nfl-schedule-${seed.season}.json`);
  let schedule = loadSavedSchedule(file, seed, logger);
  let snapshot = snapshotFor(schedule);
  let inFlight = null;

  function refresh() {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const timestamp = now();
      // Keep checking the original slot as well when the source moves a week
      // outside the usual window or leaves a game time TBD.
      const weeks = [...new Set([...getRefreshWeeks(seed, timestamp), ...getRefreshWeeks(schedule, timestamp)])];
      const results = await Promise.allSettled(weeks.map((week) => loadWeek({ season: seed.season, week })));
      const scoreboards = new Map();
      for (const [index, result] of results.entries()) {
        if (result.status === 'fulfilled' && Array.isArray(result.value?.scoreboard?.events)) {
          scoreboards.set(weeks[index], result.value.scoreboard);
        } else if (result.status === 'rejected') {
          logger.warn(`NFL schedule refresh failed for Week ${weeks[index]}:`, result.reason?.message ?? result.reason);
        }
      }
      const merged = mergeSeasonScheduleResults(schedule, scoreboards, { mode: 'schedule' });
      if (merged === schedule) return;
      const updated = normalizeSeasonSchedule(merged);
      const nextSnapshot = snapshotFor(updated);
      await saveSchedule(file, directory, nextSnapshot.body);
      schedule = updated;
      snapshot = nextSnapshot;
    })().catch((error) => {
      logger.warn('Could not save updated NFL schedule:', error.message);
    }).finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  function send(req, res) {
    res.set({ 'Cache-Control': 'private, no-cache', ETag: snapshot.etag });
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
