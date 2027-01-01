// /api/statistics/teams — data for the Statistics team dashboard.
//
//   GET /season?season=2026&team=SEA
//     The team's finished regular-season games (box lines, team stats, quarter
//     scores, drive results, scoring plays) built from Statistics Scores game
//     details, its remaining schedule, every team's record, and league unit
//     ranks from all finished team-game stat lines. Weekly team stats derive
//     from already-archived game details or SQLite week rows before hitting
//     BALLDONTLIE, and completed snapshots are gzipped in SQLite with ETag
//     and public Cache-Control headers.
//
//   GET /plays?season=2026
//     Every team's play mix, adjusted ratings, and what it allows by play
//     type, and every QB, RB, WR, and TE's own splits (playInsightsService.js).

import express from 'express';
import process from 'node:process';
import { getTeamAbbr, isFinalGame } from '../src/utils/liveScoringFeed.js';
import {
  buildStandings,
  buildTeamGame,
  buildTeamRanks,
  upcomingGames,
} from '../src/utils/teamSeason/teamSeasonModel.js';
import { ESPN_CORE, getCurrentSeason } from '../src/utils/espnPlayerFetch.js';
import { computeEtag, sendCachedJson } from './httpCache.js';
import { ESPN_NFL_TEAM_IDS, normalizeNflTeamStatsTeam } from './nflTeamStatsHandlers.js';
import {
  BOX_SCORE_CORRECTION_WINDOW_MS,
  BOX_SCORE_REVALIDATE_MS,
  computeScheduleAwareGamesTtlMs,
  fetchStatisticsScoresGames,
  isCompletedSeason,
  seasonCacheControl,
} from './statisticsScoresHandlers.js';
import { createBuiltGameCache, createFinishedGameDetailStore, isSettledFinalDetail } from './finishedGameDetails.js';

const MIN_SEASON = 2022;
const DEPTH_CHART_TIMEOUT_MS = 8_000;
const DETAIL_CONCURRENCY = 3;
const MAX_GAME_ENTRIES = 400;
const TEAM_STATS_TTL_MS = 15 * 60_000;
const COMPLETED_SEASON_TTL_MS = 24 * 60 * 60_000;
const GAME_LENGTH_ESTIMATE_MS = 4 * 60 * 60_000;
const SCHEDULE_IDLE_TTL_MS = 45 * 60_000;
const DEPTH_CHART_TTL_MS = 60 * 60_000;
const ESPN_DEPTH_CHART_URL = (team) => `https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${team}/depthcharts`;

/**
 * ESPN's core depth chart in the shape of its site depth chart. Core lists all
 * receivers in one `wr` position with a slot number, and players by id only.
 */
export function normalizeCoreDepthChart(payload) {
  return (payload?.items ?? []).map((group) => {
    const positions = {};
    for (const [key, { position, athletes = [] }] of Object.entries(group.positions ?? {})) {
      const spots = key === 'wr' ? [...new Set(athletes.map(({ slot }) => slot))].sort((a, b) => a - b) : [null];
      spots.forEach((spot, index) => {
        positions[spot == null ? key : `wr${index + 1}`] = {
          position: { abbreviation: position?.abbreviation, displayName: position?.displayName },
          athletes: athletes
            .filter(({ slot }) => spot == null || slot === spot)
            .sort((a, b) => a.rank - b.rank)
            .map(({ athlete }) => ({ id: athlete?.$ref?.match(/athletes\/(\d+)/)?.[1] }))
            .filter(({ id }) => id),
        };
      });
    }
    return { id: group.id, name: group.name, positions };
  });
}

