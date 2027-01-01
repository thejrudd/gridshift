import express from 'express';
import process from 'node:process';
import { createBalldontlieGateway } from './balldontlieGateway.js';
import { readThroughFinishedArchive } from './finishedGameArchive.js';
import { computeEtag, sendCachedJson } from './httpCache.js';
import { createLiveGameSnapshotStore } from './liveGameSnapshots.js';
import { createPublicRequestGuard } from './publicRequestGuard.js';
import { isNflSeasonCompleted } from '../src/utils/nflSeason.js';
import { isNflGameActive } from '../src/utils/nflGameStatus.js';
import { isFinalGame } from '../src/utils/liveScoringFeed.js';
import {
  POSTSEASON_PHASE,
  SUPER_BOWL_ROUND,
  fetchPostseasonRoundScoreboard,
  getPostseasonFeedWeeks,
  getPostseasonRound,
} from '../src/utils/nflPostseason.js';
import { countTimeoutsRemaining } from '../src/utils/playByPlay/timeoutCounts.js';

const ESPN_NFL_SCOREBOARD_URL = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';
const DEFAULT_PER_PAGE = 100;
const SCORE_CACHE_TTL_MS = 30_000;
const SCHEDULE_LIVE_TTL_MS = 60_000;
const SCHEDULE_PREGAME_TTL_MS = 5 * 60_000;
const SCHEDULE_IDLE_TTL_MS = 45 * 60_000;
const GAME_LENGTH_ESTIMATE_MS = 4 * 60 * 60_000;
const ABANDONED_WEEK_MS = 2 * 24 * 60 * 60_000;
// Finished games' box scores can still be corrected for about a week; inside
// that window a stored copy is rechecked every 6 hours, then kept for good.
export const BOX_SCORE_CORRECTION_WINDOW_MS = 7 * 24 * 60 * 60_000;
export const BOX_SCORE_REVALIDATE_MS = 6 * 60 * 60_000;
// A completed season's game list cannot change, so it is held for a day.
const COMPLETED_SEASON_TTL_MS = 24 * 60 * 60_000;
const ESPN_SCORE_CACHE_TTL_MS = 6_000;
const ESPN_SCORE_CACHE = new Map();
const ESPN_SCORE_IN_FLIGHT = new Map();
// After ESPN refuses this server (403) or limits it (429), no request asks it for
// this long. Browsers ask ESPN themselves.
const ESPN_SCORE_PAUSE_MS = { 403: 15 * 60_000, 429: 60_000 };
const espnScoreRefusal = { until: 0, statusCode: null };

export function resetEspnScoreboardPause() {
  espnScoreRefusal.until = 0;
  espnScoreRefusal.statusCode = null;
}

function espnScoreboardError(statusCode) {
  const error = new Error(`ESPN scoreboard returned ${statusCode}.`);
  error.statusCode = statusCode;
  return error;
}
const GATEWAYS_BY_FETCHER = new WeakMap();
const SNAPSHOT_STORES_BY_GATEWAY = new WeakMap();
const STATISTICS_SCORES_SOURCES = Object.freeze({
  FIXTURE: 'fixture',
  ESPN: 'espn',
  BALLDONTLIE: 'balldontlie',
});
const STATISTICS_SCORES_SOURCE_VALUES = new Set(Object.values(STATISTICS_SCORES_SOURCES));
const STATISTICS_SCORES_PHASES = Object.freeze({
  PRESEASON: 'preseason',
  REGULAR: 'regular',
  POSTSEASON: POSTSEASON_PHASE,
});
const STATISTICS_SCORES_PHASE_VALUES = new Set(Object.values(STATISTICS_SCORES_PHASES));
const SEASON_TYPES = Object.freeze({
  [STATISTICS_SCORES_PHASES.PRESEASON]: 1,
  [STATISTICS_SCORES_PHASES.REGULAR]: 2,
  [STATISTICS_SCORES_PHASES.POSTSEASON]: 3,
});

