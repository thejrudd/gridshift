import { getTeamAbbr, isFinalGame } from '../src/utils/liveScoringFeed.js';
import { BOX_SCORE_CORRECTION_WINDOW_MS } from './statisticsScoresHandlers.js';

const DEFAULT_FROM_SEASON = 2002;
const DEFAULT_TO_SEASON = 2025;
const DEFAULT_PBP_FROM = 2022;
const DEFAULT_WINDOW = '02:00-06:00';
const DEFAULT_TZ = 'America/Chicago';
const DEFAULT_RPM = 30;
const GAME_LENGTH_ESTIMATE_MS = 4 * 60 * 60_000;

function parseClockMinutes(clockText, fallbackMinutes) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(clockText ?? '').trim());
  if (!match) return fallbackMinutes;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return fallbackMinutes;
  }
  return h * 60 + m;
}

function getZonedMinutes(nowMs, timeZone = DEFAULT_TZ) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date(nowMs));
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return (hour === 24 ? 0 : hour) * 60 + minute;
}

export function isWithinTimeWindow(
  nowMs = Date.now(),
  { start = '02:00', end = '06:00', timeZone = DEFAULT_TZ } = {},
) {
  const startMin = parseClockMinutes(start, 2 * 60);
  const endMin = parseClockMinutes(end, 6 * 60);
  const currentMin = getZonedMinutes(nowMs, timeZone);
  if (startMin === endMin) return true;
  if (startMin < endMin) {
    return currentMin >= startMin && currentMin < endMin;
  }
  return currentMin >= startMin || currentMin < endMin;
}

export function msUntilWindowStart(
  nowMs = Date.now(),
  { start = '02:00', timeZone = DEFAULT_TZ } = {},
) {
  const startMin = parseClockMinutes(start, 2 * 60);
  const currentMin = getZonedMinutes(nowMs, timeZone);
  let deltaMinutes = startMin - currentMin;
  if (deltaMinutes <= 0) deltaMinutes += 24 * 60;
  return deltaMinutes * 60_000;
}

export function parseBackfillArgs(argv = []) {
  const parsed = {
    from: DEFAULT_FROM_SEASON,
    to: DEFAULT_TO_SEASON,
    pbpFrom: DEFAULT_PBP_FROM,
    start: '02:00',
    end: '06:00',
    timeZone: DEFAULT_TZ,
    nowFlag: false,
    noWait: false,
    rpm: DEFAULT_RPM,
    dryRun: false,
    onlySeasons: false,
    onlyPbp: false,
  };

  for (const arg of argv) {
    if (arg === '--now') parsed.nowFlag = true;
    else if (arg === '--no-wait') parsed.noWait = true;
    else if (arg === '--dry-run') parsed.dryRun = true;
    else if (arg === '--only-seasons') parsed.onlySeasons = true;
    else if (arg === '--only-pbp') parsed.onlyPbp = true;
    else if (arg.startsWith('--from=')) parsed.from = Number.parseInt(arg.slice(7), 10) || DEFAULT_FROM_SEASON;
    else if (arg.startsWith('--to=')) parsed.to = Number.parseInt(arg.slice(5), 10) || DEFAULT_TO_SEASON;
    else if (arg.startsWith('--pbp-from=')) parsed.pbpFrom = Number.parseInt(arg.slice(11), 10) || DEFAULT_PBP_FROM;
    else if (arg.startsWith('--tz=')) parsed.timeZone = arg.slice(5).trim() || DEFAULT_TZ;
    else if (arg.startsWith('--rpm=')) parsed.rpm = Math.max(1, Number.parseInt(arg.slice(6), 10) || DEFAULT_RPM);
    else if (arg.startsWith('--window=')) {
      const [s, e] = arg.slice(9).split('-');
      if (s && e) {
        parsed.start = s.trim();
        parsed.end = e.trim();
      }
    }
  }
  return parsed;
}

