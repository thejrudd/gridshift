// /api/statistics/players — data for the Statistics player dashboard.
//
//   GET /pools?season=2026&group=QB
//     League rank pools and team-week offense lines built from Sleeper's public
//     weekly stats. Finished weeks are persisted in SQLite and cached in RAM;
//     the current week refreshes every 15 minutes.
//
//   GET /season?season=2026&team=BUF&name=Josh%20Allen&position=QB&sleeperId=4984
//     One player's finished regular-season games: box line, team stats, win
//     probability, and every play he was credited on, attributed through the
//     Fantasy Live play path. Version-keyed gzipped snapshots are persisted in
//     SQLite with ETag and public Cache-Control headers.

import express from 'express';
import process from 'node:process';
import { buildLeaguePools, compactWeekRows, DASHBOARD_GROUPS, selectGroupPools } from '../src/utils/playerSeason/leaguePools.js';
import { buildPlayerGame, identityName, pickReferencedPeople } from '../src/utils/playerSeason/playerSeasonGames.js';
import { positionGroup } from '../src/utils/playerMetrics.js';
import { getTeamAbbr, isFinalGame, normalizeName } from '../src/utils/liveScoringFeed.js';
import { computeEtag, sendCachedJson } from './httpCache.js';
import {
  computeScheduleAwareGamesTtlMs,
  fetchStatisticsScoresGames,
  isCompletedSeason,
  seasonCacheControl,
} from './statisticsScoresHandlers.js';
import { createBuiltGameCache, createFinishedGameDetailStore, isSettledFinalDetail } from './finishedGameDetails.js';

const SLEEPER_STATS_BASE = 'https://api.sleeper.com/stats/nfl';
const SLEEPER_STATE_URL = 'https://api.sleeper.app/v1/state/nfl';
const REGULAR_SEASON_WEEKS = 18;
const CURRENT_WEEK_TTL_MS = 15 * 60_000;
const STATE_TTL_MS = 10 * 60_000;
const SCHEDULE_IDLE_TTL_MS = 45 * 60_000;
const MAX_GAME_ENTRIES = 600;
const DETAIL_CONCURRENCY = 3;
const WEEK_CONCURRENCY = 4;
const MIN_SEASON = 2022;