function hasValue(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function parseSeason(value) {
  const season = Number.parseInt(String(value ?? ''), 10);
  return Number.isInteger(season) && season >= 1999 && season <= 2200 ? season : null;
}

function normalizeSource(value) {
  const source = String(value ?? '').trim().toLowerCase();
  return STATISTICS_SCORES_SOURCE_VALUES.has(source) ? source : null;
}

function normalizePhase(value) {
  const phase = String(value ?? '').trim().toLowerCase();
  return STATISTICS_SCORES_PHASE_VALUES.has(phase) ? phase : STATISTICS_SCORES_PHASES.REGULAR;
}

function parseWeek(value) {
  const week = Number.parseInt(String(value ?? ''), 10);
  return Number.isInteger(week) && week >= 1 && week <= 22 ? week : null;
}

function parseGameId(value) {
  const gameId = Number.parseInt(String(value ?? ''), 10);
  return Number.isInteger(gameId) && gameId > 0 ? gameId : null;
}

function getSeasonType(phase) {
  return SEASON_TYPES[normalizePhase(phase)];
}

function resolveGateway({ gateway, fetcher = fetch, env = process.env } = {}) {
  if (gateway) return gateway;
  let byEnv = GATEWAYS_BY_FETCHER.get(fetcher);
  if (!byEnv) {
    byEnv = new WeakMap();
    GATEWAYS_BY_FETCHER.set(fetcher, byEnv);
  }
  let resolved = byEnv.get(env);
  if (!resolved) {
    resolved = createBalldontlieGateway({ fetcher, env });
    byEnv.set(env, resolved);
  }
  return resolved;
}

function resolveSnapshotStore({ snapshotStore, gateway, archive = null, env = process.env }) {
  if (snapshotStore) return snapshotStore;
  let resolved = SNAPSHOT_STORES_BY_GATEWAY.get(gateway);
  if (!resolved) {
    resolved = createLiveGameSnapshotStore({ gateway, archive, env });
    SNAPSHOT_STORES_BY_GATEWAY.set(gateway, resolved);
  }
  return resolved;
}

// One status classifier for every surface (src/utils/nflGameStatus.js):
// live, halftime or delayed games get the live play refresh.
const isLiveBdlGame = isNflGameActive;

// A season is over once its Super Bowl is (see isNflSeasonCompleted); with
// every listed game final its game list can no longer change.
export function isCompletedSeason(season, nowMs = Date.now()) {
  return isNflSeasonCompleted(season, nowMs);
}

// Compute a schedule-aware server TTL for /nfl/v1/games lists:
// 1 minute during live/kickoff windows, 5 minutes within 2h of kickoff, 45m idle (Tue–Sat).
export function computeScheduleAwareGamesTtlMs(games = [], nowMs = Date.now()) {
  const list = Array.isArray(games) ? games : [];
  let hasPregameSoon = false;
  for (const game of list) {
    if (!game) continue;
    if (isLiveBdlGame(game)) return SCHEDULE_LIVE_TTL_MS;
    if (isFinalGame(game)) continue;
    const kickoffMs = Date.parse(game.date ?? '');
    if (!Number.isFinite(kickoffMs)) continue;
    if (kickoffMs >= nowMs - GAME_LENGTH_ESTIMATE_MS && kickoffMs <= nowMs + 15 * 60_000) {
      return SCHEDULE_LIVE_TTL_MS;
    }
    if (kickoffMs > nowMs && kickoffMs <= nowMs + 2 * 60 * 60_000) {
      hasPregameSoon = true;
    }
  }
  return hasPregameSoon ? SCHEDULE_PREGAME_TTL_MS : SCHEDULE_IDLE_TTL_MS;
}

// Public edge/browser cache lifetime for season dashboard payloads so Cloudflare
// absorbs public traffic spikes while keeping live windows fresh.
export function seasonCacheControl(season, { complete = true, idle = false, nowMs = Date.now() } = {}) {
  if (!complete) return 'public, max-age=30, s-maxage=30';
  if (isCompletedSeason(season, nowMs)) {
    return 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400';
  }
  if (idle) {
    return 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';
  }
  return 'public, max-age=30, s-maxage=60, stale-while-revalidate=300';
}

export function scoresRouteCacheControl({
  kind = 'games',
  season = null,
  final = false,
  verified = false,
  idle = false,
  nowMs = Date.now(),
} = {}) {
  if (kind === 'games') {
    if (season != null && isCompletedSeason(season, nowMs)) {
      return 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400';
    }
    if (idle) return 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';
    return 'public, max-age=15, s-maxage=30, stale-while-revalidate=60';
  }
  if (kind === 'live-week') {
    if (final || (season != null && isCompletedSeason(season, nowMs))) {
      return 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600';
    }
    return 'public, max-age=3, s-maxage=5, stale-while-revalidate=10';
  }
  if (verified) {
    return 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400';
  }
  if (final) {
    return 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';
  }
  return 'public, max-age=3, s-maxage=5, stale-while-revalidate=10';
}

function isAllFinal(games) {
  return Array.isArray(games) && games.length > 0
    && games.every((game) => isFinalGame(game));
}

function computeWeekEndMs(games = []) {
  const kickoffs = (Array.isArray(games) ? games : [])
    .map((game) => Date.parse(game?.date ?? ''))
    .filter(Number.isFinite);
  return kickoffs.length ? Math.max(...kickoffs) + GAME_LENGTH_ESTIMATE_MS : 0;
}

function persistSeasonGamesByWeek(statsStore, season, requestedPhase, games, nowMs, { forceSeal = false } = {}) {
  if (!statsStore || !Array.isArray(games) || !games.length) return;
  const groups = new Map();
  for (const game of games) {
    const gamePhase = game?.postseason ? 'postseason' : requestedPhase;
    const week = Number(game?.week) || 1;
    const key = `${gamePhase}:${week}`;
    if (!groups.has(key)) groups.set(key, { phase: gamePhase, week, games: [] });
    groups.get(key).games.push(game);
  }
  for (const group of groups.values()) {
    const allFinal = isAllFinal(group.games);
    const endedAt = allFinal ? computeWeekEndMs(group.games) : 0;
    const verified = forceSeal || (allFinal && endedAt > 0 && nowMs - endedAt >= BOX_SCORE_CORRECTION_WINDOW_MS);
    const weekStatus = verified ? 'sealed' : (allFinal ? 'final_unverified' : 'active');
    try {
      statsStore.putWeek({
        season,
        phase: group.phase,
        week: group.week,
        games: group.games,
        status: weekStatus,
        gameEndedAt: endedAt,
        verified,
      });
    } catch {
      // Persistence failure never blocks serving the response.
    }
  }
  try {
    const regularWeeks = [...groups.values()].filter((g) => g.phase === requestedPhase).sort((a, b) => a.week - b.week);
    const currentWeek = regularWeeks.find((g) => !isAllFinal(g.games))?.week ?? regularWeeks.at(-1)?.week ?? null;
    statsStore.putSeasonMeta({
      season,
      phase: requestedPhase,
      status: forceSeal ? 'sealed' : 'active',
      currentWeek,
      version: String(nowMs),
    });
  } catch {
    // Ignore metadata persistence failures.
  }
}

function toCompatCache(result) {
  return {
    ...result.cache,
    ageMs: result.freshness.ageMs,
    fetchedAt: result.freshness.providerFetchedAt,
  };
}

function getProviderLabel(provider, overrideApplied) {
  if (provider === STATISTICS_SCORES_SOURCES.FIXTURE) return 'Fixture';
  if (provider === STATISTICS_SCORES_SOURCES.BALLDONTLIE) return 'BALLDONTLIE';
  return overrideApplied ? 'ESPN live' : 'ESPN fallback';
}

function buildBdlGamesParams(season, phase, cursor = null) {
  const params = new URLSearchParams({
    per_page: String(DEFAULT_PER_PAGE),
    'seasons[]': String(season),
  });
  if (phase === STATISTICS_SCORES_PHASES.PRESEASON) {
    params.append('season_type[]', '1');
  } else {
    params.append('season_type[]', '2');
    params.append('season_type[]', '3');
  }
  if (cursor) params.set('cursor', String(cursor));
  return params;
}

export function buildBdlLiveWeekParams(season, phase, week) {
  const params = new URLSearchParams({
    per_page: String(DEFAULT_PER_PAGE),
    'seasons[]': String(season),
  });
  // A postseason `week` is the round; the Super Bowl can be either feed week.
  const feedWeeks = phase === STATISTICS_SCORES_PHASES.POSTSEASON ? getPostseasonFeedWeeks(week) : [week];
  feedWeeks.forEach((feedWeek) => params.append('weeks[]', String(feedWeek)));
  params.append('season_type[]', String(getSeasonType(phase)));
  return params;
}

export function validateStatisticsScoresLiveWeekQuery(query = {}) {
  const rawSeason = String(query.season ?? '').trim();
  const rawWeek = String(query.week ?? '').trim();
  const season = /^\d{4}$/.test(rawSeason) ? parseSeason(rawSeason) : null;
  const week = /^\d{1,2}$/.test(rawWeek) ? parseWeek(rawWeek) : null;
  const phase = String(query.phase ?? '').trim().toLowerCase();
  const validWeek = week && (phase !== STATISTICS_SCORES_PHASES.POSTSEASON || week <= SUPER_BOWL_ROUND);
  if (!season || !validWeek || !STATISTICS_SCORES_PHASE_VALUES.has(phase)) {
    const error = new Error('Valid season, phase, and week query parameters are required.');
    error.statusCode = 400;
    throw error;
  }
  return { season, phase, week };
}

export function getStatisticsScoresConfigStatus(env = process.env, { source, gateway } = {}) {
  const apiKeyReady = hasValue(env.GRIDSHIFT_BDL_API_KEY);
  const gatewayStatus = (gateway ?? resolveGateway({ env })).getStatus();
  const runtime = String(env.NODE_ENV ?? '').trim().toLowerCase();
  const overrideAllowed = runtime === 'development' || runtime === 'test';
  const requestedSource = normalizeSource(source);
  const overrideApplied = overrideAllowed && requestedSource !== null;
  const gamesCapabilityReady = gatewayStatus.capabilities?.games === true;
  const automaticBdlReady = apiKeyReady && gamesCapabilityReady;
  const provider = overrideApplied
    ? requestedSource
    : automaticBdlReady
      ? STATISTICS_SCORES_SOURCES.BALLDONTLIE
      : STATISTICS_SCORES_SOURCES.ESPN;
  const available = provider !== STATISTICS_SCORES_SOURCES.BALLDONTLIE || (apiKeyReady && gamesCapabilityReady);
  const selectionReason = overrideApplied
    ? available ? 'developer-override' : 'developer-override-missing-key'
    : automaticBdlReady ? 'configured-key' : apiKeyReady ? 'unsupported-capability' : 'no-api-key';
  const message = overrideApplied
    ? provider === STATISTICS_SCORES_SOURCES.FIXTURE
      ? 'Statistics Scores is using the local fixture developer source.'
      : provider === STATISTICS_SCORES_SOURCES.ESPN
        ? 'Statistics Scores is using the ESPN live developer source.'
        : available
          ? 'Statistics Scores is using the BALLDONTLIE API developer source.'
          : 'The BALLDONTLIE API developer source requires a server-side API key.'
    : automaticBdlReady
      ? 'Statistics Scores is using BALLDONTLIE. Fantasy Live league enablement does not control this source.'
      : apiKeyReady
        ? 'The configured BALLDONTLIE profile cannot provide Scores games. Showing ESPN fallback.'
      : 'Statistics Scores is using ESPN fallback because no server-side BALLDONTLIE key is configured.';
  return {
    provider,
    providerLabel: getProviderLabel(provider, overrideApplied),
    apiKeyReady,
    available,
    overrideAllowed,
    overrideApplied,
    requestedSource: overrideApplied ? requestedSource : null,
    selectionReason,
    message,
    tier: gatewayStatus.tier,
    capabilities: gatewayStatus.capabilities,
    cadence: gatewayStatus.cadence,
    rateLimit: gatewayStatus.rateLimit,
  };
}

function buildStoredGamesFreshness(fetchedAtMs, nowMs, refreshAfterMs = 0) {
  const safeFetchedAt = Number.isFinite(fetchedAtMs) && fetchedAtMs > 0 ? fetchedAtMs : nowMs;
  return {
    providerFetchedAt: new Date(safeFetchedAt).toISOString(),
    receivedAt: new Date(nowMs).toISOString(),
    ageMs: Math.max(0, nowMs - safeFetchedAt),
    stale: false,
    refreshAfterMs,
    nextRefreshAt: new Date(nowMs + refreshAfterMs).toISOString(),
  };
}

export async function fetchStatisticsScoresGames({
  season,
  phase,
  source,
  fetcher = fetch,
  env = process.env,
  gateway,
  statsStore = null,
  now = () => Date.now(),
} = {}) {
  const parsedSeason = parseSeason(season);
  if (!parsedSeason) throw new Error('A valid NFL season is required.');
  // The regular-season list already carries the playoff games.
  const resolvedPhase = normalizePhase(phase) === STATISTICS_SCORES_PHASES.PRESEASON
    ? STATISTICS_SCORES_PHASES.PRESEASON
    : STATISTICS_SCORES_PHASES.REGULAR;

  const resolvedGateway = resolveGateway({ gateway, fetcher, env });
  const status = getStatisticsScoresConfigStatus(env, { source, gateway: resolvedGateway });
  if (status.provider !== STATISTICS_SCORES_SOURCES.BALLDONTLIE) {
    return { ...status, season: parsedSeason, phase: resolvedPhase, games: [], meta: null };
  }
  const nowMs = now();
  const completed = isCompletedSeason(parsedSeason, nowMs);

  // Completed seasons are immutable once sealed in SQLite.
  if (statsStore && completed) {
    const meta = statsStore.getSeasonMeta(parsedSeason, resolvedPhase);
    const storedGames = statsStore.getSeasonGames(parsedSeason, resolvedPhase);
    if (meta?.status === 'sealed' && storedGames.length > 0) {
      const fetchedAtMs = meta.updatedAt || nowMs;
      return {
        ...status,
        season: parsedSeason,
        phase: resolvedPhase,
        games: storedGames,
        meta: null,
        cache: {
          hit: true,
          coalesced: false,
          stale: false,
          archived: true,
          verified: true,
          ageMs: Math.max(0, nowMs - fetchedAtMs),
          fetchedAt: new Date(fetchedAtMs).toISOString(),
        },
        freshness: buildStoredGamesFreshness(fetchedAtMs, nowMs, COMPLETED_SEASON_TTL_MS),
        accounting: { pageCount: 0, upstreamRequests: 0 },
      };
    }
  }

  // Current regular season: persist week-by-week in SQLite and only re-poll active/unverified weeks.
  if (statsStore && !completed && resolvedPhase === STATISTICS_SCORES_PHASES.REGULAR) {
    const storedWeeks = statsStore.getSeasonWeeks(parsedSeason, 'regular');
    if (storedWeeks.length > 0) {
      const nonFinalWeeks = storedWeeks.filter((weekRow) => !isAllFinal(weekRow.games));
      const activeWeekNum = nonFinalWeeks[0]?.week ?? null;
      const weekRefreshWindowMs = 7 * 24 * 60 * 60_000;
      const weeksToCheck = storedWeeks.filter((weekRow) => {
        const allFinal = isAllFinal(weekRow.games);
        if (allFinal) {
          if (weekRow.verified) return false;
          const settled = weekRow.gameEndedAt > 0 && nowMs - weekRow.gameEndedAt >= BOX_SCORE_CORRECTION_WINDOW_MS;
          return settled || nowMs - weekRow.fetchedAt >= BOX_SCORE_REVALIDATE_MS;
        }
        if (weekRow.week === activeWeekNum) return true;
        return weekRow.games.some((game) => (
          isLiveBdlGame(game)
          || (() => {
            const kickoff = Date.parse(game?.date ?? '');
            return Number.isFinite(kickoff) && kickoff >= nowMs - weekRefreshWindowMs && kickoff <= nowMs + weekRefreshWindowMs;
          })()
        ));
      });

      let upstreamRequests = 0;
      let pageCount = 0;
      let stale = false;
      let hit = true;
      for (const weekRow of weeksToCheck) {
        const allFinal = isAllFinal(weekRow.games);
        const ttlMs = allFinal ? BOX_SCORE_REVALIDATE_MS : computeScheduleAwareGamesTtlMs(weekRow.games, nowMs);
        const settled = allFinal && weekRow.gameEndedAt > 0 && nowMs - weekRow.gameEndedAt >= BOX_SCORE_CORRECTION_WINDOW_MS;
        if (!settled && nowMs - weekRow.fetchedAt < ttlMs) {
          continue;
        }
        const weekResult = await resolvedGateway.request({
          path: '/nfl/v1/games',
          params: buildBdlLiveWeekParams(parsedSeason, 'regular', weekRow.week),
          capability: 'games',
          paginate: false,
          cacheTtlMs: ttlMs,
          staleTtlMs: 5 * 60_000,
          refreshAfterMs: ttlMs,
          freshnessKey: `week-games:${parsedSeason}:${weekRow.week}:${ttlMs}`,
        });
        hit = hit && Boolean(weekResult.cache?.hit);
        stale = stale || Boolean(weekResult.freshness?.stale);
        pageCount += weekResult.accounting?.pageCount ?? 0;
        upstreamRequests += weekResult.accounting?.upstreamRequests ?? 0;
        const freshGames = Array.isArray(weekResult.payload?.data) ? weekResult.payload.data : [];
        if (freshGames.length > 0 && !weekResult.freshness?.stale) {
          const freshFinal = isAllFinal(freshGames);
          const endedAt = freshFinal ? computeWeekEndMs(freshGames) : 0;
          const verified = freshFinal && endedAt > 0 && nowMs - endedAt >= BOX_SCORE_CORRECTION_WINDOW_MS;
          try {
            statsStore.putWeek({
              season: parsedSeason,
              phase: 'regular',
              week: weekRow.week,
              games: freshGames,
              status: verified ? 'sealed' : (freshFinal ? 'final_unverified' : 'active'),
              gameEndedAt: endedAt,
              verified,
            });
          } catch {
            // Ignore persistence errors.
          }
        }
      }

      // Refresh postseason games once regular-season weeks are finished. A
      // canceled game never goes final, so an unfinished week stops counting
      // two days after its last game.
      if (nonFinalWeeks.every((weekRow) => computeWeekEndMs(weekRow.games) < nowMs - ABANDONED_WEEK_MS)) {
        const postWeeks = statsStore.getSeasonWeeks(parsedSeason, 'postseason');
        const allPostGames = postWeeks.flatMap((w) => w.games);
        // Until the Super Bowl is played, a finished round means new matchups are due.
        const hasSuperBowl = postWeeks.some((w) => getPostseasonRound(w.week) === SUPER_BOWL_ROUND);
        const postFinal = hasSuperBowl && isAllFinal(allPostGames);
        const lastPostFetched = postWeeks.length ? Math.min(...postWeeks.map((w) => w.fetchedAt)) : 0;
        const postTtl = postFinal ? BOX_SCORE_REVALIDATE_MS : computeScheduleAwareGamesTtlMs(allPostGames, nowMs);
        const postAllVerified = hasSuperBowl && postWeeks.every((w) => w.verified);
        if (!postAllVerified && nowMs - lastPostFetched >= postTtl) {
          const postParams = new URLSearchParams({ per_page: String(DEFAULT_PER_PAGE), 'seasons[]': String(parsedSeason) });
          postParams.append('season_type[]', '3');
          const postResult = await resolvedGateway.request({
            path: '/nfl/v1/games',
            params: postParams,
            capability: 'games',
            paginate: true,
            cacheTtlMs: postTtl,
            staleTtlMs: 5 * 60_000,
            refreshAfterMs: postTtl,
            freshnessKey: `post-games:${parsedSeason}:${postTtl}`,
          });
          pageCount += postResult.accounting?.pageCount ?? 0;
          upstreamRequests += postResult.accounting?.upstreamRequests ?? 0;
          const postGames = Array.isArray(postResult.payload?.data) ? postResult.payload.data : [];
          if (postGames.length > 0 && !postResult.freshness?.stale) {
            persistSeasonGamesByWeek(statsStore, parsedSeason, 'regular', postGames, nowMs);
          }
        }
      }

      const assembledGames = statsStore.getSeasonGames(parsedSeason, 'regular');
      const updatedWeeks = statsStore.getSeasonWeeks(parsedSeason, 'regular');
      const latestFetch = updatedWeeks.length ? Math.max(...updatedWeeks.map((w) => w.fetchedAt)) : nowMs;
      const ttlHint = computeScheduleAwareGamesTtlMs(assembledGames, nowMs);
      return {
        ...status,
        season: parsedSeason,
        phase: resolvedPhase,
        games: assembledGames,
        meta: null,
        cache: {
          hit,
          coalesced: false,
          stale,
          archived: upstreamRequests === 0,
          ageMs: Math.max(0, nowMs - latestFetch),
          fetchedAt: new Date(latestFetch).toISOString(),
        },
        freshness: buildStoredGamesFreshness(latestFetch, nowMs, ttlHint),
        accounting: { pageCount, upstreamRequests },
      };
    }
  }

  const result = await resolvedGateway.request({
    path: '/nfl/v1/games',
    params: buildBdlGamesParams(parsedSeason, resolvedPhase),
    capability: 'games',
    paginate: true,
    cacheTtlMs: completed ? COMPLETED_SEASON_TTL_MS : SCHEDULE_IDLE_TTL_MS,
    staleTtlMs: completed ? COMPLETED_SEASON_TTL_MS : 5 * 60_000,
    refreshAfterMs: completed ? COMPLETED_SEASON_TTL_MS : SCHEDULE_LIVE_TTL_MS,
    resolveCacheTtlMs: (payload, ttlMs) => (
      completed && isAllFinal(payload?.data)
        ? COMPLETED_SEASON_TTL_MS
        : computeScheduleAwareGamesTtlMs(payload?.data, now()) ?? ttlMs
    ),
  });
  const games = Array.isArray(result.payload?.data) ? result.payload.data : [];
  if (statsStore && games.length > 0 && !result.freshness?.stale) {
    if (completed && isAllFinal(games)) {
      persistSeasonGamesByWeek(statsStore, parsedSeason, resolvedPhase, games, nowMs, { forceSeal: true });
    } else if (!completed && resolvedPhase === STATISTICS_SCORES_PHASES.REGULAR) {
      persistSeasonGamesByWeek(statsStore, parsedSeason, resolvedPhase, games, nowMs);
    }
  }
  return {
    ...status,
    season: parsedSeason,
    phase: resolvedPhase,
    games,
    meta: result.payload.meta,
    cache: toCompatCache(result),
    freshness: result.freshness,
    accounting: result.accounting,
  };
}

export async function fetchStatisticsScoresGamePlays({
  gameId,
  phase,
  fetcher = fetch,
  env = process.env,
  gateway,
  snapshotStore,
} = {}) {
  const parsedGameId = parseGameId(gameId);
  if (!parsedGameId) {
    const error = new Error('A valid BALLDONTLIE game ID is required.');
    error.statusCode = 400;
    throw error;
  }
  const resolvedGateway = resolveGateway({ gateway, fetcher, env });
  const resolvedSnapshotStore = resolveSnapshotStore({ snapshotStore, gateway: resolvedGateway });
  const resolvedPhase = normalizePhase(phase);
  const seasonType = getSeasonType(resolvedPhase);
  const result = await resolvedSnapshotStore.getPlays({ gameId: parsedGameId, seasonType });
  return {
    provider: STATISTICS_SCORES_SOURCES.BALLDONTLIE,
    gameId: parsedGameId,
    phase: resolvedPhase,
    seasonType,
    data: result.plays,
    meta: result.meta,
    cache: toCompatCache(result),
    freshness: result.freshness,
    accounting: result.accounting,
  };
}

/**
 * Fetch the newest provider play for the live scorecard.
 *
 * The play endpoint is chronological, so the last row is the same newest play
 * that the full drilldown feed will render after it normalizes the complete
 * response. Keep this on the background lane: the score lane is reserved for
 * the score and clock snapshot, while this endpoint may walk more than one
 * provider page late in a game.
 */
export async function fetchStatisticsScoresLatestPlay({
  gameId,
  phase,
  fetcher = fetch,
  env = process.env,
  gateway,
  snapshotStore,
} = {}) {
  const parsedGameId = parseGameId(gameId);
  if (!parsedGameId) {
    const error = new Error('A valid BALLDONTLIE game ID is required.');
    error.statusCode = 400;
    throw error;
  }
  const resolvedGateway = resolveGateway({ gateway, fetcher, env });
  const resolvedSnapshotStore = resolveSnapshotStore({ snapshotStore, gateway: resolvedGateway });
  const resolvedPhase = normalizePhase(phase);
  const seasonType = getSeasonType(resolvedPhase);
  const result = await resolvedSnapshotStore.getPlays({ gameId: parsedGameId, seasonType });
  return {
    provider: STATISTICS_SCORES_SOURCES.BALLDONTLIE,
    gameId: parsedGameId,
    phase: resolvedPhase,
    seasonType,
    play: result.latestPlay,
    playsCount: result.plays.length,
    meta: result.meta,
    cache: toCompatCache(result),
    freshness: result.freshness,
    accounting: result.accounting,
  };
}

// An archived box score stands in for the gateway results it replaced, so the
// detail's cache, freshness and accounting summaries read the same either way.
function archivedFreshnessResult(cacheInfo, nowMs) {
  return {
    cache: { hit: true, coalesced: false, stale: false, archived: true, verified: Boolean(cacheInfo.verified) },
    freshness: {
      providerFetchedAt: cacheInfo.fetchedAt,
      receivedAt: new Date(nowMs).toISOString(),
      ageMs: cacheInfo.ageMs,
      stale: false,
      refreshAfterMs: 0,
      nextRefreshAt: new Date(nowMs).toISOString(),
    },
    accounting: { pageCount: 0, upstreamRequests: 0 },
  };
}

export async function fetchStatisticsScoresGameDetail({
  gameId,
  phase,
  includePlays = true,
  lane = 'background',
  fetcher = fetch,
  env = process.env,
  gateway,
  snapshotStore,
  // The on-disk archive of finished games (livePlaysArchive.js), or null.
  archive = null,
  now = () => Date.now(),
} = {}) {
  const parsedGameId = parseGameId(gameId);
  if (!parsedGameId) {
    const error = new Error('A valid BALLDONTLIE game ID is required.');
    error.statusCode = 400;
    throw error;
  }
  const resolvedGateway = resolveGateway({ gateway, fetcher, env });
  const resolvedSnapshotStore = resolveSnapshotStore({ snapshotStore, gateway: resolvedGateway, archive, env });
  const resolvedPhase = normalizePhase(phase);
  const seasonType = getSeasonType(resolvedPhase);
  const seasonParams = new URLSearchParams({ season_type: String(seasonType) });
  const playerParams = new URLSearchParams(seasonParams);
  playerParams.append('game_ids[]', String(parsedGameId));
  const teamParams = new URLSearchParams(seasonParams);
  teamParams.append('game_ids[]', String(parsedGameId));
  const requestResource = (options) => resolvedGateway.request({
    cacheTtlMs: SCORE_CACHE_TTL_MS,
    staleTtlMs: 5 * 60_000,
    refreshAfterMs: SCORE_CACHE_TTL_MS,
    lane,
    ...options,
  });
  const supportsStats = resolvedGateway.supports('stats');
  const supportsTeamStats = resolvedGateway.supports('teamStats');

  // The game, its player stats and its team stats are read through the
  // finished-games archive as one record: once the game is final and both box
  // scores have landed they are served from disk, never from the provider
  // again. `data` carries the game only when the record is complete, which is
  // what the archive keys its finished check on, so a final game whose box
  // score is still empty is refetched instead of archived. Live games always
  // follow the short gateway TTL. Without an archive this is a plain fetch.
  const boxScoreRequest = readThroughFinishedArchive({
    archive,
    now,
    correctionWindowMs: BOX_SCORE_CORRECTION_WINDOW_MS,
    revalidateAfterMs: BOX_SCORE_REVALIDATE_MS,
    key: `scores-detail:${seasonType}:${parsedGameId}`,
    fetchFresh: async () => {
      const [gameResult, playerResult, teamResult] = await Promise.all([
        requestResource({ path: `/nfl/v1/games/${parsedGameId}`, capability: 'games' }),
        supportsStats
          ? requestResource({ path: '/nfl/v1/stats', params: playerParams, capability: 'stats', paginate: true })
          : Promise.resolve(null),
        supportsTeamStats
          ? requestResource({ path: '/nfl/v1/team_stats', params: teamParams, capability: 'teamStats', paginate: true })
          : Promise.resolve(null),
      ]);
      const game = gameResult.payload?.data ?? null;
      const playerStats = playerResult?.payload?.data ?? [];
      const teamStats = teamResult?.payload?.data ?? [];
      const complete = (!supportsStats || playerStats.length > 0) && (!supportsTeamStats || teamStats.length > 0);
      return {
        payload: {
          data: complete ? game : null,
          game,
          playerStats,
          teamStats,
          meta: { teamStats: teamResult?.payload?.meta ?? null, playerStats: playerResult?.payload?.meta ?? null },
        },
        cacheInfo: { results: [gameResult, playerResult, teamResult].filter(Boolean) },
      };
    },
  });
  const playRequest = includePlays && resolvedGateway.supports('plays')
    ? resolvedSnapshotStore.getPlays({ gameId: parsedGameId, seasonType })
    : Promise.resolve(null);

  const [boxScore, playResult] = await Promise.all([boxScoreRequest, playRequest]);
  const game = boxScore.payload?.game ?? null;
  const playerStats = boxScore.payload?.playerStats ?? [];
  const teamStats = boxScore.payload?.teamStats ?? [];
  const plays = playResult?.plays ?? [];
  const scoringPlays = plays.filter((play) => play?.scoring_play === true);
  const boxScoreResults = boxScore.cacheInfo?.archived
    ? [archivedFreshnessResult(boxScore.cacheInfo, now())]
    : boxScore.cacheInfo?.results ?? [];
  const freshnessResults = [...boxScoreResults, playResult].filter(Boolean);
  const oldestFreshness = freshnessResults
    .map((result) => result.freshness)
    .sort((left, right) => Date.parse(left.providerFetchedAt) - Date.parse(right.providerFetchedAt))[0];
  const stale = freshnessResults.some((result) => result.freshness.stale);
  const gatewayStatus = resolvedGateway.getStatus();
  return {
    provider: STATISTICS_SCORES_SOURCES.BALLDONTLIE,
    gameId: parsedGameId,
    phase: resolvedPhase,
    seasonType,
    game,
    teamStats,
    playerStats,
    plays,
    scoringPlays,
    coverage: {
      game: game !== null,
      teamStats: teamStats.length > 0,
      playerStats: playerStats.length > 0,
      plays: plays.length > 0,
      scoring: scoringPlays.length > 0,
    },
    capabilities: gatewayStatus.capabilities,
    meta: {
      teamStats: boxScore.payload?.meta?.teamStats ?? null,
      playerStats: boxScore.payload?.meta?.playerStats ?? null,
      plays: playResult?.payload?.meta ?? null,
    },
    cache: {
      hit: freshnessResults.every((result) => result.cache.hit),
      coalesced: freshnessResults.some((result) => result.cache.coalesced),
      stale,
      archived: freshnessResults.every((result) => Boolean(result.cache?.archived)),
      verified: freshnessResults.every((result) => Boolean(result.cache?.verified)),
      ageMs: oldestFreshness?.ageMs ?? 0,
      fetchedAt: oldestFreshness?.providerFetchedAt ?? new Date().toISOString(),
    },
    freshness: oldestFreshness ? { ...oldestFreshness, stale } : null,
    accounting: {
      pageCount: freshnessResults.reduce((sum, result) => sum + result.accounting.pageCount, 0),
      upstreamRequests: freshnessResults.reduce((sum, result) => sum + result.accounting.upstreamRequests, 0),
    },
  };
}

export async function fetchStatisticsScoresEspnWeek({
  season,
  phase,
  week,
  current = false,
  fetcher = fetch,
} = {}) {
  const parsedSeason = parseSeason(season);
  const parsedWeek = parseWeek(week);
  if (!current && (!parsedSeason || !parsedWeek)) throw new Error('A valid NFL season and week are required.');
  const resolvedPhase = normalizePhase(phase);
  const seasonType = getSeasonType(resolvedPhase);
  const cacheKey = current ? 'current' : `${parsedSeason}:${resolvedPhase}:${parsedWeek}`;
  const cached = ESPN_SCORE_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.storedAt < ESPN_SCORE_CACHE_TTL_MS) {
    return {
      season: parsedSeason,
      phase: resolvedPhase,
      week: parsedWeek,
      scoreboard: cached.scoreboard,
      cache: { hit: true, ageMs: Date.now() - cached.storedAt, fetchedAt: cached.fetchedAt },
    };
  }

  if (ESPN_SCORE_IN_FLIGHT.has(cacheKey)) return ESPN_SCORE_IN_FLIGHT.get(cacheKey);
  if (Date.now() < espnScoreRefusal.until) throw espnScoreboardError(espnScoreRefusal.statusCode);

  const fetchScoreboard = async (feedWeek) => {
    const url = new URL(ESPN_NFL_SCOREBOARD_URL);
    if (!current) {
      url.searchParams.set('seasontype', String(seasonType));
      url.searchParams.set('week', String(feedWeek));
      url.searchParams.set('dates', String(parsedSeason));
    }
    const response = await fetcher(url, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      ...(current && { signal: AbortSignal.timeout(5_000) }),
    });
    let scoreboard = null;
    try {
      scoreboard = await response.json();
    } catch {
      scoreboard = null;
    }
    if (!response.ok) {
      const until = Date.now() + (ESPN_SCORE_PAUSE_MS[response.status] ?? 0);
      if (until > Date.now() && until > espnScoreRefusal.until) {
        Object.assign(espnScoreRefusal, { until, statusCode: response.status });
      }
      throw espnScoreboardError(response.status);
    }
    if (current && !Array.isArray(scoreboard?.events)) throw new Error('Invalid NFL scoreboard.');
    return scoreboard;
  };

  const request = (async () => {
    const scoreboard = resolvedPhase === STATISTICS_SCORES_PHASES.POSTSEASON
      ? await fetchPostseasonRoundScoreboard(parsedWeek, fetchScoreboard)
      : await fetchScoreboard(parsedWeek);
    const fetchedAt = new Date().toISOString();
    ESPN_SCORE_CACHE.set(cacheKey, { scoreboard, storedAt: Date.now(), fetchedAt });
    return {
      season: parsedSeason,
      phase: resolvedPhase,
      week: parsedWeek,
      scoreboard,
      cache: { hit: false, ageMs: 0, fetchedAt },
    };
  })().finally(() => {
    ESPN_SCORE_IN_FLIGHT.delete(cacheKey);
  });

  ESPN_SCORE_IN_FLIGHT.set(cacheKey, request);
  return request;
}

