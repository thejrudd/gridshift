import process from 'node:process';
import { getTeamAbbr, isFinalGame } from '../src/utils/liveScoringFeed.js';
import { fetchStatisticsScoresGames } from './statisticsScoresHandlers.js';

const DEFAULT_INTERVAL_MS = 120_000;
const MIN_INTERVAL_MS = 15_000;
const DEFAULT_INITIAL_DELAY_MS = 15_000;
const DEFAULT_MAX_GAMES_PER_TICK = 4;
const DEFAULT_GAME_DELAY_MS = 3_000;
const DEFAULT_MIN_REMAINING_RPM = 20;
const PRE_SEASON_BUFFER_MS = 24 * 60 * 60_000;
const POST_REGULAR_BUFFER_MS = 8 * 24 * 60 * 60_000;

function defaultSeasonForMs(nowMs = Date.now()) {
  const date = new Date(nowMs);
  return date.getUTCMonth() >= 2 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
}

function parseIntBounded(value, fallback, min) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, parsed);
}

function isRegularGame(game) {
  if (!game) return false;
  if (game.postseason === true) return false;
  if (Number(game.seasonType) === 3 || Number(game.season_type) === 3) return false;
  if (Number(game.seasonType) === 1 || Number(game.season_type) === 1) return false;
  return true;
}

export function isRegularSeasonActive({
  seasonSchedule = null,
  games = null,
  nowMs = Date.now(),
} = {}) {
  const schedule = typeof seasonSchedule?.getSchedule === 'function'
    ? seasonSchedule.getSchedule()
    : seasonSchedule;
  const scheduleGames = Array.isArray(schedule?.games) ? schedule.games.filter(isRegularGame) : [];
  if (scheduleGames.length > 0) {
    const kickoffs = scheduleGames
      .map((game) => Date.parse(game.kickoff ?? game.date ?? ''))
      .filter(Number.isFinite);
    if (kickoffs.length > 0) {
      const minKickoff = Math.min(...kickoffs);
      const maxKickoff = Math.max(...kickoffs);
      return nowMs >= minKickoff - PRE_SEASON_BUFFER_MS
        && nowMs <= maxKickoff + POST_REGULAR_BUFFER_MS;
    }
  }

  const feedGames = Array.isArray(games) ? games.filter(isRegularGame) : [];
  if (feedGames.length > 0) {
    const kickoffs = feedGames
      .map((game) => Date.parse(game.date ?? game.kickoff ?? ''))
      .filter(Number.isFinite);
    if (kickoffs.length > 0) {
      const minKickoff = Math.min(...kickoffs);
      const maxKickoff = Math.max(...kickoffs);
      return nowMs >= minKickoff - PRE_SEASON_BUFFER_MS
        && nowMs <= maxKickoff + POST_REGULAR_BUFFER_MS;
    }
    return feedGames.some((game) => !isFinalGame(game));
  }

  return false;
}

export function getSeasonSyncConfig({ env = process.env } = {}) {
  return Object.freeze({
    enabled: String(env.GRIDSHIFT_SEASON_SYNC_ENABLED ?? 'true').trim().toLowerCase() !== 'false',
    intervalMs: parseIntBounded(env.GRIDSHIFT_SEASON_SYNC_INTERVAL_MS, DEFAULT_INTERVAL_MS, MIN_INTERVAL_MS),
    initialDelayMs: parseIntBounded(env.GRIDSHIFT_SEASON_SYNC_INITIAL_DELAY_MS, DEFAULT_INITIAL_DELAY_MS, 0),
    maxGamesPerTick: parseIntBounded(env.GRIDSHIFT_SEASON_SYNC_MAX_GAMES_PER_TICK, DEFAULT_MAX_GAMES_PER_TICK, 1),
    gameDelayMs: parseIntBounded(env.GRIDSHIFT_SEASON_SYNC_GAME_DELAY_MS, DEFAULT_GAME_DELAY_MS, 0),
    minRemainingRpm: parseIntBounded(env.GRIDSHIFT_SEASON_SYNC_MIN_REMAINING_RPM, DEFAULT_MIN_REMAINING_RPM, 1),
  });
}

