import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import process from 'node:process';
import express from 'express';
import { createBalldontlieGateway } from './balldontlieGateway.js';
import { readThroughFinishedArchive } from './finishedGameArchive.js';
import { createLiveGameSnapshotStore } from './liveGameSnapshots.js';
import { parseCookies } from './cookies.js';
import { isFinalGame } from '../src/utils/liveScoringFeed.js';

export const LIVE_SESSION_COOKIE = 'gridshift_live_session';
export const LIVE_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const LIVE_SESSION_SECRET_ERROR = 'GRIDSHIFT_LIVE_COOKIE_SECRET or GRIDSHIFT_SESSION_SECRET is required for live access.';
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_BUCKETS = new Map();
const DEFAULT_PER_PAGE = 100;
// The fastest a live response is refetched from the provider, however many
// viewers poll it. Browsers poll every 5s, so provider traffic is bounded by
// the number of live games, not by the number of people watching them.
const LIVE_PROVIDER_REFRESH_FLOOR_MS = 5_000;

function hasValue(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function getLiveCookieSecret() {
  const secret = process.env.GRIDSHIFT_LIVE_COOKIE_SECRET || process.env.GRIDSHIFT_SESSION_SECRET;
  if (!hasValue(secret)) throw new Error(LIVE_SESSION_SECRET_ERROR);
  return secret;
}

function getEncryptionKey(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest();
}

function encryptLiveSession(payload, secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(secret), iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.from(JSON.stringify({
    v: 1,
    iv: iv.toString('base64url'),
    tag: tag.toString('base64url'),
    data: encrypted.toString('base64url'),
  })).toString('base64url');
}

function decryptLiveSession(cookieValue, secret, { now = Date.now() } = {}) {
  if (!cookieValue) return null;
  const packed = JSON.parse(Buffer.from(cookieValue, 'base64url').toString('utf8'));
  if (packed?.v !== 1 || !packed.iv || !packed.tag || !packed.data) {
    throw new Error('Invalid live session cookie.');
  }

  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(secret),
    Buffer.from(packed.iv, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(packed.tag, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(packed.data, 'base64url')),
    decipher.final(),
  ]);
  const payload = JSON.parse(decrypted.toString('utf8'));

  const createdAt = Date.parse(payload.createdAt);
  if (!Number.isFinite(createdAt) || now - createdAt > LIVE_SESSION_TTL_SECONDS * 1000) {
    throw new Error('Live session expired.');
  }

  return payload;
}