function buildEspnFreshness(payload, refreshAfterMs) {
  const nowMs = Date.now();
  const fetchedAtMs = Date.parse(payload.cache?.fetchedAt ?? '') || nowMs;
  const ageMs = Math.max(0, nowMs - fetchedAtMs);
  const remainingMs = Math.max(0, refreshAfterMs - ageMs);
  return {
    providerFetchedAt: new Date(fetchedAtMs).toISOString(),
    receivedAt: new Date(nowMs).toISOString(),
    ageMs,
    stale: false,
    refreshAfterMs: remainingMs,
    nextRefreshAt: new Date(nowMs + remainingMs).toISOString(),
  };
}

function buildEspnCompatCache(payload, freshness) {
  return {
    hit: Boolean(payload.cache?.hit),
    coalesced: false,
    stale: false,
    ageMs: freshness.ageMs,
    fetchedAt: freshness.providerFetchedAt,
  };
}

function readStoredLiveWeek(statsStore, season, phase, week) {
  if (!statsStore?.getWeek) return null;
  const feedWeeks = phase === STATISTICS_SCORES_PHASES.POSTSEASON ? getPostseasonFeedWeeks(week) : [week];
  return feedWeeks
    .map((feedWeek) => statsStore.getWeek(season, phase, feedWeek))
    .find((stored) => stored?.games?.length > 0) ?? null;
}