function groupGamesByWeek(games = []) {
  const byWeek = new Map();
  for (const game of games) {
    const phase = game?.postseason ? 'postseason' : 'regular';
    const week = Number(game?.week) || 1;
    const key = `${phase}:${week}`;
    if (!byWeek.has(key)) byWeek.set(key, { phase, week, games: [] });
    byWeek.get(key).games.push(game);
  }
  return [...byWeek.values()];
}

function maxEndedAt(games = []) {
  const times = games.map((g) => Date.parse(g?.date ?? '')).filter(Number.isFinite);
  return times.length ? Math.max(...times) + GAME_LENGTH_ESTIMATE_MS : 0;
}

export async function runHistoryBackfill({
  args = {},
  gateway,
  archive = null,
  statsStore,
  gameDetails = null,
  teamSeasonService = null,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = console.log,
  signal = null,
} = {}) {
  if (!gateway?.request) throw new Error('A BALLDONTLIE gateway is required for history backfill.');
  if (!statsStore) throw new Error('An nflStatsStore instance is required for history backfill.');

  const opts = {
    from: DEFAULT_FROM_SEASON,
    to: DEFAULT_TO_SEASON,
    pbpFrom: DEFAULT_PBP_FROM,
    start: '02:00',
    end: '06:00',
    timeZone: DEFAULT_TZ,
    nowFlag: false,
    noWait: false,
    rpm: DEFAULT_RPM,
    dryRun: false,
    onlySeasons: false,
    onlyPbp: false,
    ...args,
  };

  const pacingMs = Math.ceil(60_000 / Math.max(1, opts.rpm));
  let lastRequestAt = 0;

  async function waitForWindow() {
    if (opts.nowFlag) return true;
    while (!isWithinTimeWindow(now(), { start: opts.start, end: opts.end, timeZone: opts.timeZone })) {
      if (signal?.aborted) return false;
      if (opts.noWait) {
        log(`Outside backfill window (${opts.start}-${opts.end} ${opts.timeZone}); pausing cleanly.`);
        return false;
      }
      const waitMs = Math.min(msUntilWindowStart(now(), { start: opts.start, timeZone: opts.timeZone }), 15 * 60_000);
      log(`Outside window (${opts.start}-${opts.end} ${opts.timeZone}); sleeping ${Math.round(waitMs / 60_000)}m.`);
      await sleep(waitMs);
    }
    return true;
  }

  async function paceRequest() {
    const allowed = await waitForWindow();
    if (!allowed || signal?.aborted) return false;
    const elapsed = now() - lastRequestAt;
    if (lastRequestAt > 0 && elapsed < pacingMs) {
      await sleep(pacingMs - elapsed);
    }
    lastRequestAt = now();
    return true;
  }

  async function pacedGatewayRequest(requestOptions) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const ok = await paceRequest();
      if (!ok) {
        const pausedErr = new Error('BACKFILL_PAUSED');
        pausedErr.code = 'BACKFILL_PAUSED';
        throw pausedErr;
      }
      try {
        return await gateway.request(requestOptions);
      } catch (error) {
        if (error?.statusCode === 429 && attempt < 2) {
          const waitMs = Math.max(5_000, Number(error.retryAfterMs) || 65_000);
          log(`Rate limited (429); backing off ${Math.round(waitMs / 1000)}s.`);
          await sleep(waitMs);
          continue;
        }
        throw error;
      }
    }
    throw new Error('Backfill request exhausted retries.');
  }

  const summary = {
    status: 'completed',
    seasonsProcessed: 0,
    gamesWarmed: 0,
    snapshotsBuilt: 0,
    requestsMade: 0,
  };

  for (let season = opts.to; season >= opts.from; season -= 1) {
    if (signal?.aborted) {
      summary.status = 'aborted';
      return summary;
    }

    const canProceed = await waitForWindow();
    if (!canProceed) {
      summary.status = 'paused';
      return summary;
    }

    if (opts.dryRun) {
      log(`[dry-run] Would backfill season ${season} (pbp=${!opts.onlySeasons && season >= opts.pbpFrom})`);
      summary.seasonsProcessed += 1;
      continue;
    }

    try {
      if (!opts.onlyPbp) {
        // 1. Games (regular + postseason)
        const gamesKey = `season-games:${season}`;
        if (statsStore.getBackfillProgress(gamesKey)?.status !== 'done') {
          const params = new URLSearchParams({ per_page: '100', 'seasons[]': String(season) });
          params.append('season_type[]', '2');
          params.append('season_type[]', '3');
          const res = await pacedGatewayRequest({
            path: '/nfl/v1/games',
            params,
            capability: 'games',
            paginate: true,
            maxPages: 20,
            cacheTtlMs: 24 * 60 * 60_000,
            staleTtlMs: 24 * 60 * 60_000,
            refreshAfterMs: 24 * 60 * 60_000,
            lane: 'background',
          });
          summary.requestsMade += res.accounting?.upstreamRequests ?? 1;
          const games = Array.isArray(res.payload?.data) ? res.payload.data : [];
          for (const group of groupGamesByWeek(games)) {
            statsStore.putWeek({
              season,
              phase: group.phase,
              week: group.week,
              games: group.games,
              status: 'sealed',
              gameEndedAt: maxEndedAt(group.games),
              verified: true,
            });
          }
          statsStore.putSeasonMeta({ season, phase: 'regular', status: 'sealed', version: String(now()) });
          statsStore.setBackfillProgress(gamesKey, { status: 'done', meta: { count: games.length } });
        }

        // 2. Standings
        const standingsKey = `season-standings:${season}`;
        if (statsStore.getBackfillProgress(standingsKey)?.status !== 'done') {
          const params = new URLSearchParams({ season: String(season) });
          const res = await pacedGatewayRequest({
            path: '/nfl/v1/standings',
            params,
            capability: 'games',
            paginate: true,
            maxPages: 5,
            cacheTtlMs: 24 * 60 * 60_000,
            staleTtlMs: 24 * 60 * 60_000,
            refreshAfterMs: 24 * 60 * 60_000,
            lane: 'background',
          });
          summary.requestsMade += res.accounting?.upstreamRequests ?? 1;
          const rows = Array.isArray(res.payload?.data) ? res.payload.data : [];
          if (rows.length > 0) statsStore.putTeamSeasonStats(season, rows, { postseason: false });
          statsStore.setBackfillProgress(standingsKey, { status: 'done', meta: { count: rows.length } });
        }

        // 3. Player season stats (regular + postseason)
        for (const postFlag of [false, true]) {
          const key = postFlag ? `season-players-post:${season}` : `season-players:${season}`;
          if (statsStore.getBackfillProgress(key)?.status === 'done') continue;
          const params = new URLSearchParams({
            per_page: '100',
            season: String(season),
            postseason: String(postFlag),
          });
          const res = await pacedGatewayRequest({
            path: '/nfl/v1/season_stats',
            params,
            capability: 'stats',
            paginate: true,
            maxPages: 40,
            cacheTtlMs: 24 * 60 * 60_000,
            staleTtlMs: 24 * 60 * 60_000,
            refreshAfterMs: 24 * 60 * 60_000,
            lane: 'background',
          });
          summary.requestsMade += res.accounting?.upstreamRequests ?? 1;
          const rows = Array.isArray(res.payload?.data) ? res.payload.data : [];
          if (rows.length > 0) statsStore.putPlayerSeasonStats(season, rows, { postseason: postFlag });
          statsStore.setBackfillProgress(key, { status: 'done', meta: { count: rows.length } });
        }

        // 4. Weekly team stats (season_type=2)
        const teamStatsKey = `season-team-stats:${season}`;
        if (statsStore.getBackfillProgress(teamStatsKey)?.status !== 'done' && gateway.supports('teamStats')) {
          const params = new URLSearchParams({ season_type: '2' });
          params.append('seasons[]', String(season));
          const res = await pacedGatewayRequest({
            path: '/nfl/v1/team_stats',
            params,
            capability: 'teamStats',
            paginate: true,
            maxPages: 20,
            cacheTtlMs: 24 * 60 * 60_000,
            staleTtlMs: 24 * 60 * 60_000,
            refreshAfterMs: 24 * 60 * 60_000,
            lane: 'background',
          });
          summary.requestsMade += res.accounting?.upstreamRequests ?? 1;
          const rows = Array.isArray(res.payload?.data) ? res.payload.data : [];
          const regularGames = statsStore.getSeasonGames(season, 'regular').filter((g) => !g.postseason);
          const weekByGame = new Map(regularGames.map((g) => [Number(g.id), Number(g.week) || 1]));
          const byWeek = new Map();
          for (const row of rows) {
            const wk = Number(row?.game?.week ?? weekByGame.get(Number(row?.game?.id))) || 1;
            if (!byWeek.has(wk)) byWeek.set(wk, []);
            byWeek.get(wk).push(row);
          }
          for (const [wk, weekRows] of byWeek.entries()) {
            statsStore.putWeekTeamStats({
              season,
              week: wk,
              rows: weekRows,
              gameCount: Math.ceil(weekRows.length / 2),
              gameEndedAt: now() - BOX_SCORE_CORRECTION_WINDOW_MS - 1_000,
              verified: true,
            });
          }
          statsStore.setBackfillProgress(teamStatsKey, { status: 'done', meta: { count: rows.length } });
        }
      }

      // 5. PBP box score + plays + 32 snapshots (2022+)
      if (!opts.onlySeasons && season >= opts.pbpFrom && gameDetails) {
        const pbpKey = `season-pbp:${season}`;
        const progress = statsStore.getBackfillProgress(pbpKey);
        if (progress?.status !== 'done') {
          const regularGames = statsStore.getSeasonGames(season, 'regular')
            .filter((g) => !g.postseason && isFinalGame(g))
            .sort((a, b) => Number(a.id) - Number(b.id));
          const resumeAfterId = Number(progress?.cursor ?? 0) || 0;
          for (const game of regularGames) {
            const gameId = Number(game.id);
            if (gameId <= resumeAfterId) continue;
            const alreadyBox = archive?.get?.(`scores-detail:2:${gameId}`)?.payload?.data != null;
            const alreadyPlays = !gateway.supports('plays')
              || (Array.isArray(archive?.get?.(`${gameId}:2`)?.payload?.data) && archive.get(`${gameId}:2`).payload.data.length > 0);
            if (!alreadyBox || !alreadyPlays) {
              const ok = await paceRequest();
              if (!ok) {
                summary.status = 'paused';
                return summary;
              }
              await gameDetails.get({ gameId, phase: 'regular' });
              summary.gamesWarmed += 1;
            }
            statsStore.setBackfillProgress(pbpKey, { status: 'in_progress', cursor: String(gameId) });
          }
          statsStore.setBackfillProgress(pbpKey, { status: 'done', cursor: String(regularGames.at(-1)?.id ?? '') });
        }

        const snapKey = `season-snapshots:${season}`;
        if (teamSeasonService?.buildAndStoreTeamSnapshots && statsStore.getBackfillProgress(snapKey)?.status !== 'done') {
          const games = statsStore.getSeasonGames(season, 'regular');
          const builtCount = await teamSeasonService.buildAndStoreTeamSnapshots({ season, games });
          summary.snapshotsBuilt += builtCount;
          statsStore.setBackfillProgress(snapKey, { status: 'done', meta: { teams: builtCount } });
        }
      }

      summary.seasonsProcessed += 1;
      log(`Backfilled season ${season}.`);
    } catch (error) {
      if (error?.code === 'BACKFILL_PAUSED') {
        summary.status = 'paused';
        return summary;
      }
      throw error;
    }
  }

  return summary;
}

export { DEFAULT_WINDOW, getTeamAbbr };