function finishedGamesSignature(games = []) {
  return games
    .filter((game) => isRegularGame(game) && isFinalGame(game))
    .sort((left, right) => Number(left.id) - Number(right.id))
    .map((game) => `${game.id}:${game.home_team_score ?? ''}:${game.visitor_team_score ?? ''}`)
    .join(',');
}

export function createSeasonSyncWorker({
  config = getSeasonSyncConfig(),
  gateway = null,
  archive = null,
  statsStore = null,
  gameDetails = null,
  teamSeasonService = null,
  playerSeasonService = null,
  playInsights = null,
  seasonSchedule = null,
  env = process.env,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  let running = false;
  let stopped = false;
  let intervalTimer = null;
  let initialTimer = null;
  let lastSnapshotSignature = '';

  const state = {
    enabled: Boolean(config?.enabled),
    running: false,
    lastTickAt: null,
    lastSkipReason: null,
    lastSeason: null,
    warmedGames: 0,
    rebuiltSnapshots: 0,
    lastError: null,
  };

  function hasHeadroom() {
    const rateLimit = gateway?.getStatus?.()?.rateLimit;
    if (!rateLimit) return false;
    if (rateLimit.cooldownActive || (rateLimit.backoffUntil && Date.parse(rateLimit.backoffUntil) > now())) return false;
    return Number(rateLimit.remainingRequests ?? 0) >= (config.minRemainingRpm ?? DEFAULT_MIN_REMAINING_RPM);
  }

  function isGameWarmed(gameId) {
    if (!archive) return false;
    const boxRecord = archive.get(`scores-detail:2:${gameId}`);
    if (!boxRecord?.payload?.data) return false;
    if (gateway?.supports?.('plays')) {
      const playRecord = archive.get(`${gameId}:2`);
      if (!Array.isArray(playRecord?.payload?.data) || playRecord.payload.data.length === 0) {
        return false;
      }
    }
    return true;
  }

  async function tick() {
    if (running || stopped) return { skipped: stopped ? 'stopped' : 'already-running' };
    if (!config.enabled) {
      state.lastSkipReason = 'disabled';
      return { skipped: 'disabled' };
    }
    if (!gateway?.supports?.('games') || !statsStore) {
      state.lastSkipReason = !statsStore ? 'no-stats-store' : 'provider-unavailable';
      return { skipped: state.lastSkipReason };
    }

    const nowMs = now();
    const schedule = typeof seasonSchedule?.getSchedule === 'function'
      ? seasonSchedule.getSchedule()
      : seasonSchedule;
    const season = Number(schedule?.season) || defaultSeasonForMs(nowMs);
    state.lastSeason = season;

    if (schedule?.games?.length > 0 && !isRegularSeasonActive({ seasonSchedule: schedule, nowMs })) {
      state.lastSkipReason = 'outside-regular-season';
      state.lastTickAt = new Date(nowMs).toISOString();
      return { skipped: 'outside-regular-season', season };
    }

    if (!hasHeadroom()) {
      state.lastSkipReason = 'rate-limit-headroom';
      state.lastTickAt = new Date(nowMs).toISOString();
      return { skipped: 'rate-limit-headroom', season };
    }

    running = true;
    state.running = true;
    state.lastError = null;
    state.lastSkipReason = null;

    let tickWarmed = 0;
    let tickSnapshots = 0;

    try {
      const gamesPayload = await fetchStatisticsScoresGames({
        season,
        phase: 'regular',
        gateway,
        env,
        statsStore,
        now,
      });
      const allGames = Array.isArray(gamesPayload.games) ? gamesPayload.games : [];
      if (!isRegularSeasonActive({ seasonSchedule: schedule, games: allGames, nowMs })) {
        state.lastSkipReason = 'outside-regular-season';
        state.lastTickAt = new Date(now()).toISOString();
        return { skipped: 'outside-regular-season', season };
      }

      const finals = allGames
        .filter((game) => isRegularGame(game) && isFinalGame(game) && Number.isFinite(Number(game.id)))
        .sort((left, right) => String(left.date ?? '').localeCompare(String(right.date ?? '')));

      if (gameDetails) {
        const unwarmed = finals.filter((game) => !isGameWarmed(game.id));
        const budget = Math.min(unwarmed.length, config.maxGamesPerTick ?? DEFAULT_MAX_GAMES_PER_TICK);
        for (let index = 0; index < budget; index += 1) {
          if (stopped || !hasHeadroom()) break;
          const game = unwarmed[index];
          await gameDetails.get({ gameId: game.id, phase: 'regular' });
          tickWarmed += 1;
          state.warmedGames += 1;
          if (index + 1 < budget && config.gameDelayMs > 0 && !stopped) {
            await sleep(config.gameDelayMs);
          }
        }
      }

      if (stopped) {
        state.lastTickAt = new Date(now()).toISOString();
        return { warmed: tickWarmed, snapshots: 0, season, stopped: true };
      }

      let resolvedTeamStatRows = null;
      if (teamSeasonService?.leagueTeamStats && hasHeadroom()) {
        try {
          resolvedTeamStatRows = await teamSeasonService.leagueTeamStats(season, allGames);
        } catch {
          resolvedTeamStatRows = null;
        }
      }

      if (playerSeasonService?.warmCompletedWeeks) {
        try {
          await playerSeasonService.warmCompletedWeeks(season);
        } catch {
          // Sleeper pool warm failure never blocks game archive progress.
        }
      }

      if (playInsights?.seasonWithMeta) {
        try {
          // Rebuilds only when a newly archived final changes its version.
          await playInsights.seasonWithMeta({ season });
        } catch {
          // Play insights never block game archive progress.
        }
      }

      const signature = `${season}|${finishedGamesSignature(allGames)}|ts:${resolvedTeamStatRows?.length ?? 0}`;
      const regularTeamsPresent = allGames.some((game) => (
        getTeamAbbr(game.home_team?.abbreviation ?? '') && getTeamAbbr(game.visitor_team?.abbreviation ?? '')
      ));
      if (regularTeamsPresent && signature !== lastSnapshotSignature && teamSeasonService?.buildAndStoreTeamSnapshots) {
        tickSnapshots = await teamSeasonService.buildAndStoreTeamSnapshots({
          season,
          games: allGames,
          teamStatRows: resolvedTeamStatRows,
        });
        if (tickSnapshots > 0) {
          lastSnapshotSignature = signature;
          state.rebuiltSnapshots += tickSnapshots;
        }
      }

      state.lastTickAt = new Date(now()).toISOString();
      return { season, warmed: tickWarmed, snapshots: tickSnapshots };
    } catch (error) {
      state.lastError = error?.message ?? String(error);
      state.lastTickAt = new Date(now()).toISOString();
      return { season, warmed: tickWarmed, snapshots: tickSnapshots, error: state.lastError };
    } finally {
      running = false;
      state.running = false;
    }
  }

  function start() {
    if (!config.enabled) return;
    stopped = false;
    if (!initialTimer && config.initialDelayMs > 0) {
      initialTimer = setTimeout(() => {
        initialTimer = null;
        tick().catch(() => {});
      }, config.initialDelayMs);
      initialTimer.unref?.();
    } else if (config.initialDelayMs === 0) {
      tick().catch(() => {});
    }
    if (!intervalTimer) {
      intervalTimer = setInterval(() => {
        tick().catch(() => {});
      }, config.intervalMs);
      intervalTimer.unref?.();
    }
  }

  function stop() {
    stopped = true;
    if (initialTimer) {
      clearTimeout(initialTimer);
      initialTimer = null;
    }
    if (intervalTimer) {
      clearInterval(intervalTimer);
      intervalTimer = null;
    }
  }

  function getStatus() {
    return { ...state };
  }

  return {
    tick,
    start,
    stop,
    getStatus,
  };
}