export async function fetchStatisticsScoresLiveWeek({
  season,
  phase,
  week,
  source,
  fetcher = fetch,
  env = process.env,
  gateway,
  snapshotStore,
  archive = null,
  statsStore = null,
  // True when the caller asks ESPN itself: a fallback then has no scoreboard.
  browserEspn = false,
  now = () => Date.now(),
} = {}) {
  const parsedSeason = parseSeason(season);
  const parsedWeek = parseWeek(week);
  if (!parsedSeason || !parsedWeek) {
    const error = new Error('A valid NFL season and week are required.');
    error.statusCode = 400;
    throw error;
  }
  const resolvedPhase = normalizePhase(phase);
  const resolvedGateway = resolveGateway({ gateway, fetcher, env });
  const resolvedSnapshotStore = resolveSnapshotStore({ snapshotStore, gateway: resolvedGateway, archive, env });
  const gatewayStatus = resolvedGateway.getStatus();
  const providerStatus = getStatisticsScoresConfigStatus(env, {
    source,
    gateway: resolvedGateway,
  });
  const nowMs = now();
  const completed = isCompletedSeason(parsedSeason, nowMs);
  const storedWeek = readStoredLiveWeek(statsStore, parsedSeason, resolvedPhase, parsedWeek);
  if (
    !providerStatus.overrideApplied
    && storedWeek?.games?.length > 0
    && (
      storedWeek.verified === true
      || (completed && isAllFinal(storedWeek.games))
      || (
        resolvedPhase === STATISTICS_SCORES_PHASES.REGULAR
        && isAllFinal(storedWeek.games)
        && storedWeek.gameEndedAt > 0
        && nowMs - storedWeek.fetchedAt < BOX_SCORE_REVALIDATE_MS
      )
    )
  ) {
    return {
      provider: STATISTICS_SCORES_SOURCES.BALLDONTLIE,
      season: parsedSeason,
      phase: resolvedPhase,
      week: parsedWeek,
      games: storedWeek.games,
      liveGameSnapshots: [],
      meta: null,
      capabilities: gatewayStatus.capabilities,
      cadence: gatewayStatus.cadence,
      rateLimit: gatewayStatus.rateLimit,
      freshness: buildStoredGamesFreshness(storedWeek.fetchedAt, nowMs, 0),
      cache: {
        hit: true,
        coalesced: false,
        stale: false,
        archived: true,
        verified: Boolean(storedWeek.verified),
        ageMs: Math.max(0, nowMs - storedWeek.fetchedAt),
        fetchedAt: new Date(storedWeek.fetchedAt).toISOString(),
      },
      accounting: { pageCount: 0, upstreamRequests: 0 },
    };
  }

  const useBdl = providerStatus.provider === STATISTICS_SCORES_SOURCES.BALLDONTLIE
    && gatewayStatus.capabilities.liveScores === true;
  const browserEspnWeek = (fallbackReason) => ({
    provider: STATISTICS_SCORES_SOURCES.ESPN,
    season: parsedSeason,
    phase: resolvedPhase,
    week: parsedWeek,
    scoreboard: null,
    capabilities: gatewayStatus.capabilities,
    cadence: gatewayStatus.cadence,
    rateLimit: resolvedGateway.getStatus().rateLimit,
    fallbackReason,
  });

  if (useBdl) {
    try {
      const result = await resolvedGateway.request({
        path: '/nfl/v1/games',
        params: buildBdlLiveWeekParams(parsedSeason, resolvedPhase, parsedWeek),
        capability: 'games',
        paginate: false,
        cacheTtlMs: gatewayStatus.cadence.scoresLiveMs,
        staleTtlMs: gatewayStatus.cadence.maxBackoffMs,
        refreshAfterMs: gatewayStatus.cadence.scoresLiveMs,
        freshnessKey: `scores-live:${gatewayStatus.cadence.scoresLiveMs}`,
        lane: 'scores-live',
      });
      const games = Array.isArray(result.payload?.data) ? result.payload.data : [];
      if (statsStore && !result.freshness?.stale && games.length > 0 && isAllFinal(games)) {
        if (resolvedPhase === STATISTICS_SCORES_PHASES.REGULAR || completed) {
          const endedAt = computeWeekEndMs(games);
          const verified = completed || (endedAt > 0 && nowMs - endedAt >= BOX_SCORE_CORRECTION_WINDOW_MS);
          try {
            statsStore.putWeek({
              season: parsedSeason,
              phase: resolvedPhase,
              // The store keeps the feed's own week number.
              week: resolvedPhase === STATISTICS_SCORES_PHASES.POSTSEASON ? Number(games[0].week) : parsedWeek,
              games,
              status: verified ? 'sealed' : 'final_unverified',
              gameEndedAt: endedAt,
              verified,
            });
          } catch {
            // Persistence failure never blocks the response.
          }
        }
      }
      const liveGameSnapshots = (await Promise.allSettled(
        games.filter(isLiveBdlGame).map(async (game) => {
          const plays = await resolvedSnapshotStore.getPlays({
            gameId: game.id,
            seasonType: getSeasonType(resolvedPhase),
          });
          return {
            gameId: String(game.id),
            latestPlay: plays.latestPlay,
            // Counted from the same rows as the latest play, so the timeout
            // bars never run ahead of the play feed.
            timeouts: countTimeoutsRemaining(plays.plays, {
              awayTeam: game.visitor_team?.abbreviation,
              homeTeam: game.home_team?.abbreviation,
              postseason: game.postseason === true,
            }),
            playsVersion: plays.latestPlay?.id == null ? null : String(plays.latestPlay.id),
            freshness: plays.freshness,
            cache: toCompatCache(plays),
          };
        }),
      )).flatMap((resultItem) => (
        resultItem.status === 'fulfilled' ? [resultItem.value] : []
      ));
      return {
        provider: STATISTICS_SCORES_SOURCES.BALLDONTLIE,
        season: parsedSeason,
        phase: resolvedPhase,
        week: parsedWeek,
        games,
        liveGameSnapshots,
        meta: result.payload?.meta ?? null,
        capabilities: gatewayStatus.capabilities,
        cadence: gatewayStatus.cadence,
        rateLimit: resolvedGateway.getStatus().rateLimit,
        freshness: result.freshness,
        cache: toCompatCache(result),
        accounting: result.accounting,
      };
    } catch (error) {
      const fallbackReason = error?.statusCode === 429 ? 'balldontlie-rate-limited' : 'balldontlie-unavailable';
      if (browserEspn) return browserEspnWeek(fallbackReason);
      const fallback = await fetchStatisticsScoresEspnWeek({
        season: parsedSeason,
        phase: resolvedPhase,
        week: parsedWeek,
        fetcher,
      });
      const freshness = buildEspnFreshness(fallback, 8_000);
      return {
        provider: STATISTICS_SCORES_SOURCES.ESPN,
        ...fallback,
        capabilities: gatewayStatus.capabilities,
        cadence: gatewayStatus.cadence,
        rateLimit: resolvedGateway.getStatus().rateLimit,
        freshness,
        cache: buildEspnCompatCache(fallback, freshness),
        fallbackReason,
      };
    }
  }

  const fallbackReason = providerStatus.apiKeyReady ? 'balldontlie-live-lane-disabled' : 'no-balldontlie-key';
  if (browserEspn) return browserEspnWeek(fallbackReason);
  const fallback = await fetchStatisticsScoresEspnWeek({
    season: parsedSeason,
    phase: resolvedPhase,
    week: parsedWeek,
    fetcher,
  });
  const freshness = buildEspnFreshness(fallback, 8_000);
  return {
    provider: STATISTICS_SCORES_SOURCES.ESPN,
    ...fallback,
    capabilities: gatewayStatus.capabilities,
    cadence: gatewayStatus.cadence,
    rateLimit: gatewayStatus.rateLimit,
    freshness,
    cache: buildEspnCompatCache(fallback, freshness),
    fallbackReason,
  };
}