const isFinal = (game) => isFinalGame(game);

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function parseSeason(value) {
  const season = Number.parseInt(String(value ?? ''), 10);
  const latest = new Date().getUTCFullYear() + 1;
  if (!Number.isInteger(season) || season < MIN_SEASON || season > latest) {
    throw badRequest(`A season from ${MIN_SEASON} on is required.`);
  }
  return season;
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

export function createPlayerSeasonService({
  fetchImpl = globalThis.fetch,
  gateway,
  snapshotStore,
  archive = null,
  statsStore = null,
  env = process.env,
  now = () => Date.now(),
  // Shared with the team dashboard so each finished game is held once.
  gameDetails = createFinishedGameDetailStore({ gateway, snapshotStore, archive, env }),
} = {}) {
  const weekCache = new Map(); // `${season}:${week}` -> { rows, fetchedAt, final }
  const poolCache = new Map(); // season -> { key, pools }
  const builtGames = createBuiltGameCache({ maxEntries: MAX_GAME_ENTRIES }); // finished, settled games per subject
  const inFlight = new Map();
  let nflState = null;

  async function getJson(url) {
    const response = await fetchImpl(url, { headers: { Accept: 'application/json' } });
    if (!response?.ok) {
      const error = new Error(`Sleeper stats request failed: ${response?.status ?? 'network'}`);
      error.statusCode = 502;
      throw error;
    }
    return response.json();
  }

  function coalesce(key, task) {
    if (inFlight.has(key)) return inFlight.get(key);
    const pending = task().finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
    return pending;
  }

  async function getNflState() {
    if (nflState && now() - nflState.fetchedAt < STATE_TTL_MS) return nflState.value;
    try {
      const value = await getJson(SLEEPER_STATE_URL);
      nflState = { value, fetchedAt: now() };
      return value;
    } catch (error) {
      if (nflState) return nflState.value;
      throw error;
    }
  }

  // Weeks of the season that have stats: every week of a past season, and up
  // to the current week (inclusive, so games already played this week count).
  async function seasonWeeks(season) {
    const state = await getNflState();
    const stateSeason = Number(state?.season);
    if (season < stateSeason) return { weeks: REGULAR_SEASON_WEEKS, current: null };
    if (season > stateSeason) return { weeks: 0, current: null };
    const week = String(state?.season_type) === 'regular'
      ? Number(state?.week) || 0
      : (String(state?.season_type) === 'post' ? REGULAR_SEASON_WEEKS : 0);
    return { weeks: Math.min(REGULAR_SEASON_WEEKS, week), current: String(state?.season_type) === 'regular' ? week : null };
  }

  async function getWeekRows(season, week, isCurrent) {
    const key = `${season}:${week}`;
    const cached = weekCache.get(key);
    if (cached && (cached.final || now() - cached.fetchedAt < CURRENT_WEEK_TTL_MS)) return cached.rows;

    const stored = statsStore?.getSleeperWeek?.(season, week) ?? null;
    if (stored && (stored.final || (!isCurrent && isCompletedSeason(season, now())) || now() - stored.fetchedAt < CURRENT_WEEK_TTL_MS)) {
      weekCache.set(key, { rows: stored.rows, fetchedAt: stored.fetchedAt, final: stored.final || !isCurrent });
      return stored.rows;
    }

    return coalesce(`week:${key}`, async () => {
      try {
        const raw = await getJson(`${SLEEPER_STATS_BASE}/${season}/${week}?season_type=regular`);
        const rows = compactWeekRows(Array.isArray(raw) ? raw : []);
        const final = !isCurrent;
        const fetchedAt = now();
        weekCache.set(key, { rows, fetchedAt, final });
        if (statsStore) {
          try {
            statsStore.putSleeperWeek(season, week, rows, { final });
          } catch {
            // Persistence failure never blocks serving the rows.
          }
        }
        return rows;
      } catch (error) {
        if (cached) return cached.rows;
        if (stored?.rows) return stored.rows;
        throw error;
      }
    });
  }

  async function getSeasonWeeks(season) {
    const { weeks, current } = await seasonWeeks(season);
    const list = Array.from({ length: weeks }, (_, index) => index + 1);
    const rows = await mapWithConcurrency(list, WEEK_CONCURRENCY, (week) => getWeekRows(season, week, week === current));
    return list.map((week, index) => ({
      week,
      rows: rows[index],
      fetchedAt: weekCache.get(`${season}:${week}`)?.fetchedAt ?? 0,
    }));
  }

  async function warmCompletedWeeks(season) {
    const { weeks, current } = await seasonWeeks(season);
    const maxDoneWeek = current ? Math.max(0, current - 1) : weeks;
    const list = Array.from({ length: maxDoneWeek }, (_, index) => index + 1);
    if (!list.length) return 0;
    await mapWithConcurrency(list, 2, (week) => getWeekRows(season, week, false));
    return list.length;
  }

  async function getPools(season) {
    const weeks = await getSeasonWeeks(season);
    const key = weeks.map(({ week, fetchedAt }) => `${week}:${fetchedAt ?? 0}`).join(',');
    const cached = poolCache.get(season);
    if (cached?.key === key) return { pools: cached.pools, key };
    const pools = buildLeaguePools(weeks);
    poolCache.set(season, { key, pools });
    return { pools, key };
  }

  function validatePlayerSeasonQuery(query = {}) {
    const season = parseSeason(query.season);
    const team = String(query.team ?? '').trim();
    const name = String(query.name ?? '').trim();
    const position = String(query.position ?? '').trim().toUpperCase();
    if (!/^[A-Za-z]{2,3}$/.test(team)) throw badRequest('A team abbreviation is required.');
    if (!name || name.length > 80) throw badRequest('A player name is required.');
    if (!/^[A-Z/]{1,4}$/.test(position)) throw badRequest('A position is required.');
    const sleeperId = /^\d{1,8}$/.test(String(query.sleeperId ?? '')) ? String(query.sleeperId) : null;
    return { season, team, name, position, sleeperId };
  }

  function resolvePlayerWeekMapping({ weeks, team, name, position, sleeperId }) {
    const requestedTeam = getTeamAbbr(team);
    let resolvedSleeperId = sleeperId;
    if (!resolvedSleeperId) {
      const want = identityName(name);
      const candidates = weeks.flatMap(({ rows }) => rows)
        .filter((row) => identityName(`${row.player.first_name} ${row.player.last_name}`) === want);
      const match = candidates.find((row) => getTeamAbbr(row.team) === requestedTeam)
        ?? candidates.find((row) => positionGroup(row.player.position) === positionGroup(position));
      resolvedSleeperId = match?.player_id ?? null;
    }
    const rowsByWeek = new Map(weeks.map(({ week, rows }) => [
      week,
      resolvedSleeperId ? rows.find((row) => row.player_id === String(resolvedSleeperId)) ?? null : null,
    ]));
    const sleeperPosition = [...rowsByWeek.values()].find(Boolean)?.player.position ?? null;
    const teamByWeek = new Map([...rowsByWeek].filter(([, row]) => row?.team).map(([week, row]) => [week, getTeamAbbr(row.team)]));
    const seasonTeams = new Set(teamByWeek.size ? teamByWeek.values() : [requestedTeam]);
    const teamFor = (game) => teamByWeek.get(Number(game.week)) ?? (teamByWeek.size ? null : requestedTeam);
    return { requestedTeam, resolvedSleeperId, rowsByWeek, sleeperPosition, seasonTeams, teamFor };
  }

  function computePlayerSeasonVersion({ season, weeks, finals, resolvedSleeperId, verified }) {
    const weeksSig = weeks.map((w) => `${w.week}:${w.fetchedAt ?? 0}`).join(',');
    const gamesSig = finals.map((g) => `${g.id}:${g.home_team_score ?? ''}:${g.visitor_team_score ?? ''}`).join(',');
    return computeEtag(`${season}|${resolvedSleeperId ?? ''}|${weeksSig}|${gamesSig}|v:${verified ? 1 : 0}`)
      .replace(/"/g, '');
  }

  async function buildPlayerSeason({
    season,
    team,
    name,
    position,
    sleeperId,
    preloadedWeeks = null,
    preloadedWeeksFailed = false,
    preloadedGamesPayload = null,
  }) {
    let weeksFailed = preloadedWeeksFailed;
    const [weeks, gamesPayload] = preloadedWeeks != null && preloadedGamesPayload != null
      ? [preloadedWeeks, preloadedGamesPayload]
      : await Promise.all([
        preloadedWeeks != null
          ? Promise.resolve(preloadedWeeks)
          : getSeasonWeeks(season).catch(() => { weeksFailed = true; return []; }),
        preloadedGamesPayload != null
          ? Promise.resolve(preloadedGamesPayload)
          : fetchStatisticsScoresGames({ season, phase: 'regular', gateway, env, statsStore, now }),
      ]);

    const {
      requestedTeam,
      resolvedSleeperId,
      rowsByWeek,
      sleeperPosition,
      seasonTeams,
      teamFor,
    } = resolvePlayerWeekMapping({ weeks, team, name, position, sleeperId });

    const teamGames = (gamesPayload.games ?? [])
      .filter((game) => {
        const sides = [game.home_team?.abbreviation, game.visitor_team?.abbreviation].map(getTeamAbbr);
        const weekTeam = teamFor(game);
        return weekTeam ? sides.includes(weekTeam) : (!isFinal(game) && sides.some((side) => seasonTeams.has(side)));
      })
      .sort((left, right) => String(left.date).localeCompare(String(right.date)));
    const finals = teamGames.filter(isFinal);

    const built = await mapWithConcurrency(finals, DETAIL_CONCURRENCY, async (game) => {
      const gameTeam = teamFor(game);
      const subject = { name, team: gameTeam, position };
      const key = `${game.id}|${gameTeam}|${normalizeName(name)}`;
      const cachedGame = builtGames.get(key);
      if (cachedGame !== undefined) return { result: cachedGame, settled: true };
      return builtGames.coalesce(key, async () => {
        const detail = await gameDetails.get({ gameId: game.id, phase: 'regular' });
        const result = buildPlayerGame(detail, subject);
        // A game whose plays or box scores have not landed yet is not cached, so a retry can fill it in.
        if (result) result.game.team = gameTeam;
        const settled = isSettledFinalDetail(detail);
        if (result && settled) builtGames.set(key, result);
        return { result, settled };
      });
    });

    const results = built.map(({ result }) => result).filter(Boolean);
    const people = Object.assign({}, ...results.map((result) => result.people));
    const games = results.map((result) => result.game);
    const subjectRow = results.find((result) => result.subjectId != null);

    // Per-game snap counts from the same Sleeper weekly rows the pools use.
    for (const game of games) {
      const stats = rowsByWeek.get(Number(game.week))?.stats;
      if (!stats) continue;
      game.snaps = {
        off: stats.off_snp ?? null,
        teamOff: stats.tm_off_snp ?? null,
        def: stats.def_snp ?? null,
        teamDef: stats.tm_def_snp ?? null,
      };
    }

    const complete = !weeksFailed && teamGames.length > 0 && built.every(({ settled }) => settled);
    const nowMs = now();
    const idle = computeScheduleAwareGamesTtlMs(gamesPayload.games ?? [], nowMs) >= SCHEDULE_IDLE_TTL_MS;
    const version = computePlayerSeasonVersion({
      season,
      weeks,
      finals,
      resolvedSleeperId,
      verified: isCompletedSeason(season, nowMs),
    });

    return {
      payload: {
        season,
        team: games.at(-1)?.team ?? requestedTeam,
        subject: subjectRow ? { id: subjectRow.subjectId, ...subjectRow.subjectBio } : null,
        sleeperId: resolvedSleeperId,
        // Rank pools follow Sleeper's position, which can differ from ESPN's (an edge rusher listed as LB).
        rankGroup: sleeperPosition ? positionGroup(sleeperPosition) : null,
        games,
        people: pickReferencedPeople(games, people),
        remaining: teamGames.length - finals.length,
        coverage: { plays: games.some((game) => game.plays.length > 0) },
        // False when Sleeper's weeks failed, a finished game's plays or box
        // scores had not landed, or there is no game list (no provider key, or
        // the provider unreachable): the payload is then only cached briefly,
        // whatever the season, so it fills in once the games arrive.
        complete,
      },
      version,
      idle,
    };
  }

  return {
    warmCompletedWeeks,

    async pools({ season, group }) {
      const parsedSeason = parseSeason(season);
      const parsedGroup = String(group ?? '').toUpperCase();
      if (!DASHBOARD_GROUPS.includes(parsedGroup)) throw badRequest('A dashboard position group is required.');
      const { pools } = await getPools(parsedSeason);
      return { season: parsedSeason, group: parsedGroup, ...selectGroupPools(pools, parsedGroup) };
    },

    async poolsWithMeta({ season, group }) {
      const parsedSeason = parseSeason(season);
      const parsedGroup = String(group ?? '').toUpperCase();
      if (!DASHBOARD_GROUPS.includes(parsedGroup)) throw badRequest('A dashboard position group is required.');
      const nowMs = now();
      const completed = isCompletedSeason(parsedSeason, nowMs);
      const scopeKey = `${parsedSeason}:${parsedGroup}`;
      const existing = statsStore?.getSnapshot?.('player-pools', scopeKey) ?? null;
      if (existing?.verified && completed) {
        return { snapshot: existing, payload: null, season: parsedSeason, complete: true, idle: true };
      }
      const { pools, key } = await getPools(parsedSeason);
      const version = computeEtag(`${parsedSeason}|${parsedGroup}|${key}|v:${completed ? 1 : 0}`).replace(/"/g, '');
      if (existing && existing.version === version) {
        return { snapshot: existing, payload: null, season: parsedSeason, complete: true, idle: true };
      }
      const selected = selectGroupPools(pools, parsedGroup);
      const complete = Object.values(selected?.pools ?? {}).some((rows) => Array.isArray(rows) && rows.length > 0)
        || (selected?.teamWeeks && Object.keys(selected.teamWeeks).length > 0);
      const wrapped = { ok: true, season: parsedSeason, group: parsedGroup, ...selected };
      let snapshot = null;
      if (statsStore && complete) {
        try {
          snapshot = statsStore.putSnapshot('player-pools', scopeKey, {
            season: parsedSeason,
            version,
            payload: wrapped,
            verified: completed,
          });
        } catch {
          snapshot = null;
        }
      }
      return { snapshot, payload: wrapped, season: parsedSeason, complete: true, idle: true };
    },

    async season(query = {}) {
      const params = validatePlayerSeasonQuery(query);
      const built = await buildPlayerSeason(params);
      return built.payload;
    },

    async seasonWithMeta(query = {}) {
      const params = validatePlayerSeasonQuery(query);
      const { season, team, name, position, sleeperId } = params;
      const nowMs = now();
      const completed = isCompletedSeason(season, nowMs);
      const requestedTeam = getTeamAbbr(team);
      const scopeKey = `${season}:${requestedTeam}:${sleeperId || normalizeName(name)}:${position}`;
      const existing = statsStore?.getSnapshot?.('player-season', scopeKey) ?? null;
      if (existing?.verified && completed) {
        return { snapshot: existing, payload: null, season, complete: true, idle: true };
      }

      let weeksFailed = false;
      const [weeks, gamesPayload] = await Promise.all([
        getSeasonWeeks(season).catch(() => { weeksFailed = true; return []; }),
        fetchStatisticsScoresGames({ season, phase: 'regular', gateway, env, statsStore, now }),
      ]);
      const idle = computeScheduleAwareGamesTtlMs(gamesPayload.games ?? [], nowMs) >= SCHEDULE_IDLE_TTL_MS;

      if (existing && !weeksFailed) {
        const { resolvedSleeperId, seasonTeams, teamFor } = resolvePlayerWeekMapping({
          weeks,
          team,
          name,
          position,
          sleeperId,
        });
        const finals = (gamesPayload.games ?? [])
          .filter((game) => {
            if (!isFinal(game)) return false;
            const sides = [game.home_team?.abbreviation, game.visitor_team?.abbreviation].map(getTeamAbbr);
            const weekTeam = teamFor(game);
            return weekTeam ? sides.includes(weekTeam) : sides.some((side) => seasonTeams.has(side));
          })
          .sort((left, right) => String(left.date).localeCompare(String(right.date)));
        const expectedVersion = computePlayerSeasonVersion({
          season,
          weeks,
          finals,
          resolvedSleeperId,
          verified: completed,
        });
        if (existing.version === expectedVersion) {
          return { snapshot: existing, payload: null, season, complete: true, idle };
        }
      }

      const { payload, version } = await buildPlayerSeason({
        ...params,
        preloadedWeeks: weeks,
        preloadedWeeksFailed: weeksFailed,
        preloadedGamesPayload: gamesPayload,
      });
      const wrapped = { ok: true, ...payload };
      let snapshot = null;
      if (statsStore && payload.complete) {
        try {
          snapshot = statsStore.putSnapshot('player-season', scopeKey, {
            season,
            version,
            payload: wrapped,
            verified: completed,
          });
        } catch {
          snapshot = null;
        }
      }
      return { snapshot, payload: wrapped, season, complete: payload.complete, idle };
    },
  };
}

export function createPlayerSeasonRouter(options = {}) {
  const router = express.Router();
  const now = options.now ?? (() => Date.now());
  const service = options.service ?? createPlayerSeasonService(options);
  const send = (metaMethod, plainMethod) => async (req, res) => {
    try {
      if (typeof service[metaMethod] === 'function') {
        const result = await service[metaMethod](req.query);
        return sendCachedJson(req, res, {
          payload: result.snapshot ? null : result.payload,
          gzipBody: result.snapshot?.bodyGz ?? null,
          etag: result.snapshot?.etag ?? null,
          cacheControl: seasonCacheControl(result.season, {
            complete: result.complete !== false,
            idle: Boolean(result.idle),
            nowMs: now(),
          }),
        });
      }
      const payload = await service[plainMethod](req.query);
      return sendCachedJson(req, res, {
        payload: { ok: true, ...payload },
        cacheControl: seasonCacheControl(payload.season, {
          complete: payload.complete !== false,
          nowMs: now(),
        }),
      });
    } catch (error) {
      const status = error.statusCode ?? 500;
      return res.status(status).set('Cache-Control', 'no-store').json({
        ok: false,
        error: status >= 500 ? 'Player season data is unavailable right now.' : error.message,
      });
    }
  };
  router.get('/pools', send('poolsWithMeta', 'pools'));
  router.get('/season', send('seasonWithMeta', 'season'));
  return router;
}
