import { fetchEspnScoreboardWeek, NFL_SEASON_PHASES } from '../utils/espnNflScoreboard.js';
import { POSTSEASON_PHASE } from '../utils/nflPostseason.js';
import { normalizeStatisticsScoresProvider } from '../utils/statisticsScoresProvider.js';

async function parseScoresResponse(response, fallbackMessage) {
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok || payload?.ok === false) {
    throw new Error(payload?.error || fallbackMessage);
  }
  return payload;
}

function appendSource(params, source) {
  const normalized = normalizeStatisticsScoresProvider(source);
  if (normalized) params.set('source', normalized);
  return params;
}

// For `postseason`, `week` is the playoff round, 1–4 (nflPostseason.js).
const API_PHASES = new Set([...Object.values(NFL_SEASON_PHASES), POSTSEASON_PHASE]);

function normalizePhase(phase) {
  const normalized = String(phase ?? '').trim().toLowerCase();
  return API_PHASES.has(normalized) ? normalized : null;
}

function appendPhase(params, phase) {
  const normalized = normalizePhase(phase);
  if (normalized) params.set('phase', normalized);
  return params;
}

export async function getStatisticsScoresStatus({ source, signal } = {}) {
  const params = appendSource(new URLSearchParams(), source);
  const query = params.size ? `?${params}` : '';
  const response = await fetch(`/api/statistics/scores/status${query}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseScoresResponse(response, 'Could not load the Statistics Scores provider status.');
}

export async function getStatisticsScoresGames({ season, phase, source, signal } = {}) {
  const expectedPhase = normalizePhase(phase);
  const params = appendPhase(
    appendSource(new URLSearchParams({ season: String(season) }), source),
    phase,
  );
  const response = await fetch(`/api/statistics/scores/games?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  const payload = await parseScoresResponse(response, 'Could not load BALLDONTLIE Scores data.');
  if (expectedPhase && payload.phase !== expectedPhase) {
    throw new Error('The local Statistics Scores API is out of date. Restart npm run dev, then select BALLDONTLIE again.');
  }
  return payload;
}

async function getServerEspnWeek({ season, phase, week, signal }) {
  const params = appendPhase(new URLSearchParams({
    season: String(season),
    week: String(week),
  }), phase);
  const response = await fetch(`/api/statistics/scores/espn-week?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  const payload = await parseScoresResponse(response, 'Could not load ESPN live scores.');
  const expectedPhase = normalizePhase(phase);
  if (expectedPhase && payload.phase !== expectedPhase) {
    throw new Error('The Statistics Scores ESPN response used the wrong NFL phase.');
  }
  return payload;
}

// A source that hangs must still leave time for the next one.
const SOURCE_TIMEOUT_MS = 6_000;
const ESPN_REFRESH_MS = { live: 8_000, idle: 30_000 };
// After ESPN refuses (403) or limits (429) this browser, it gets no score requests for this long.
const BROWSER_ESPN_PAUSE_MS = { 403: 15 * 60_000, 429: 60_000 };
// A refusal can reach the page as a plain network error. Then pause only while the server answers.
const BROWSER_ESPN_UNCLEAR_PAUSE_MS = 5 * 60_000;
let browserEspnPausedUntil = 0;

export function resetBrowserEspnPause() {
  browserEspnPausedUntil = 0;
}

function pauseBrowserEspn(pauseMs) {
  browserEspnPausedUntil = Math.max(browserEspnPausedUntil, Date.now() + pauseMs);
}

async function withSourceTimeout(signal, run) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeoutId = setTimeout(abort, SOURCE_TIMEOUT_MS);
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', abort);
  }
}

async function getBrowserEspnWeek({ season, phase, week, signal }) {
  const scoreboard = await withSourceTimeout(signal, (timed) => (
    fetchEspnScoreboardWeek({ season, week, phase, signal: timed })
  ));
  if (!Array.isArray(scoreboard?.events)) throw new Error('ESPN returned an unknown scoreboard format.');
  return {
    ok: true,
    provider: 'espn',
    source: 'browser',
    season: Number(season),
    phase,
    week: Number(week),
    scoreboard,
    cache: { hit: false, fetchedAt: new Date().toISOString() },
  };
}

// The browser asks ESPN first and the server is the backup: ESPN can refuse a
// hosted server's network (403) while it answers browsers, and some browsers
// block ESPN. Every ESPN scoreboard consumer (Standings, Playoff Picture,
// Schedule, Scores, Heatmap, Playoff Leagues) reads this function.
export async function getStatisticsScoresEspnWeek({ season, phase, week, signal } = {}) {
  if (Date.now() < browserEspnPausedUntil) return getServerEspnWeek({ season, phase, week, signal });
  try {
    return await getBrowserEspnWeek({
      season, phase: normalizePhase(phase) ?? NFL_SEASON_PHASES.REGULAR, week, signal,
    });
  } catch (browserError) {
    if (signal?.aborted) throw browserError;
    const pauseMs = BROWSER_ESPN_PAUSE_MS[browserError?.status];
    if (pauseMs) pauseBrowserEspn(pauseMs);
    const payload = await getServerEspnWeek({ season, phase, week, signal });
    // An odd answer for one week is not a refusal; a network error or a timeout can be.
    if (browserError instanceof TypeError || browserError?.name === 'AbortError') pauseBrowserEspn(BROWSER_ESPN_UNCLEAR_PAUSE_MS);
    return payload;
  }
}

/** One ESPN scoreboard, for the season loaders in espnNflScoreboard.js. */
export async function loadEspnScoreboardWeek(query) {
  return (await getStatisticsScoresEspnWeek(query)).scoreboard;
}

async function getServerLiveWeek({ season, phase, week, signal }) {
  const params = appendPhase(new URLSearchParams({
    season: String(season),
    week: String(week),
  }), phase);
  // The browser asks ESPN itself, so the server must not spend time on it.
  params.set('espn', 'browser');
  const response = await fetch(`/api/statistics/scores/live-week?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  const payload = await parseScoresResponse(response, 'Could not load the live NFL scoreboard snapshot.');
  const expectedPhase = normalizePhase(phase);
  if (expectedPhase && payload.phase !== expectedPhase) {
    throw new Error('The Statistics Scores live response used the wrong NFL phase.');
  }
  return payload;
}

/** BALLDONTLIE games when the server has them, else ESPN's scoreboard. */
export async function getStatisticsScoresLiveWeek({ season, phase, week, signal } = {}) {
  let live = { fallbackReason: 'balldontlie-unavailable' };
  let serverError = null;
  try {
    live = await withSourceTimeout(signal, (timed) => (
      getServerLiveWeek({ season, phase, week, signal: timed })
    ));
    if (live.provider !== 'espn' || live.scoreboard) return live;
  } catch (error) {
    if (signal?.aborted) throw error;
    serverError = error;
  }
  try {
    const espn = await getStatisticsScoresEspnWeek({ season, phase, week, signal });
    // ESPN's own pace, so a fallback never polls it at the live provider's rate.
    const fetchedAt = espn.cache?.fetchedAt ?? new Date().toISOString();
    const isLive = espn.scoreboard?.events?.some((event) => event?.status?.type?.state === 'in');
    const freshness = { providerFetchedAt: fetchedAt, receivedAt: fetchedAt, ageMs: 0, stale: false, refreshAfterMs: ESPN_REFRESH_MS[isLive ? 'live' : 'idle'] };
    return { ...live, ...espn, freshness };
  } catch (espnError) {
    throw serverError ?? espnError;
  }
}

export async function getStatisticsScoresWeekExport({
  season,
  phase = 'regular',
  week,
  detail = 'box_score',
  signal,
} = {}) {
  const params = appendPhase(new URLSearchParams({
    season: String(season),
    week: String(week),
    detail: String(detail),
  }), phase);
  const response = await fetch(`/api/statistics/scores/week-export?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  const payload = await parseScoresResponse(response, 'Could not load the NFL week export package.');
  const expectedPhase = normalizePhase(phase);
  if (expectedPhase && payload.phase !== expectedPhase) {
    throw new Error('The Statistics Scores export response used the wrong NFL phase.');
  }
  return payload;
}

export async function getStatisticsScoresGamePlays(gameId, { signal } = {}) {
  const response = await fetch(`/api/statistics/scores/game/${encodeURIComponent(gameId)}/plays`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseScoresResponse(response, 'Could not load BALLDONTLIE game detail.');
}

export async function getStatisticsScoresGameDetail(gameId, { phase, signal, includePlays = true } = {}) {
  const params = appendPhase(new URLSearchParams(), phase);
  if (!includePlays) params.set('plays', '0');
  const query = params.size ? `?${params}` : '';
  const response = await fetch(`/api/statistics/scores/game/${encodeURIComponent(gameId)}/detail${query}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseScoresResponse(response, 'Could not load BALLDONTLIE game detail.');
}

export async function getStatisticsScoresPreseason({ season, source, signal } = {}) {
  const params = appendSource(new URLSearchParams({ season: String(season) }), source);
  const response = await fetch(`/api/statistics/scores/preseason?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseScoresResponse(response, 'Could not load BALLDONTLIE preseason scores.');
}

// ESPN season team statistics for the Schedule NFL matchup drill-in, through
// the sidecar cache. Resolves to `{ team, season, stats }` where `stats` is
// keyed "<category>.<stat>".
export async function getNflTeamSeasonStats({ team, season, signal } = {}) {
  const params = new URLSearchParams({ team: String(team ?? ''), season: String(season ?? '') });
  const response = await fetch(`/api/statistics/scores/team-stats?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseScoresResponse(response, 'Could not load ESPN team statistics.');
}
