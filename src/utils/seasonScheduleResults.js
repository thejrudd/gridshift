// public/season-schedule.json is a static build asset with no scores, so every
// schedule-driven surface (Standings, Schedule, Game) would read 0-0 forever.
// The server-proxied ESPN scoreboard supplies flex scheduling and game results.
// Preserve game ids, weeks, matchups, and order for prediction snapshots.
import { buildGamesByTeam, getScheduleMetadata } from './seasonSchedule.js';
import { NFL_SEASON_PHASES, normalizeCrosswalkTeamId, normalizeEspnScoreboardEvent } from './espnNflScoreboard.js';

const FINAL_STATUSES = new Set(['final']);
const WEEK_MS = 7 * 24 * 60 * 60_000;
const FLEX_LOOKAHEAD_MS = 2 * WEEK_MS;
const RECENT_SCHEDULE_MS = WEEK_MS;

function matchupKey(awayTeam, homeTeam) {
  return awayTeam && homeTeam
    ? `${normalizeCrosswalkTeamId(awayTeam)}@${normalizeCrosswalkTeamId(homeTeam)}`
    : null;
}

function normalizeScheduleScoreboardEvent(event) {
  const result = normalizeEspnScoreboardEvent(event, { phase: NFL_SEASON_PHASES.REGULAR });
  if (!result || event.competitions?.[0]?.timeValid !== false) return result;
  return { ...result, kickoff: null };
}

export function buildScheduleResultIndex(scoreboard) {
  const index = new Map();
  for (const event of scoreboard?.events ?? []) {
    const normalized = normalizeScheduleScoreboardEvent(event);
    if (!normalized) continue;
    index.set(`id:${normalized.espnEventId}`, normalized);
    const key = matchupKey(normalized.awayTeam, normalized.homeTeam);
    if (key && !index.has(`matchup:${key}`)) index.set(`matchup:${key}`, normalized);
  }
  return index;
}

function findResult(index, game) {
  if (!index) return null;
  const byId = game?.espnEventId ? index.get(`id:${String(game.espnEventId)}`) : null;
  const key = matchupKey(game?.awayTeam, game?.homeTeam);
  if (byId && key === matchupKey(byId.awayTeam, byId.homeTeam)) return byId;
  return key ? index.get(`matchup:${key}`) ?? null : null;
}

// ESPN's updates name a broadcaster without its logo, which the published
// schedule already carries on another game.
function buildKnownBroadcasts(schedule) {
  const known = new Map();
  for (const week of schedule.weeks ?? []) {
    for (const game of week.games ?? []) {
      for (const broadcast of game.broadcasts ?? []) {
        const key = broadcast.name.toLowerCase();
        if (broadcast.logo && !known.has(key)) known.set(key, broadcast);
      }
    }
  }
  return known;
}

function applyScheduleMetadata(game, result, knownBroadcasts) {
  if (!result) return game;
  const resultKickoffMs = Date.parse(result.kickoff);
  const kickoff = Number.isFinite(resultKickoffMs) && Date.parse(game.kickoff) !== resultKickoffMs
    ? result.kickoff
    : game.kickoff;
  const network = result.broadcasts.length && result.network.toLowerCase() !== game.network?.toLowerCase()
    ? result.network
    : game.network;
  const sameBroadcasts = result.broadcasts.every(
    (broadcast, index) => broadcast.name.toLowerCase() === game.broadcasts?.[index]?.name?.toLowerCase(),
  ) && result.broadcasts.length === game.broadcasts?.length;
  const broadcasts = result.broadcasts.length && !sameBroadcasts
    ? result.broadcasts.map((broadcast) => (
      game.broadcasts?.find((existing) => existing.name.toLowerCase() === broadcast.name.toLowerCase())
        ?? knownBroadcasts.get(broadcast.name.toLowerCase())
        ?? broadcast
    ))
    : game.broadcasts;
  if (game.kickoff === kickoff && game.network === network && game.broadcasts === broadcasts) return game;
  return { ...game, kickoff, network, broadcasts };
}

function applyResult(game, result) {
  if (!result) return game;
  const completed = FINAL_STATUSES.has(result.status);
  const statusDetail = result.statusLabel ?? game.statusDetail ?? null;
  if (
    game.status === result.status
    && game.statusDetail === statusDetail
    && game.completed === completed
    && game.awayScore === result.awayScore
    && game.homeScore === result.homeScore
  ) {
    return game;
  }

  return {
    ...game,
    status: result.status,
    statusDetail,
    awayScore: result.awayScore,
    homeScore: result.homeScore,
    completed,
  };
}