function buildLiveSetCookieHeader(value, { clear = false } = {}) {
  const secure = process.env.NODE_ENV === 'production' && process.env.GRIDSHIFT_COOKIE_SECURE !== 'false';
  const maxAge = clear ? 0 : LIVE_SESSION_TTL_SECONDS;
  const encoded = clear ? '' : encodeURIComponent(value);
  return [
    `${LIVE_SESSION_COOKIE}=${encoded}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
    secure ? 'Secure' : null,
  ].filter(Boolean).join('; ');
}

function normalizeLiveLeagueKey(value, provider = 'sleeper') {
  const raw = String(value ?? '').trim();
  if (!raw) return null;

  const prefixed = raw.includes(':');
  const [rawProvider, ...rest] = prefixed ? raw.split(':') : [provider, raw];
  const normalizedProvider = String(rawProvider || provider).trim().toLowerCase();
  const leagueId = (prefixed ? rest.join(':') : raw).trim();

  if (normalizedProvider !== 'sleeper') {
    throw new Error('Live scoring v8.1 supports Sleeper league IDs only.');
  }
  if (!leagueId) return null;
  return `sleeper:${leagueId}`;
}

function getAllowedLeagueKeys() {
  return String(process.env.GRIDSHIFT_LIVE_ALLOWED_LEAGUE_IDS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => normalizeLiveLeagueKey(entry))
    .filter(Boolean);
}

export function isLiveLeagueAllowed(value, provider = 'sleeper') {
  try {
    const leagueKey = normalizeLiveLeagueKey(value, provider);
    return Boolean(leagueKey && getAllowedLeagueKeys().includes(leagueKey));
  } catch {
    return false;
  }
}

export function liveSessionMatchesLeague(session, value, provider = 'sleeper') {
  if (!hasValue(value)) return true;
  try {
    const leagueKey = normalizeLiveLeagueKey(value, provider);
    return Boolean(leagueKey && session?.leagueKey === leagueKey);
  } catch {
    return false;
  }
}

function parsePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getLiveConfigStatus() {
  const hasApiKey = hasValue(process.env.GRIDSHIFT_BDL_API_KEY);
  const allowedLeagueKeys = getAllowedLeagueKeys();
  const hasAccessCode = hasValue(process.env.GRIDSHIFT_LIVE_ACCESS_CODE);
  const hasCookieSecret = hasValue(process.env.GRIDSHIFT_LIVE_COOKIE_SECRET)
    || hasValue(process.env.GRIDSHIFT_SESSION_SECRET);
  return {
    enabled: hasApiKey && allowedLeagueKeys.length > 0 && hasCookieSecret,
    provider: 'balldontlie',
    leagueProvider: 'sleeper',
    tier: process.env.GRIDSHIFT_BDL_TIER || null,
    apiKeyReady: hasApiKey,
    allowedLeagueCount: allowedLeagueKeys.length,
    leagueScopeEnabled: allowedLeagueKeys.length > 0,
    accessCodeRequired: hasAccessCode,
    cookieSigningReady: hasCookieSecret,
    mockPlaysEnabled: process.env.NODE_ENV !== 'production'
      && process.env.GRIDSHIFT_LIVE_MOCK_PLAYS === 'true',
    preseasonEnabled: isPreseasonAllowed(),
    cacheTtlMs: parsePositiveInteger(process.env.GRIDSHIFT_LIVE_CACHE_TTL_MS, 1000),
    finalTtlMs: parsePositiveInteger(process.env.GRIDSHIFT_LIVE_FINAL_TTL_MS, 14_400_000),
    archiveEnabled: process.env.GRIDSHIFT_LIVE_ARCHIVE_ENABLED !== 'false',
    maxRequestsPerMinute: parsePositiveInteger(process.env.GRIDSHIFT_LIVE_MAX_REQ_PER_MIN, 300),
  };
}

function getLiveSessionFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie ?? '');
  const value = cookies[LIVE_SESSION_COOKIE];
  if (!value) return null;
  return decryptLiveSession(value, getLiveCookieSecret());
}

function requireLiveSession(req) {
  const session = getLiveSessionFromRequest(req);
  if (!session?.leagueKey) {
    const error = new Error('GridShift Live session is required.');
    error.statusCode = 401;
    throw error;
  }
  requireAllowedLeague({ leagueKey: session.leagueKey });
  return session;
}

function requireAllowedLeague(input = {}) {
  const leagueKey = normalizeLiveLeagueKey(input.leagueId ?? input.leagueKey, input.provider ?? 'sleeper');
  if (!leagueKey) throw new Error('Sleeper league ID is required.');
  const allowed = new Set(getAllowedLeagueKeys());
  if (!allowed.has(leagueKey)) {
    throw new Error('This Sleeper league is not enabled for GridShift Live.');
  }
  return leagueKey;
}

const RATE_LIMIT_MAX_BUCKETS = 2_000;
let lastRateLimitPruneAt = 0;

function pruneRateLimitBuckets(now) {
  for (const [key, timestamps] of RATE_LIMIT_BUCKETS) {
    if (!timestamps.length || now - timestamps[timestamps.length - 1] >= RATE_LIMIT_WINDOW_MS) {
      RATE_LIMIT_BUCKETS.delete(key);
    }
  }
  while (RATE_LIMIT_BUCKETS.size >= RATE_LIMIT_MAX_BUCKETS) {
    const oldestKey = RATE_LIMIT_BUCKETS.keys().next().value;
    if (oldestKey === undefined) break;
    RATE_LIMIT_BUCKETS.delete(oldestKey);
  }
  lastRateLimitPruneAt = now;
}

function getClientRateLimitKey(req, session) {
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown').trim() || 'unknown';
  return `${session.leagueKey}|${ip}`;
}

function requireRateLimit(req, session) {
  const maxRequests = getLiveConfigStatus().maxRequestsPerMinute;
  if (!Number.isFinite(maxRequests) || maxRequests <= 0) return;

  const now = Date.now();
  if (now - lastRateLimitPruneAt >= RATE_LIMIT_WINDOW_MS || RATE_LIMIT_BUCKETS.size >= RATE_LIMIT_MAX_BUCKETS) {
    pruneRateLimitBuckets(now);
  }
  const key = getClientRateLimitKey(req, session);
  const bucket = (RATE_LIMIT_BUCKETS.get(key) ?? []).filter((timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS);
  if (bucket.length >= maxRequests) {
    RATE_LIMIT_BUCKETS.delete(key);
    RATE_LIMIT_BUCKETS.set(key, bucket);
    const error = new Error('GridShift Live is receiving too many requests. Try again in a few seconds.');
    error.statusCode = 429;
    throw error;
  }
  bucket.push(now);
  RATE_LIMIT_BUCKETS.delete(key);
  RATE_LIMIT_BUCKETS.set(key, bucket);
}

function sanitizeIntegerParam(value, { min = 1, max = 999999999, fallback = null } = {}) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

function sanitizeBooleanParam(value) {
  if (value == null || value === '') return null;
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes'].includes(normalized)) return true;
  if (['0', 'false', 'no'].includes(normalized)) return false;
  return null;
}

function appendArrayParam(params, key, values) {
  values
    .map((value) => sanitizeIntegerParam(value))
    .filter((value) => value != null)
    .forEach((value) => params.append(key, String(value)));
}

function splitCsvParam(value) {
  return String(value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

// Preseason is off-limits to Fantasy Live in production. The dev sandbox needs
// it to exercise the page against preseason games, so it can be opened only
// outside production and only with an explicit opt-in.
export function isPreseasonAllowed() {
  return process.env.NODE_ENV !== 'production'
    && process.env.GRIDSHIFT_LIVE_ALLOW_PRESEASON === 'true';
}

export function resolveLivePlaySeasonType(query = {}) {
  return isPreseasonAllowed()
    && ['pre', 'preseason', '1'].includes(String(query.seasonType ?? query.season_type ?? '').toLowerCase())
    ? 1
    : 2;
}

export function buildLiveGamesParams(query = {}) {
  const params = new URLSearchParams();
  params.set('per_page', String(DEFAULT_PER_PAGE));
  appendArrayParam(params, 'seasons[]', splitCsvParam(query.seasons ?? query.season));
  appendArrayParam(params, 'weeks[]', splitCsvParam(query.weeks ?? query.week));
  appendArrayParam(params, 'team_ids[]', splitCsvParam(query.teamIds ?? query.team_ids));
  // Fantasy Live is regular/postseason-only. Do not let a caller opt this
  // route into BALLDONTLIE's supported preseason season type (1). The dev
  // sandbox is the one exception, and only when explicitly enabled.
  const wantsPreseason = String(query.seasonType ?? query.season_type ?? '')
    .trim()
    .toLowerCase();
  if (isPreseasonAllowed() && (wantsPreseason === 'pre' || wantsPreseason === '1')) {
    // Preseason and regular-season weeks share numbering, so an unscoped
    // request for week 3 returns both. Ask for preseason alone.
    params.append('season_type[]', '1');
  } else {
    params.append('season_type[]', '2');
    params.append('season_type[]', '3');
  }

  const dateValues = splitCsvParam(query.dates ?? query.date)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date));
  dateValues.forEach((date) => params.append('dates[]', date));

  const postseason = sanitizeBooleanParam(query.postseason);
  if (postseason != null) params.set('postseason', String(postseason));
  return params;
}

function buildGameScopedParams(gameId, query = {}) {
  const normalizedGameId = sanitizeIntegerParam(gameId);
  if (!normalizedGameId) {
    const error = new Error('A valid BALLDONTLIE game ID is required.');
    error.statusCode = 400;
    throw error;
  }

  const params = new URLSearchParams();
  params.set('per_page', String(DEFAULT_PER_PAGE));
  const cursor = sanitizeIntegerParam(query.cursor);
  if (cursor) params.set('cursor', String(cursor));
  return { normalizedGameId, params };
}

function parseMultiGameIds(query = {}) {
  const gameIds = [...new Set(splitCsvParam(query.gameIds ?? query.game_ids)
    .map((value) => sanitizeIntegerParam(value))
    .filter((value) => value != null))];
  if (!gameIds.length) {
    const error = new Error('At least one valid BALLDONTLIE game ID is required.');
    error.statusCode = 400;
    throw error;
  }
  return gameIds;
}

function buildGameStatsParams(gameId) {
  const params = new URLSearchParams();
  params.set('per_page', String(DEFAULT_PER_PAGE));
  params.append('game_ids[]', String(gameId));
  return params;
}

function groupStatsByGameId(rows = []) {
  return rows.reduce((groups, row) => {
    const rawGameId = row?.game?.id ?? row?.game_id ?? row?.gameId;
    if (rawGameId == null) return groups;
    const gameId = String(rawGameId);
    groups[gameId] = groups[gameId] ?? [];
    groups[gameId].push(row);
    return groups;
  }, {});
}

// A response is cached for the long final TTL only when every game it covers
// is over. A week's game list starts with Thursday's game, so reading the
// first row alone froze Sunday's statuses (and their plays) for hours once
// Thursday finished. Stats rows carry their game as `row.game`.
function getCacheTtlMs(payload = null) {
  const data = payload?.data;
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const games = rows.map((row) => (row?.status != null ? row : row?.game)).filter(Boolean);
  const allFinal = games.length > 0 && games.length === rows.length && games.every((game) => isFinalGame(game));
  return allFinal ? getLiveConfigStatus().finalTtlMs : getLiveRefreshTtlMs();
}

function getLiveRefreshTtlMs() {
  return Math.max(getLiveConfigStatus().cacheTtlMs, LIVE_PROVIDER_REFRESH_FLOOR_MS);
}

function buildLiveResponse(payload, cacheInfo, session, gatewayStatus = null) {
  return {
    ok: true,
    data: payload?.data ?? [],
    meta: payload?.meta ?? null,
    session: {
      enabled: true,
      leagueKey: session.leagueKey,
      provider: session.provider,
      canDisable: session.accessCodeVerified === true,
    },
    cache: {
      hit: Boolean(cacheInfo?.hit),
      coalesced: Boolean(cacheInfo?.coalesced),
      stale: Boolean(cacheInfo?.stale),
      // Served from the finished-game archive on disk, not the provider.
      archived: Boolean(cacheInfo?.archived),
      // Provider requests this response cost (0 when served from a cache or
      // the archive). Read by the browser's live-load trace.
      providerRequests: Number(cacheInfo?.providerRequests) || 0,
      ageMs: cacheInfo?.ageMs ?? 0,
      ttlMs: cacheInfo?.ttlMs ?? getLiveConfigStatus().cacheTtlMs,
      fetchedAt: cacheInfo?.fetchedAt ?? new Date().toISOString(),
    },
    ...(cacheInfo?.freshness ? { freshness: cacheInfo.freshness } : {}),
    ...(gatewayStatus ? {
      capabilities: gatewayStatus.capabilities,
      cadence: gatewayStatus.cadence,
      rateLimit: gatewayStatus.rateLimit,
    } : {}),
  };
}

function sendLiveError(res, error, fallbackMessage) {
  return res.status(error?.statusCode ?? 400).set('Cache-Control', 'no-store').json({
    ok: false,
    error: error?.message ?? fallbackMessage,
  });
}

/**
 * The provider reads behind Fantasy Live, shared with the push watcher
 * (pushWatcher.js). Both callers go through these functions, so they build the
 * same gateway paths, parameters, freshness keys and lanes, and one cache
 * entry serves every viewer and the watcher alike.
 */
export function createLiveDataReader({
  gateway,
  snapshotStore,
  archive = null,
  applyScheduleKickoffs = (games) => games,
  now = () => Date.now(),
} = {}) {
  async function fetchCachedBdl(endpoint, params, capability) {
    const baseTtlMs = getLiveRefreshTtlMs();
    const result = await gateway.request({
      path: endpoint,
      params,
      capability,
      paginate: true,
      cacheTtlMs: baseTtlMs,
      staleTtlMs: Math.max(getLiveConfigStatus().finalTtlMs, 5 * 60_000),
      refreshAfterMs: baseTtlMs,
      freshnessKey: `fantasy-live:${baseTtlMs}`,
      lane: capability === 'games' ? 'live-core' : 'details',
      resolveCacheTtlMs: (payload) => getCacheTtlMs(payload),
    });
    return {
      payload: result.payload,
      cacheInfo: {
        ...result.cache,
        providerRequests: result.accounting?.upstreamRequests ?? 0,
        ageMs: result.freshness.ageMs,
        ttlMs: getCacheTtlMs(result.payload),
        fetchedAt: result.freshness.providerFetchedAt,
        freshness: result.freshness,
      },
    };
  }

  /** A week's games, from the same query the Fantasy Live route reads. */
  async function getGames(query = {}) {
    const params = buildLiveGamesParams(query);
    const { payload, cacheInfo } = await readThroughFinishedArchive({
      archive,
      now,
      key: `games:${new URLSearchParams([...params].sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y))).toString()}`,
      fetchFresh: () => fetchCachedBdl('/nfl/v1/games', params, 'games'),
    });
    // Keep the provider cache/archive raw. The current shared schedule owns
    // kickoff while game ids, scores and clock anchors remain provider data.
    const data = params.get('season_type[]') === '1' ? payload.data : applyScheduleKickoffs(payload.data, {
      season: query.season, week: query.week,
    });
    return { payload, cacheInfo, data };
  }

  function getGameStats(gameId) {
    return readThroughFinishedArchive({
      archive,
      now,
      key: `stats:${gameId}`,
      fetchFresh: () => fetchCachedBdl('/nfl/v1/stats', buildGameStatsParams(gameId), 'stats'),
    });
  }

  function getPlays(gameId, seasonType = 2) {
    return snapshotStore.getPlays({ gameId, seasonType });
  }

  return { getGames, getGameStats, getPlays, refreshMs: snapshotStore.refreshMs };
}

export function createLiveRouter({
  gateway: injectedGateway,
  snapshotStore: injectedSnapshotStore,
  applyScheduleKickoffs = (games) => games,
  // The on-disk archive of finished games (livePlaysArchive.js). Finished
  // weeks' game lists and finished games' player stats are escrowed there, so
  // a finished game is read from the provider a bounded number of times ever.
  archive = null,
  fetcher = fetch,
  env = process.env,
  now = () => Date.now(),
} = {}) {
  const router = express.Router();
  // Time spent in this process per response, as a Server-Timing header: the
  // browser's Network panel and the live-load trace (companionDebug.liveReport)
  // separate it from time on the wire.
  router.use((req, res, next) => {
    const startedAt = process.hrtime.bigint();
    const json = res.json.bind(res);
    res.json = (body) => {
      const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
      if (!res.headersSent) res.set('Server-Timing', `app;dur=${ms.toFixed(1)}`);
      return json(body);
    };
    next();
  });
  const gateway = injectedGateway ?? createBalldontlieGateway({ fetcher, env });
  const snapshotStore = injectedSnapshotStore ?? createLiveGameSnapshotStore({ gateway, archive });

  const reader = createLiveDataReader({ gateway, snapshotStore, archive, applyScheduleKickoffs, now });

  function buildSessionStatus(session) {
    return {
      enabled: true,
      leagueKey: session.leagueKey,
      provider: session.provider,
      canDisable: session.accessCodeVerified === true,
    };
  }

  router.get('/status', (req, res) => {
    let session = null;
    try {
      session = getLiveSessionFromRequest(req);
    } catch {
      session = null;
    }

    const requestedLeagueId = req.query.leagueId ?? req.query.leagueKey;
    let leagueAllowed = null;
    if (hasValue(requestedLeagueId)) {
      try {
        leagueAllowed = isLiveLeagueAllowed(requestedLeagueId, req.query.provider ?? 'sleeper');
      } catch {
        leagueAllowed = false;
      }
    }

    const sessionMatchesRequestedLeague = liveSessionMatchesLeague(session, requestedLeagueId, req.query.provider ?? 'sleeper');
    const config = getLiveConfigStatus();
    res.set('Cache-Control', 'no-store').json({
      ok: true,
      live: {
        ...config,
        ...gateway.getStatus(),
        leagueAllowed,
      },
      // A session cookie outlives the server's configuration (it lasts a
      // week). Without a BALLDONTLIE key every live request would fail, so a
      // session only counts while live scoring is configured.
      session: session && sessionMatchesRequestedLeague && config.enabled
        ? buildSessionStatus(session)
        : { enabled: false },
    });
  });

  router.post('/session', (req, res) => {
    try {
      const status = getLiveConfigStatus();
      if (!status.enabled) {
        return res.status(503).set('Cache-Control', 'no-store').json({
          ok: false,
          error: 'GridShift Live is not configured on this server.',
          live: status,
        });
      }

      const leagueKey = requireAllowedLeague(req.body ?? {});
      const requiredAccessCode = String(process.env.GRIDSHIFT_LIVE_ACCESS_CODE ?? '').trim();
      const providedAccessCode = String(req.body?.accessCode ?? '').trim();
      if (requiredAccessCode && providedAccessCode !== requiredAccessCode) {
        return res.status(403).set('Cache-Control', 'no-store').json({
          ok: false,
          error: 'Live access code is invalid.',
        });
      }

      const session = {
        provider: 'sleeper',
        leagueKey,
        leagueId: leagueKey.replace(/^sleeper:/, ''),
        // The allowlist is sufficient when no optional access code is
        // configured. In that mode the viewer may clear their own browser
        // session; a configured code still protects session shutdown.
        accessCodeVerified: !requiredAccessCode || providedAccessCode === requiredAccessCode,
        createdAt: new Date().toISOString(),
      };
      const encrypted = encryptLiveSession(session, getLiveCookieSecret());
      return res
        .set('Cache-Control', 'no-store')
        .set('Set-Cookie', buildLiveSetCookieHeader(encrypted))
        .json({ ok: true, session: buildSessionStatus(session) });
    } catch (error) {
      return res.status(400).set('Cache-Control', 'no-store').json({
        ok: false,
        error: error?.message ?? 'Could not enable GridShift Live.',
      });
    }
  });

  router.delete('/session', (req, res) => {
    let session = null;
    try {
      session = getLiveSessionFromRequest(req);
    } catch {
      // A malformed or expired cookie can still be cleared safely.
      session = null;
    }
    if (session?.leagueKey && session.accessCodeVerified !== true) {
      return res.status(403).set('Cache-Control', 'no-store').json({
        ok: false,
        error: 'Turning off Live requires the server passphrase.',
      });
    }
    res
      .set('Cache-Control', 'no-store')
      .set('Set-Cookie', buildLiveSetCookieHeader('', { clear: true }))
      .json({ ok: true, session: { enabled: false } });
  });

  router.get('/games', async (req, res) => {
    try {
      const session = requireLiveSession(req);
      requireRateLimit(req, session);
      const { payload, cacheInfo, data } = await reader.getGames(req.query);
      return res.set('Cache-Control', 'no-store').json(buildLiveResponse({ ...payload, data }, cacheInfo, session, gateway.getStatus()));
    } catch (error) {
      return sendLiveError(res, error, 'Could not load live games.');
    }
  });

  router.get('/game/:gameId/plays', async (req, res) => {
    try {
      const session = requireLiveSession(req);
      requireRateLimit(req, session);
      const { normalizedGameId } = buildGameScopedParams(req.params.gameId, req.query);
      const seasonType = resolveLivePlaySeasonType(req.query);
      const snapshot = await reader.getPlays(normalizedGameId, seasonType);
      const payload = { data: snapshot.plays, meta: snapshot.meta };
      const cacheInfo = {
        ...snapshot.cache,
        providerRequests: snapshot.accounting?.upstreamRequests ?? 0,
        ageMs: snapshot.freshness.ageMs,
        ttlMs: snapshotStore.refreshMs,
        fetchedAt: snapshot.freshness.providerFetchedAt,
        freshness: snapshot.freshness,
      };
      return res.set('Cache-Control', 'no-store').json(buildLiveResponse(payload, cacheInfo, session, gateway.getStatus()));
    } catch (error) {
      return sendLiveError(res, error, 'Could not load live plays.');
    }
  });

  const fetchGameStats = (gameId) => reader.getGameStats(gameId);

  // One provider request (and cache entry) per game rather than one for the
  // whole set: a finished game's stats are then cached for the long final TTL
  // and shared by every matchup and viewer, so only live games are refetched.
  // A combined request was keyed by the exact game set, never outlived the 1s
  // live TTL, and re-read every page of finished games on each poll.
  router.get('/player-stats', async (req, res) => {
    try {
      const session = requireLiveSession(req);
      requireRateLimit(req, session);
      const gameIds = parseMultiGameIds(req.query);
      const results = await Promise.all(gameIds.map((gameId) => fetchGameStats(gameId)));
      const data = results.flatMap((result) => (Array.isArray(result.payload?.data) ? result.payload.data : []));
      const infos = results.map((result) => result.cacheInfo);
      const oldest = infos.reduce((worst, info) => (info.ageMs > worst.ageMs ? info : worst), infos[0]);
      const cacheInfo = {
        hit: infos.every((info) => info.hit),
        coalesced: infos.some((info) => info.coalesced),
        stale: infos.some((info) => info.stale),
        archived: infos.every((info) => info.archived),
        providerRequests: infos.reduce((sum, info) => sum + (Number(info.providerRequests) || 0), 0),
        ageMs: oldest.ageMs,
        ttlMs: Math.min(...infos.map((info) => info.ttlMs)),
        fetchedAt: oldest.fetchedAt,
        freshness: oldest.freshness,
      };
      const response = buildLiveResponse({ data, meta: null }, cacheInfo, session, gateway.getStatus());
      return res.set('Cache-Control', 'no-store').json({
        ...response,
        games: groupStatsByGameId(response.data),
      });
    } catch (error) {
      return sendLiveError(res, error, 'Could not load live player stats.');
    }
  });

  router.get('/game/:gameId/player-stats', async (req, res) => {
    try {
      const session = requireLiveSession(req);
      requireRateLimit(req, session);
      const { normalizedGameId } = buildGameScopedParams(req.params.gameId, req.query);
      const { payload, cacheInfo } = await fetchGameStats(normalizedGameId);
      return res.set('Cache-Control', 'no-store').json(buildLiveResponse(payload, cacheInfo, session, gateway.getStatus()));
    } catch (error) {
      return sendLiveError(res, error, 'Could not load live player stats.');
    }
  });

  return router;
}