const isFinal = (game) => isFinalGame(game);

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function computeWeekEndMs(games = []) {
  const kickoffs = (Array.isArray(games) ? games : [])
    .map((game) => Date.parse(game?.date ?? ''))
    .filter(Number.isFinite);
  return kickoffs.length ? Math.max(...kickoffs) + GAME_LENGTH_ESTIMATE_MS : 0;
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

export function computeTeamSeasonVersion({
  season,
  team,
  finals = [],
  teamStatRowCount = 0,
  verified = false,
} = {}) {
  const gameSig = finals
    .map((game) => `${game.id}:${game.home_team_score ?? ''}:${game.visitor_team_score ?? ''}`)
    .join(',');
  return computeEtag(`${season}|${team}|${gameSig}|ts:${teamStatRowCount}|v:${verified ? 1 : 0}`)
    .replace(/"/g, '');
}

export function createTeamSeasonService({
  gateway,
  snapshotStore,
  archive = null,
  statsStore = null,
  env = process.env,
  fetcher = fetch,
  now = () => Date.now(),
  // Shared with the player dashboard so each finished game is held once.
  gameDetails = createFinishedGameDetailStore({ gateway, snapshotStore, archive, env }),
} = {}) {
  const builtGames = createBuiltGameCache({ maxEntries: MAX_GAME_ENTRIES }); // finished, settled games per subject
  const depthCache = new Map(); // ESPN team abbreviation -> { at, depthchart }

  function readArchivedWeekTeamStats(weekFinals) {
    if (!archive || !weekFinals.length) return null;
    const combined = [];
    for (const game of weekFinals) {
      const record = archive.get(`scores-detail:2:${game.id}`);
      const rows = record?.payload?.teamStats;
      if (!Array.isArray(rows) || rows.length === 0) return null;
      combined.push(...rows);
    }
    return combined;
  }

  async function fetchFullSeasonTeamStats(season, ttlMs) {
    if (!gateway?.supports?.('teamStats')) return [];
    const params = new URLSearchParams({ season_type: '2' });
    params.append('seasons[]', String(season));
    const result = await gateway.request({
      path: '/nfl/v1/team_stats',
      params,
      capability: 'teamStats',
      paginate: true,
      maxPages: 20,
      cacheTtlMs: ttlMs,
      staleTtlMs: 6 * 60 * 60_000,
      refreshAfterMs: ttlMs,
      freshnessKey: `team-stats-season:${season}:${ttlMs}`,
    });
    return { rows: result.payload?.data ?? [], stale: Boolean(result.freshness?.stale) };
  }

  async function leagueTeamStats(season, allGames = [], precomputed = null) {
    if (Array.isArray(precomputed)) return precomputed;
    const nowMs = now();
    const completed = isCompletedSeason(season, nowMs);

    if (!statsStore) {
      const { rows } = await fetchFullSeasonTeamStats(
        season,
        completed ? COMPLETED_SEASON_TTL_MS : TEAM_STATS_TTL_MS,
      ).catch((error) => { throw error; }) ?? { rows: [] };
      return rows ?? [];
    }

    const finalsByWeek = new Map();
    const allByWeek = new Map();
    const weekByGameId = new Map();
    for (const game of allGames) {
      if (game?.postseason) continue;
      const wk = Number(game?.week) || 1;
      if (!allByWeek.has(wk)) allByWeek.set(wk, []);
      allByWeek.get(wk).push(game);
      if (game?.id != null) weekByGameId.set(Number(game.id), wk);
      if (isFinal(game)) {
        if (!finalsByWeek.has(wk)) finalsByWeek.set(wk, []);
        finalsByWeek.get(wk).push(game);
      }
    }
    if (finalsByWeek.size === 0) return [];

    // Fast path for completed seasons already stored week-by-week in SQLite.
    if (completed) {
      const storedWeeks = statsStore.getSeasonWeekTeamStats(season);
      const byStoredWeek = new Map(storedWeeks.map((entry) => [entry.week, entry]));
      if ([...finalsByWeek.keys()].every((wk) => byStoredWeek.get(wk)?.verified)) {
        return storedWeeks.flatMap((entry) => entry.rows);
      }
      // Try deriving any missing weeks from finished-game archive before hitting BDL.
      const missingWeeks = [...finalsByWeek.keys()].filter((wk) => !byStoredWeek.get(wk)?.verified);
      for (const wk of missingWeeks) {
        const weekFinals = finalsByWeek.get(wk);
        const derived = readArchivedWeekTeamStats(weekFinals);
        if (derived) {
          const endedAt = computeWeekEndMs(allByWeek.get(wk) ?? weekFinals);
          statsStore.putWeekTeamStats({
            season,
            week: wk,
            rows: derived,
            gameCount: weekFinals.length,
            gameEndedAt: endedAt,
            verified: true,
          });
          byStoredWeek.set(wk, { week: wk, verified: true, rows: derived });
        }
      }
      if ([...finalsByWeek.keys()].every((wk) => byStoredWeek.get(wk)?.verified)) {
        return [...byStoredWeek.values()].flatMap((entry) => entry.rows);
      }
      if (!gateway?.supports?.('teamStats')) {
        return [...byStoredWeek.values()].flatMap((entry) => entry.rows);
      }
      const fetched = await fetchFullSeasonTeamStats(season, COMPLETED_SEASON_TTL_MS);
      const allRows = fetched?.rows ?? [];
      if (!fetched?.stale && allRows.length > 0) {
        const grouped = new Map();
        for (const row of allRows) {
          const wk = Number(row?.game?.week ?? weekByGameId.get(Number(row?.game?.id))) || 1;
          if (!grouped.has(wk)) grouped.set(wk, []);
          grouped.get(wk).push(row);
        }
        for (const [wk, weekRows] of grouped.entries()) {
          const weekFinals = finalsByWeek.get(wk) ?? [];
          statsStore.putWeekTeamStats({
            season,
            week: wk,
            rows: weekRows,
            gameCount: weekFinals.length,
            gameEndedAt: computeWeekEndMs(allByWeek.get(wk) ?? weekFinals),
            verified: true,
          });
        }
      }
      return allRows;
    }

    // Current regular season: reuse verified weeks, recheck within window,
    // derive completed weeks from archive, and only request missing week game IDs.
    const combinedRows = [];
    for (const [wk, weekFinals] of [...finalsByWeek.entries()].sort((a, b) => a[0] - b[0])) {
      const weekAllGames = allByWeek.get(wk) ?? weekFinals;
      const allWeekFinal = weekAllGames.length > 0 && weekAllGames.every(isFinal);
      const endedAt = allWeekFinal ? computeWeekEndMs(weekAllGames) : 0;
      const settled = allWeekFinal && endedAt > 0 && nowMs - endedAt >= BOX_SCORE_CORRECTION_WINDOW_MS;

      const stored = statsStore.getWeekTeamStats(season, wk);
      const storedFresh = stored && stored.gameCount >= weekFinals.length && (
        stored.verified
        || (allWeekFinal && !settled && nowMs - stored.fetchedAt < BOX_SCORE_REVALIDATE_MS)
        || (!allWeekFinal && nowMs - stored.fetchedAt < TEAM_STATS_TTL_MS)
      );
      if (storedFresh) {
        combinedRows.push(...stored.rows);
        continue;
      }

      const derived = readArchivedWeekTeamStats(weekFinals);
      if (derived) {
        statsStore.putWeekTeamStats({
          season,
          week: wk,
          rows: derived,
          gameCount: weekFinals.length,
          gameEndedAt: endedAt,
          verified: settled,
        });
        combinedRows.push(...derived);
        continue;
      }

      if (!gateway?.supports?.('teamStats')) {
        if (stored?.rows) combinedRows.push(...stored.rows);
        continue;
      }

      const gameIds = weekFinals.map((game) => game.id).filter(Boolean);
      if (!gameIds.length) continue;
      const params = new URLSearchParams({ season_type: '2' });
      for (const id of gameIds) params.append('game_ids[]', String(id));
      const ttlMs = allWeekFinal ? BOX_SCORE_REVALIDATE_MS : TEAM_STATS_TTL_MS;
      const weekResult = await gateway.request({
        path: '/nfl/v1/team_stats',
        params,
        capability: 'teamStats',
        paginate: true,
        maxPages: 10,
        cacheTtlMs: ttlMs,
        staleTtlMs: 6 * 60 * 60_000,
        refreshAfterMs: ttlMs,
        freshnessKey: `team-stats-week:${season}:${wk}:${gameIds.length}:${ttlMs}`,
      });
      const weekRows = weekResult.payload?.data ?? [];
      if (!weekResult.freshness?.stale && weekRows.length > 0) {
        statsStore.putWeekTeamStats({
          season,
          week: wk,
          rows: weekRows,
          gameCount: weekFinals.length,
          gameEndedAt: endedAt,
          verified: settled,
        });
      }
      combinedRows.push(...weekRows);
    }
    return combinedRows;
  }

  function validateSeasonTeamQuery(query = {}) {
    const season = Number.parseInt(String(query.season ?? ''), 10);
    if (!Number.isInteger(season) || season < MIN_SEASON || season > new Date().getUTCFullYear() + 1) {
      throw badRequest(`A season from ${MIN_SEASON} on is required.`);
    }
    const rawTeam = String(query.team ?? '').trim();
    if (!/^[A-Za-z]{2,3}$/.test(rawTeam)) throw badRequest('A team abbreviation is required.');
    return { season, team: getTeamAbbr(rawTeam) };
  }

  async function buildSeasonPayload({ season, team, gamesPayload = null, precomputedTeamStatRows = null }) {
    const resolvedGamesPayload = gamesPayload ?? await fetchStatisticsScoresGames({
      season,
      phase: 'regular',
      gateway,
      env,
      statsStore,
      now,
    });
    const allGames = (resolvedGamesPayload.games ?? []).filter((game) => !game.postseason);
    const teamMatches = (game) => [game.home_team?.abbreviation, game.visitor_team?.abbreviation].map(getTeamAbbr).includes(team);
    if (!allGames.some(teamMatches)) {
      throw badRequest('That team has no games this season.');
    }
    const finals = allGames
      .filter((game) => isFinal(game) && teamMatches(game))
      .sort((left, right) => String(left.date).localeCompare(String(right.date)));

    let teamStatsFailed = false;
    const [built, teamStatRows] = await Promise.all([
      mapWithConcurrency(finals, DETAIL_CONCURRENCY, async (game) => {
        const key = `${game.id}|${team}`;
        const cachedGame = builtGames.get(key);
        if (cachedGame !== undefined) return { result: cachedGame, settled: true };
        return builtGames.coalesce(key, async () => {
          const detail = await gameDetails.get({ gameId: game.id, phase: 'regular' });
          const result = buildTeamGame(detail, team);
          // Games whose plays or box scores have not landed are rebuilt on the next request.
          const settled = isSettledFinalDetail(detail);
          if (result && settled) builtGames.set(key, result);
          return { result, settled };
        });
      }),
      leagueTeamStats(season, allGames, precomputedTeamStatRows).catch(() => { teamStatsFailed = true; return []; }),
    ]);

    const { teams, standings } = buildStandings(allGames);
    const { ranks, leagueGames } = buildTeamRanks(allGames, teamStatRows);
    const complete = !teamStatsFailed && built.every(({ settled }) => settled);
    const nowMs = now();
    const version = computeTeamSeasonVersion({
      season,
      team,
      finals,
      teamStatRowCount: teamStatRows.length,
      verified: isCompletedSeason(season, nowMs),
    });
    const idle = computeScheduleAwareGamesTtlMs(allGames, nowMs) >= SCHEDULE_IDLE_TTL_MS;
    return {
      payload: {
        season,
        team,
        teams,
        games: built.map(({ result }) => result).filter(Boolean),
        schedule: upcomingGames(allGames, team),
        standings,
        ranks,
        leagueGames,
        // False when the league team stats failed or a finished game's plays
        // had not landed: the payload is then only cached briefly.
        complete,
      },
      allGames,
      finals,
      teamStatRows,
      version,
      idle,
    };
  }

  return {
    // ESPN's site host can refuse the server's network, so the core API comes first.
    async depthChart(query = {}) {
      const team = String(query.team ?? '').trim().toLowerCase();
      const teamId = ESPN_NFL_TEAM_IDS[normalizeNflTeamStatsTeam(team)];
      if (!teamId) throw badRequest('A team abbreviation is required.');
      const cached = depthCache.get(team);
      if (cached && now() - cached.at < DEPTH_CHART_TTL_MS) return { team, depthchart: cached.depthchart };
      const season = getCurrentSeason(new Date(now()));
      const sources = [
        [`${ESPN_CORE}/seasons/${season}/teams/${teamId}/depthcharts?lang=en&region=us`, normalizeCoreDepthChart],
        [ESPN_DEPTH_CHART_URL(team), (body) => body?.depthchart ?? []],
      ];
      for (const [url, read] of sources) {
        try {
          const response = await fetcher(url, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(DEPTH_CHART_TIMEOUT_MS),
          });
          const depthchart = response.ok ? read(await response.json()) : [];
          if (depthchart.length) {
            depthCache.set(team, { at: now(), depthchart });
            return { team, depthchart };
          }
        } catch {
          // The next source, or the last good chart, answers instead.
        }
      }
      if (cached) return { team, depthchart: cached.depthchart };
      const error = new Error('ESPN did not return a depth chart.');
      error.statusCode = 502;
      throw error;
    },

    async season(query = {}) {
      const { season, team } = validateSeasonTeamQuery(query);
      const built = await buildSeasonPayload({ season, team });
      return built.payload;
    },

    async seasonWithMeta(query = {}) {
      const { season, team } = validateSeasonTeamQuery(query);
      const nowMs = now();
      const completed = isCompletedSeason(season, nowMs);
      const scopeKey = `${season}:${team}`;
      const existing = statsStore?.getSnapshot?.('team-season', scopeKey) ?? null;
      if (existing?.verified && completed) {
        return { snapshot: existing, payload: null, season, complete: true, idle: true };
      }

      const gamesPayload = await fetchStatisticsScoresGames({
        season,
        phase: 'regular',
        gateway,
        env,
        statsStore,
        now,
      });
      const allGames = (gamesPayload.games ?? []).filter((game) => !game.postseason);
      const teamMatches = (game) => [game.home_team?.abbreviation, game.visitor_team?.abbreviation].map(getTeamAbbr).includes(team);
      if (!allGames.some(teamMatches)) {
        throw badRequest('That team has no games this season.');
      }
      const finals = allGames
        .filter((game) => isFinal(game) && teamMatches(game))
        .sort((left, right) => String(left.date).localeCompare(String(right.date)));

      let precomputedTeamStatRows = null;
      let teamStatsFailed = false;
      try {
        precomputedTeamStatRows = await leagueTeamStats(season, allGames);
      } catch {
        teamStatsFailed = true;
      }

      if (existing && !teamStatsFailed) {
        const expectedVersion = computeTeamSeasonVersion({
          season,
          team,
          finals,
          teamStatRowCount: precomputedTeamStatRows?.length ?? 0,
          verified: completed,
        });
        if (existing.version === expectedVersion) {
          const idle = computeScheduleAwareGamesTtlMs(allGames, nowMs) >= SCHEDULE_IDLE_TTL_MS;
          return { snapshot: existing, payload: null, season, complete: true, idle };
        }
      }

      const { payload, version, idle } = await buildSeasonPayload({
        season,
        team,
        gamesPayload,
        precomputedTeamStatRows: teamStatsFailed ? null : precomputedTeamStatRows,
      });
      const wrapped = { ok: true, ...payload };
      let snapshot = null;
      if (statsStore && payload.complete) {
        try {
          snapshot = statsStore.putSnapshot('team-season', scopeKey, {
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

    async buildAndStoreTeamSnapshots({ season, games = null, teamStatRows = null } = {}) {
      const parsedSeason = Number(season);
      if (!Number.isInteger(parsedSeason) || parsedSeason < MIN_SEASON) return 0;
      const gamesPayload = games
        ? { games }
        : await fetchStatisticsScoresGames({ season: parsedSeason, phase: 'regular', gateway, env, statsStore, now });
      const allGames = (gamesPayload.games ?? []).filter((game) => !game.postseason);
      if (!allGames.length || !statsStore) return 0;

      const resolvedTeamStatRows = Array.isArray(teamStatRows)
        ? teamStatRows
        : await leagueTeamStats(parsedSeason, allGames);
      const teams = [...new Set(
        allGames.flatMap((game) => [
          getTeamAbbr(game.home_team?.abbreviation ?? ''),
          getTeamAbbr(game.visitor_team?.abbreviation ?? ''),
        ]).filter(Boolean),
      )].sort();

      let stored = 0;
      const completed = isCompletedSeason(parsedSeason, now());
      for (const team of teams) {
        const { payload, version } = await buildSeasonPayload({
          season: parsedSeason,
          team,
          gamesPayload,
          precomputedTeamStatRows: resolvedTeamStatRows,
        });
        if (!payload.complete) continue;
        statsStore.putSnapshot('team-season', `${parsedSeason}:${team}`, {
          season: parsedSeason,
          version,
          payload: { ok: true, ...payload },
          verified: completed,
        });
        stored += 1;
      }
      return stored;
    },

    leagueTeamStats,
  };
}

export function createTeamSeasonRouter(options = {}) {
  const router = express.Router();
  const now = options.now ?? (() => Date.now());
  const service = options.service ?? createTeamSeasonService(options);
  router.get('/depth-chart', async (req, res) => {
    try {
      const payload = await service.depthChart(req.query);
      return sendCachedJson(req, res, {
        payload: { ok: true, ...payload },
        cacheControl: 'public, max-age=900, s-maxage=3600, stale-while-revalidate=3600',
      });
    } catch (error) {
      const status = error.statusCode ?? 500;
      return res.status(status).set('Cache-Control', 'no-store').json({
        ok: false,
        error: status >= 500 ? 'The depth chart is unavailable right now.' : error.message,
      });
    }
  });
  router.get('/plays', async (req, res) => {
    try {
      if (!options.playInsights) return res.set('Cache-Control', 'no-store').json({ ok: true, available: false });
      const result = await options.playInsights.seasonWithMeta(req.query);
      return sendCachedJson(req, res, {
        payload: result.snapshot ? null : result.payload,
        gzipBody: result.snapshot?.bodyGz ?? null,
        etag: result.snapshot?.etag ?? null,
        cacheControl: seasonCacheControl(result.season, { complete: result.complete, nowMs: now() }),
      });
    } catch (error) {
      const status = error.statusCode ?? 500;
      return res.status(status).set('Cache-Control', 'no-store').json({
        ok: false,
        error: status >= 500 ? 'Play type data is unavailable right now.' : error.message,
      });
    }
  });
  router.get('/season', async (req, res) => {
    try {
      if (typeof service.seasonWithMeta === 'function') {
        const result = await service.seasonWithMeta(req.query);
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
      const payload = await service.season(req.query);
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
        error: status >= 500 ? 'Team season data is unavailable right now.' : error.message,
      });
    }
  });
  return router;
}