const SCHEDULE_TEAM_ALIASES = Object.freeze({ JAC: 'JAX', WSH: 'WAS' });

function normalizeScheduleTeam(value) {
  const normalized = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return normalized ? SCHEDULE_TEAM_ALIASES[normalized] ?? normalized : null;
}

function isHydratedGameResult(game) {
  const status = String(game?.status ?? '').trim().toLowerCase();
  return game?.completed === true
    || (status && status !== 'scheduled')
    || game?.awayScore != null
    || game?.homeScore != null;
}

function isFinalScheduleStatus(status) {
  const normalized = String(status ?? '').trim().toLowerCase();
  if (!normalized || normalized.includes('postponed')) return false;
  return /(?:^|[_\s-])(?:final|complete|completed|post(?:-?game)?)(?:$|[_\s-])/.test(normalized);
}

function getScheduleResultEntry(game, side, existing = null) {
  const awayTeam = normalizeScheduleTeam(game?.awayTeam);
  const homeTeam = normalizeScheduleTeam(game?.homeTeam);
  const team = side === 'home' ? homeTeam : awayTeam;
  const opponent = side === 'home' ? awayTeam : homeTeam;
  if (!team || !opponent) return null;

  const kickoff = game?.kickoff ?? existing?.kickoff ?? null;
  const score = side === 'home' ? game?.homeScore : game?.awayScore;
  const opponentScore = side === 'home' ? game?.awayScore : game?.homeScore;
  const status = game?.status ?? existing?.status ?? null;

  return {
    team,
    entry: {
      ...existing,
      opp: opponent,
      home: side === 'home',
      kickoff,
      date: game?.kickoff ? String(game.kickoff).slice(0, 10) : existing?.date ?? null,
      status,
      statusDetail: game?.statusDetail ?? existing?.statusDetail ?? null,
      completed: game?.completed === true || isFinalScheduleStatus(status),
      ptsFor: score ?? existing?.ptsFor ?? null,
      ptsAgainst: opponentScore ?? existing?.ptsAgainst ?? null,
      espnEventId: game?.espnEventId ?? existing?.espnEventId ?? null,
    },
  };
}

// Keep the historical team cache as a fallback. The current season's published
// matchup supplies kickoff, and any hydrated result supplies settlement data.
export function mergeSeasonScheduleResultsIntoMap(scheduleMap, seasonSchedule, season = null) {
  if (!seasonSchedule || season == null || Number(seasonSchedule.season) !== Number(season)) {
    return scheduleMap;
  }
  const baseMap = scheduleMap ?? {};
  let mergedMap = scheduleMap;
  let mapChanged = false;

  for (const week of seasonSchedule.weeks ?? []) {
    const weekNumber = Number(week?.week);
    if (!Number.isInteger(weekNumber)) continue;

    const weekKey = String(weekNumber);
    const baseWeek = baseMap[weekKey] ?? {};

    let mergedWeek = baseWeek;
    let weekChanged = false;

    for (const game of week.games ?? []) {
      for (const side of ['away', 'home']) {
        const preview = getScheduleResultEntry(game, side, null);
        if (!preview) continue;

        const existing = baseWeek[preview.team] ?? null;
        // A schedule-only snapshot can move kickoff for a cached matchup,
        // without downgrading its independently fetched score or status.
        const nextEntry = existing && !isHydratedGameResult(game)
          ? Number.isFinite(Date.parse(game.kickoff)) && Date.parse(game.kickoff) !== Date.parse(existing.kickoff)
            ? { ...existing, kickoff: game.kickoff, date: String(game.kickoff).slice(0, 10) }
            : existing
          : getScheduleResultEntry(game, side, existing)?.entry;
        if (!nextEntry) continue;

        const keys = ['opp', 'home', 'kickoff', 'date', 'status', 'statusDetail', 'completed', 'ptsFor', 'ptsAgainst', 'espnEventId'];
        const unchanged = existing && keys.every((key) => existing[key] === nextEntry[key]);
        if (unchanged) continue;

        if (!weekChanged) {
          mergedWeek = { ...baseWeek };
          weekChanged = true;
        }
        mergedWeek[preview.team] = nextEntry;
      }
    }

    if (!weekChanged) continue;
    if (!mapChanged) {
      mergedMap = { ...baseMap };
      mapChanged = true;
    }
    mergedMap[weekKey] = mergedWeek;
  }

  return mapChanged ? mergedMap : scheduleMap;
}