async function mapWithConcurrency(items, limit, worker) {
  const results = Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, Number(limit) || 1), items.length);

  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  }));

  return results;
}

function buildWeekExportCoverage({ games, details, detailLevel, capabilities }) {
  const gameCount = games.length;
  const successfulDetails = details.filter((entry) => entry?.detail);
  const boxScoreCount = successfulDetails.filter((entry) => (
    entry.detail.coverage?.game === true
      && (entry.detail.coverage?.teamStats === true || entry.detail.coverage?.playerStats === true)
  )).length;
  const playCount = successfulDetails.filter((entry) => entry.detail.coverage?.plays === true).length;
  const statusFor = (count, supported) => {
    if (!gameCount || !supported || !count) return 'unavailable';
    return count === gameCount ? 'complete' : 'partial';
  };

  return {
    scoreboard: gameCount ? 'complete' : 'unavailable',
    boxScores: statusFor(boxScoreCount, capabilities.stats || capabilities.teamStats),
    playByPlay: detailLevel === 'full_play_by_play'
      ? statusFor(playCount, capabilities.plays)
      : 'not_requested',
  };
}

function buildWeekExportEspnResponse({
  status,
  fallback,
  season,
  phase,
  week,
  detailLevel = 'box_score',
  fallbackReason = null,
}) {
  const capabilities = {
    games: false,
    stats: false,
    teamStats: false,
    plays: false,
  };
  return {
    ...status,
    provider: STATISTICS_SCORES_SOURCES.ESPN,
    providerLabel: status.overrideApplied ? status.providerLabel : 'ESPN fallback',
    season,
    phase,
    week,
    detailLevel,
    scoreboard: fallback.scoreboard ?? null,
    games: [],
    details: [],
    capabilities,
    coverage: {
      scoreboard: fallback.scoreboard?.events?.length ? 'complete' : 'unavailable',
      boxScores: 'unavailable',
      playByPlay: 'unavailable',
    },
    fallbackReason,
    meta: null,
    cache: fallback.cache ?? null,
    freshness: buildEspnFreshness(fallback, 8_000),
    accounting: { scoreboard: { pageCount: 1, upstreamRequests: fallback.cache?.hit ? 0 : 1 }, details: { pageCount: 0, upstreamRequests: 0 } },
  };
}

