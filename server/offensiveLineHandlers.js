// GET /api/statistics/teams/offensive-line?season=2026&team=SEA
// GET /api/statistics/teams/offensive-line/weeks?season=2026
//
// Pass- and run-blocking grades with league ranks, and the team's usual
// starting linemen, plus the same grades for every defensive front (`front`), from Sleeper's public weekly stats. Works with no provider
// key. Finished weeks are kept in SQLite, so each is fetched once.

import express from 'express';
import { gunzipSync } from 'node:zlib';
import { getTeamAbbr } from '../src/utils/liveScoringFeed.js';
import { resolveStatsWeekRange } from '../src/utils/sleeperWeekTeams.js';
import { buildLineGrades, buildLineWeeks, compactLineWeek, lineStarters } from '../src/utils/teamSeason/offensiveLineModel.js';
import { sendCachedJson } from './httpCache.js';
import { isCompletedSeason, seasonCacheControl } from './statisticsScoresHandlers.js';

const WEEK_URL = (season, week) => `https://api.sleeper.com/stats/nfl/${season}/${week}?season_type=regular`;
const STATE_URL = 'https://api.sleeper.app/v1/state/nfl';
const SNAPSHOT_KIND = 'offensive-line-week';
const SNAPSHOT_VERSION = '1';
const MIN_SEASON = 2022;
const WEEK_CONCURRENCY = 4;
const STATE_TTL_MS = 10 * 60_000;
const CURRENT_WEEK_TTL_MS = 15 * 60_000;
const CORRECTION_WEEK_TTL_MS = 6 * 60 * 60_000;
const REQUEST_TIMEOUT_MS = 15_000;
// While Sleeper is down, stored data answers and only one request a minute waits on it.
const RETRY_AFTER_MS = 60_000;
// The most teams on a bye in one week is six (2021–2026).
const MIN_WEEK_TEAMS = 26;
// Abandoned games the league does not count. Sleeper still carries their few plays.
const CANCELLED_GAMES = new Map([['2022:17', new Set(['BUF', 'CIN'])]]);

/** Every team that should have played is there, each with its opponent's row. */
function isWholeWeek(data) {
  const teams = new Set(data.teams.map((row) => row.team));
  return teams.size >= MIN_WEEK_TEAMS && data.teams.every((row) => teams.has(row.opp));
}

function dropCancelledGames(data, key) {
  const cancelled = CANCELLED_GAMES.get(key);
  if (!cancelled) return data;
  const played = (row) => !cancelled.has(row.team);
  return { teams: data.teams.filter(played), linemen: data.linemen.filter(played) };
}

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