// resultsByWeek: Map<weekNumber, rawEspnScoreboardPayload>
export function mergeSeasonScheduleResults(schedule, resultsByWeek, { mode = 'both' } = {}) {
  if (!schedule || !(resultsByWeek instanceof Map) || resultsByWeek.size === 0) return schedule;

  const knownBroadcasts = mode === 'results' ? null : buildKnownBroadcasts(schedule);
  let changed = false;
  const weeks = (schedule.weeks ?? []).map((week) => {
    const scoreboard = resultsByWeek.get(week.week);
    if (!scoreboard) return week;

    const index = buildScheduleResultIndex(scoreboard);
    if (index.size === 0) return week;

    let weekChanged = false;
    const games = (week.games ?? []).map((game) => {
      const result = findResult(index, game);
      const scheduled = mode === 'results' ? game : applyScheduleMetadata(game, result, knownBroadcasts);
      const merged = mode === 'schedule' ? scheduled : applyResult(scheduled, result);
      if (merged !== game) weekChanged = true;
      return merged;
    });

    if (!weekChanged) return week;
    changed = true;
    return { ...week, games };
  });

  if (!changed) return schedule;

  const games = weeks.flatMap((week) => week.games ?? []);
  return {
    ...schedule,
    weeks,
    games,
    gamesByTeam: buildGamesByTeam(games),
    metadata: getScheduleMetadata({ season: schedule.season, weeks }),
  };
}

function getWeekFirstKickoffMs(week) {
  const times = (week?.games ?? [])
    .map((game) => (typeof game?.kickoff === 'string' ? Date.parse(game.kickoff) : NaN))
    .filter((value) => Number.isFinite(value));
  return times.length ? Math.min(...times) : null;
}

// Started weeks have live or historical results.
export function getStartedScheduleWeeks(schedule, now = Date.now()) {
  return (schedule?.weeks ?? [])
    .filter((week) => (week.games ?? []).length > 0)
    .filter((week) => {
      const first = getWeekFirstKickoffMs(week);
      return first != null && first <= now;
    })
    .map((week) => week.week);
}

// Fetch flex changes ahead of kickoff. Week 18 can be entirely TBD in the
// bundled schedule, so estimate when to start checking from the last dated week.
export function getUpcomingScheduleWeeks(schedule, now = Date.now()) {
  let lastDatedWeek = null;
  const upcoming = [];
  for (const entry of schedule?.weeks ?? []) {
    const first = getWeekFirstKickoffMs(entry);
    if (first != null) lastDatedWeek = { week: entry.week, first };
    if (!(entry.games ?? []).some((game) => game?.completed !== true)) continue;
    const expected = first ?? (lastDatedWeek
      ? lastDatedWeek.first + (entry.week - lastDatedWeek.week) * WEEK_MS
      : null);
    if (expected == null || expected > now + FLEX_LOOKAHEAD_MS) continue;
    if (first != null ? first > now : expected >= now - FLEX_LOOKAHEAD_MS) {
      upcoming.push(entry.week);
    }
  }
  return upcoming;
}

// Weeks whose kickoff times and broadcasters can still change: a slate under way
// or just finished, and the slates in the flex window.
export function getScheduleRefreshWeeks(schedule, now = Date.now()) {
  const recent = (schedule?.weeks ?? []).filter(({ games }) => (games ?? []).some(({ kickoff }) => {
    const time = Date.parse(kickoff);
    return time <= now && time >= now - RECENT_SCHEDULE_MS;
  })).map(({ week }) => week);
  return [...new Set([...recent, ...getUpcomingScheduleWeeks(schedule, now)])];
}

// Started weeks that still hold a game without a final result. While any exist,
// the scoreboard is polled; once every started week is settled, polling stops.
export function getUnsettledScheduleWeeks(schedule, now = Date.now()) {
  const started = new Set(getStartedScheduleWeeks(schedule, now));
  return (schedule?.weeks ?? [])
    .filter((week) => started.has(week.week))
    .filter((week) => (week.games ?? []).some((game) => game?.completed !== true))
    .map((week) => week.week);
}