/**
 * Build the bounded, provider-aware package used by Fantasy's Stats Export
 * export. Scoreboard data remains useful when paid detail is unavailable, and
 * each game detail failure is kept as coverage evidence instead of failing the
 * entire week.
 */
export async function fetchStatisticsScoresWeekExport({
  season,
  phase,
  week,
  detail = 'box_score',
  source,
  fetcher = fetch,
  env = process.env,
  gateway,
  snapshotStore,
  archive = null,
} = {}) {
  const parsedSeason = parseSeason(season);
  const parsedWeek = parseWeek(week);
  if (!parsedSeason || !parsedWeek) {
    const error = new Error('A valid NFL season and week are required.');
    error.statusCode = 400;
    throw error;
  }
  const resolvedPhase = normalizePhase(phase);
  const detailLevel = String(detail).trim().toLowerCase() === 'full_play_by_play'
    ? 'full_play_by_play'
    : 'box_score';
  const resolvedGateway = resolveGateway({ gateway, fetcher, env });
  const resolvedSnapshotStore = resolveSnapshotStore({ snapshotStore, gateway: resolvedGateway });
  const status = getStatisticsScoresConfigStatus(env, { source, gateway: resolvedGateway });

  if (status.provider === STATISTICS_SCORES_SOURCES.FIXTURE) {
    return {
      ...status,
      season: parsedSeason,
      phase: resolvedPhase,
      week: parsedWeek,
      detailLevel,
      scoreboard: null,
      games: [],
      details: [],
      capabilities: { games: false, stats: false, teamStats: false, plays: false },
      coverage: { scoreboard: 'unavailable', boxScores: 'unavailable', playByPlay: 'unavailable' },
      fallbackReason: 'fixture-source-has-no-provider-package',
      meta: null,
      cache: null,
      freshness: null,
      accounting: { scoreboard: { pageCount: 0, upstreamRequests: 0 }, details: { pageCount: 0, upstreamRequests: 0 } },
    };
  }

  if (status.provider !== STATISTICS_SCORES_SOURCES.BALLDONTLIE) {
    const fallback = await fetchStatisticsScoresEspnWeek({
      season: parsedSeason,
      phase: resolvedPhase,
      week: parsedWeek,
      fetcher,
    });
    return buildWeekExportEspnResponse({
      status,
      fallback,
      season: parsedSeason,
      phase: resolvedPhase,
      week: parsedWeek,
      detailLevel,
      fallbackReason: status.overrideApplied ? 'developer-source-espn' : 'no-balldontlie-key',
    });
  }

  try {
    const scoreboardResult = await resolvedGateway.request({
      path: '/nfl/v1/games',
      params: buildBdlLiveWeekParams(parsedSeason, resolvedPhase, parsedWeek),
      capability: 'games',
      paginate: false,
      cacheTtlMs: SCORE_CACHE_TTL_MS,
      staleTtlMs: 5 * 60_000,
      refreshAfterMs: SCORE_CACHE_TTL_MS,
      freshnessKey: `scores-export:${detailLevel}`,
      lane: 'scores-export',
    });
    const games = Array.isArray(scoreboardResult.payload?.data) ? scoreboardResult.payload.data : [];
    const capabilities = resolvedGateway.getStatus().capabilities;
    const canRequestDetails = capabilities.stats || capabilities.teamStats || capabilities.plays;
    const details = await mapWithConcurrency(games, 2, async (game) => {
      const gameId = parseGameId(game?.id);
      if (!gameId || !canRequestDetails) {
        return {
          gameId: gameId == null ? String(game?.id ?? '') : gameId,
          status: 'not_requested',
          detail: null,
          error: null,
        };
      }
      try {
        const detailPayload = await fetchStatisticsScoresGameDetail({
          gameId,
          phase: resolvedPhase,
          includePlays: detailLevel === 'full_play_by_play',
          lane: 'scores-export',
          fetcher,
          env,
          gateway: resolvedGateway,
          snapshotStore: resolvedSnapshotStore,
          archive,
        });
        return { gameId, status: 'complete', detail: detailPayload, error: null };
      } catch (error) {
        return {
          gameId,
          status: 'error',
          detail: null,
          error: error?.message ?? 'Could not load this game detail.',
        };
      }
    });
    return {
      ...status,
      provider: STATISTICS_SCORES_SOURCES.BALLDONTLIE,
      season: parsedSeason,
      phase: resolvedPhase,
      week: parsedWeek,
      detailLevel,
      scoreboard: scoreboardResult.payload ?? null,
      games,
      details,
      capabilities,
      coverage: buildWeekExportCoverage({ games, details, detailLevel, capabilities }),
      fallbackReason: null,
      meta: scoreboardResult.payload?.meta ?? null,
      cache: toCompatCache(scoreboardResult),
      freshness: scoreboardResult.freshness,
      accounting: {
        scoreboard: scoreboardResult.accounting,
        details: {
          pageCount: details.reduce((sum, entry) => sum + (entry.detail?.accounting?.pageCount ?? 0), 0),
          upstreamRequests: details.reduce((sum, entry) => sum + (entry.detail?.accounting?.upstreamRequests ?? 0), 0),
        },
      },
    };
  } catch (error) {
    if (status.overrideApplied) throw error;
    const fallback = await fetchStatisticsScoresEspnWeek({
      season: parsedSeason,
      phase: resolvedPhase,
      week: parsedWeek,
      fetcher,
    });
    return buildWeekExportEspnResponse({
      status,
      fallback,
      season: parsedSeason,
      phase: resolvedPhase,
      week: parsedWeek,
      detailLevel,
      fallbackReason: error?.statusCode === 429 ? 'balldontlie-rate-limited' : 'balldontlie-unavailable',
    });
  }
}