export function createOffensiveLineService({ fetchImpl = globalThis.fetch, statsStore = null, now = () => Date.now() } = {}) {
  const weekCache = new Map(); // `${season}:${week}` -> { data, fetchedAt, final }
  const inFlight = new Map();
  let state = null;

  async function getJson(url) {
    const response = await fetchImpl(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response?.ok) {
      const error = new Error(`Sleeper request failed: ${response?.status ?? 'network'}`);
      error.statusCode = 502;
      throw error;
    }
    return response.json();
  }

  // Sleeper's state is down and was never read: use the weeks already stored.
  function storedRange(season) {
    for (let week = resolveStatsWeekRange(null, season).throughWeek; week > 0; week -= 1) {
      if (weekCache.has(`${season}:${week}`) || readStored(season, week)) {
        return { throughWeek: week, currentWeek: week, known: false };
      }
    }
    return null;
  }

  async function weekRange(season) {
    if (isCompletedSeason(season, now())) return resolveStatsWeekRange(null, season, { completed: true });
    if (!state || now() - state.at >= STATE_TTL_MS) {
      try {
        state = { value: await getJson(STATE_URL), at: now() };
      } catch (error) {
        if (!state) {
          const stored = storedRange(season);
          if (!stored) throw error;
          return stored;
        }
        state = { ...state, at: now() - STATE_TTL_MS + RETRY_AFTER_MS };
      }
    }
    return resolveStatsWeekRange(state.value, season);
  }

  function readStored(season, week) {
    const row = statsStore?.getSnapshot?.(SNAPSHOT_KIND, `${season}:${week}`);
    if (!row || row.version !== SNAPSHOT_VERSION) return null;
    try {
      return { data: JSON.parse(gunzipSync(row.bodyGz).toString('utf8')), fetchedAt: row.createdAt, final: row.verified };
    } catch {
      return null;
    }
  }

  async function getWeek(season, week, range) {
    const key = `${season}:${week}`;
    // A week is final once the week after it is over too: stat corrections land until then.
    const settled = range.known && (range.currentWeek == null || week < range.currentWeek - 1);
    const cached = weekCache.get(key) ?? readStored(season, week);
    if (cached) weekCache.set(key, cached);
    const ttl = cached && week !== range.currentWeek && isWholeWeek(cached.data) ? CORRECTION_WEEK_TTL_MS : CURRENT_WEEK_TTL_MS;
    if (cached && (cached.final || now() - cached.fetchedAt < ttl)) return cached.data;
    if (inFlight.has(key)) return inFlight.get(key);

    const pending = (async () => {
      try {
        const data = dropCancelledGames(compactLineWeek(await getJson(WEEK_URL(season, week))), key);
        // An answer with fewer teams than the last one is a gap at the source, not a correction.
        if (cached && data.teams.length < cached.data.teams.length) {
          weekCache.set(key, { ...cached, fetchedAt: now() });
          return cached.data;
        }
        const final = settled && isWholeWeek(data);
        weekCache.set(key, { data, fetchedAt: now(), final });
        if (data.teams.length) {
          try {
            statsStore?.putSnapshot?.(SNAPSHOT_KIND, key, { season, version: SNAPSHOT_VERSION, payload: data, verified: final });
          } catch { /* Persistence failure never blocks the answer. */ }
        }
        return data;
      } catch (error) {
        if (cached) {
          weekCache.set(key, { ...cached, fetchedAt: now() - ttl + RETRY_AFTER_MS });
          return cached.data;
        }
        throw error;
      }
    })().finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
    return pending;
  }

  async function loadSeason(query) {
    const season = Number.parseInt(String(query.season ?? ''), 10);
    if (!Number.isInteger(season) || season < MIN_SEASON || season > new Date(now()).getUTCFullYear() + 1) {
      throw badRequest(`A season from ${MIN_SEASON} on is required.`);
    }
    const range = await weekRange(season);
    const weeks = new Array(range.throughWeek);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(WEEK_CONCURRENCY, weeks.length) }, async () => {
      while (next < weeks.length) {
        const index = next++;
        weeks[index] = await getWeek(season, index + 1, range);
      }
    }));
    const complete = range.known && weeks.every((data, index) => index + 1 === range.currentWeek || isWholeWeek(data));
    return { season, weeks, complete };
  }

  return {
    async line(query = {}) {
      const rawTeam = String(query.team ?? '').trim();
      if (!/^[A-Za-z]{2,3}$/.test(rawTeam)) throw badRequest('A team abbreviation is required.');
      const team = getTeamAbbr(rawTeam);
      const { season, weeks, complete } = await loadSeason(query);
      return { season, team, complete, ...lineStarters(weeks, team), ...buildLineGrades(weeks), front: buildLineGrades(weeks, { defense: true }) };
    },

    /** Every team's blocking numbers by week, for the Heatmap. */
    async weeks(query = {}) {
      const { season, weeks, complete } = await loadSeason(query);
      return { season, complete, teams: buildLineWeeks(weeks) };
    },
  };
}

export function createOffensiveLineRouter({ service, now = () => Date.now(), ...options } = {}) {
  const router = express.Router();
  const line = service ?? createOffensiveLineService({ now, ...options });
  const answer = (load) => async (req, res) => {
    try {
      const payload = await load(req.query);
      return sendCachedJson(req, res, {
        payload: { ok: true, ...payload },
        cacheControl: seasonCacheControl(payload.season, { complete: payload.complete, idle: true, nowMs: now() }),
      });
    } catch (error) {
      const status = error.statusCode ?? 500;
      return res.status(status).set('Cache-Control', 'no-store').json({
        ok: false,
        error: status >= 500 ? 'Offensive line stats are unavailable right now.' : error.message,
      });
    }
  };
  router.get('/offensive-line', answer((query) => line.line(query)));
  router.get('/offensive-line/weeks', answer((query) => line.weeks(query)));
  return router;
}