function sendScoresError(res, error) {
  const response = res.status(error?.statusCode ?? 502).set('Cache-Control', 'no-store');
  if (error?.retryAfterMs != null) {
    response.set('Retry-After', String(Math.max(1, Math.ceil(error.retryAfterMs / 1_000))));
  }
  return response.json({
    ok: false,
    provider: 'balldontlie',
    providerLabel: 'BALLDONTLIE',
    error: error?.message ?? 'Could not load BALLDONTLIE Scores data.',
  });
}

export function createStatisticsScoresRouter({
  fetcher = fetch,
  env = process.env,
  gateway: injectedGateway,
  snapshotStore: injectedSnapshotStore,
  applyScheduleKickoffs = (games) => games,
  // The on-disk archive of finished games (livePlaysArchive.js): finished
  // games' detail (game, player stats, team stats) is escrowed there.
  archive = null,
  statsStore = null,
  liveWeekGuard = createPublicRequestGuard(),
} = {}) {
  const router = express.Router();
  const gateway = injectedGateway ?? resolveGateway({ fetcher, env });
  const snapshotStore = resolveSnapshotStore({ snapshotStore: injectedSnapshotStore, gateway, archive, env });

  router.get('/status', (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      ok: true,
      ...getStatisticsScoresConfigStatus(env, { source: req.query.source, gateway }),
    });
  });

  router.get('/espn-week', async (req, res) => {
    try {
      const payload = await fetchStatisticsScoresEspnWeek({
        season: req.query.season,
        phase: req.query.phase,
        week: req.query.week,
        fetcher,
      });
      return res.set('Cache-Control', 'no-store').json({ ok: true, provider: 'espn', ...payload });
    } catch (error) {
      return res.status(error?.statusCode ?? 502).set('Cache-Control', 'no-store').json({
        ok: false,
        provider: 'espn',
        error: error?.message ?? 'Could not load ESPN live scores.',
      });
    }
  });

  router.get('/live-week', liveWeekGuard, async (req, res) => {
    try {
      const { season, phase, week } = validateStatisticsScoresLiveWeekQuery(req.query);
      const payload = await fetchStatisticsScoresLiveWeek({
        season,
        phase,
        week,
        source: req.query.source,
        browserEspn: req.query.espn === 'browser',
        fetcher,
        env,
        gateway,
        snapshotStore,
        archive,
        statsStore,
      });
      const games = payload.phase === STATISTICS_SCORES_PHASES.REGULAR && payload.provider === STATISTICS_SCORES_SOURCES.BALLDONTLIE
        ? applyScheduleKickoffs(payload.games, payload)
        : payload.games;
      const body = { ok: true, ...payload, ...(games ? { games } : {}) };
      const transientFallback = payload.fallbackReason === 'balldontlie-unavailable'
        || payload.fallbackReason === 'balldontlie-rate-limited';
      const cacheControl = req.query.source || transientFallback
        ? 'no-store'
        : scoresRouteCacheControl({
          kind: 'live-week',
          season: payload.fallbackReason ? null : payload.season,
          final: isAllFinal(games) && !payload.fallbackReason,
        });
      const etag = computeEtag(JSON.stringify({
        provider: payload.provider,
        season: payload.season,
        phase: payload.phase,
        week: payload.week,
        games,
        liveGameSnapshots: (payload.liveGameSnapshots ?? []).map((s) => ({
          gameId: s.gameId,
          playsVersion: s.playsVersion,
          timeouts: s.timeouts,
        })),
        scoreboard: payload.scoreboard ?? null,
        fallbackReason: payload.fallbackReason ?? null,
      }));
      return sendCachedJson(req, res, { payload: body, etag, cacheControl });
    } catch (error) {
      return sendScoresError(res, error);
    }
  });

  const sendGames = async (req, res) => {
    try {
      const payload = await fetchStatisticsScoresGames({
        season: req.query.season,
        phase: req.query.phase ?? (req.path === '/preseason' ? STATISTICS_SCORES_PHASES.PRESEASON : undefined),
        source: req.query.source,
        fetcher,
        env,
        gateway,
        statsStore,
      });
      const games = payload.phase === STATISTICS_SCORES_PHASES.REGULAR && payload.provider === STATISTICS_SCORES_SOURCES.BALLDONTLIE
        ? applyScheduleKickoffs(payload.games, payload)
        : payload.games;
      const body = { ok: true, ...payload, ...(games ? { games } : {}) };
      const hasGames = Array.isArray(games) && games.length > 0;
      const cacheControl = req.query.source || !hasGames
        ? 'no-store'
        : scoresRouteCacheControl({
          kind: 'games',
          season: payload.season,
          idle: computeScheduleAwareGamesTtlMs(games) >= SCHEDULE_IDLE_TTL_MS,
        });
      const etag = computeEtag(JSON.stringify({
        provider: payload.provider,
        season: payload.season,
        phase: payload.phase,
        games,
      }));
      return sendCachedJson(req, res, { payload: body, etag, cacheControl });
    } catch (error) {
      return sendScoresError(res, error);
    }
  };

  router.get('/games', sendGames);
  // Keep the completed worktree's preseason route as a compatible alias.
  router.get('/preseason', sendGames);
  router.get('/week-export', async (req, res) => {
    try {
      const payload = await fetchStatisticsScoresWeekExport({
        season: req.query.season,
        phase: req.query.phase,
        week: req.query.week,
        detail: req.query.detail,
        source: req.query.source,
        fetcher,
        env,
        gateway,
        snapshotStore,
        archive,
      });
      return res.set('Cache-Control', 'no-store').json({ ok: true, ...payload });
    } catch (error) {
      return sendScoresError(res, error);
    }
  });
  router.get('/game/:gameId/plays', async (req, res) => {
    try {
      const payload = await fetchStatisticsScoresGamePlays({
        gameId: req.params.gameId,
        phase: req.query.phase,
        fetcher,
        env,
        gateway,
        snapshotStore,
      });
      const cacheControl = scoresRouteCacheControl({
        kind: 'plays',
        final: Boolean(payload.cache?.archived),
        verified: Boolean(payload.cache?.verified),
      });
      const etag = computeEtag(JSON.stringify({
        gameId: payload.gameId,
        seasonType: payload.seasonType,
        plays: payload.plays,
      }));
      return sendCachedJson(req, res, { payload: { ok: true, ...payload }, etag, cacheControl });
    } catch (error) {
      return sendScoresError(res, error);
    }
  });
  router.get('/game/:gameId/latest-play', async (req, res) => {
    try {
      const payload = await fetchStatisticsScoresLatestPlay({
        gameId: req.params.gameId,
        phase: req.query.phase,
        fetcher,
        env,
        gateway,
        snapshotStore,
      });
      return res.set('Cache-Control', 'no-store').json({ ok: true, ...payload });
    } catch (error) {
      return sendScoresError(res, error);
    }
  });
  router.get('/game/:gameId/detail', async (req, res) => {
    try {
      const payload = await fetchStatisticsScoresGameDetail({
        gameId: req.params.gameId,
        phase: req.query.phase,
        // `plays=0` skips play-by-play for callers that only need the box
        // score — global search's live card reads team and player totals.
        includePlays: req.query.plays !== '0',
        fetcher,
        env,
        gateway,
        snapshotStore,
        archive,
      });
      const cacheControl = scoresRouteCacheControl({
        kind: 'detail',
        season: payload.game?.season ?? null,
        final: isFinalGame(payload.game),
        verified: Boolean(payload.cache?.verified),
      });
      const etag = computeEtag(JSON.stringify({
        gameId: payload.gameId,
        seasonType: payload.seasonType,
        game: payload.game,
        teamStats: payload.teamStats,
        playerStats: payload.playerStats,
        plays: payload.plays,
      }));
      return sendCachedJson(req, res, { payload: { ok: true, ...payload }, etag, cacheControl });
    } catch (error) {
      return sendScoresError(res, error);
    }
  });

  return router;
}
