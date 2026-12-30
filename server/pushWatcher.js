// pushWatcher.js — the game-day loop behind push alerts. It runs whether or
// not anyone has GridShift open, polls only the games some subscriber needs,
// reads them through the same cached provider calls as Fantasy Live
// (liveHandlers.createLiveDataReader), and hands events to the dispatcher.
// See docs/Push Notifications.md.

import { getTeamAbbr } from '../src/utils/liveScoringFeed.js';
import { buildPlayEvents, buildStarterNameIndex } from '../src/utils/livePlaysFeed.js';
import { NFL_GAME_STATUS } from '../src/utils/nflGameStatus.js';
import { canonicalizeAvailabilityStatus } from '../src/utils/playerAvailabilityStatus.js';
import { getProviderIdentityKey, getProviderPlayerIdentity } from '../src/utils/providerPlayerIdentity.js';
import { isGameFollowed, isPushTypeEnabled, PUSH_TYPES } from '../src/utils/pushPreferences.js';
import { importLeagueScoring } from '../src/utils/scoringEngine.js';
import {
  buildGameStateNflEvents,
  buildMatchupSummaryAlert,
  buildPlayNflAlert,
  buildStarterOutAlert,
  buildStarterPlayAlert,
  describeGame,
  detectGameStateEvents,
  groupGameWindows,
  prepareGamePlays,
} from './pushEvents.js';

const MINUTE = 60_000;
// Sleeper's official points trail the final whistle. Waiting a few minutes
// after a window ends keeps the matchup update from showing stale totals.
export const WINDOW_SETTLE_MS = 3 * MINUTE;
const IDLE_GAMES_POLL_MS = 10 * MINUTE;
const PREGAME_LEAD_MS = 30 * MINUTE;
const DAY = 24 * 60 * MINUTE;
const NFL_TYPES = PUSH_TYPES.filter((type) => type.group === 'nfl').map((type) => type.id);
const FANTASY_TYPES = PUSH_TYPES.filter((type) => type.group === 'fantasy').map((type) => type.id);
const OUT_STATUSES = new Map([
  ['Out', 'Out'],
  ['Doubtful', 'Doubtful'],
  ['Inactive', 'Inactive'],
  ['IR', 'on injured reserve'],
  ['Injured Reserve', 'on injured reserve'],
  ['PUP', 'on the PUP list'],
  ['Sus', 'suspended'],
  ['Suspended', 'suspended'],
]);

function hasAnyType(prefs, types) {
  return types.some((type) => isPushTypeEnabled(prefs, type));
}

function playerName(player, id) {
  return player?.full_name || [player?.first_name, player?.last_name].filter(Boolean).join(' ') || String(id);
}

function rosterOwnedBy(roster, userId) {
  if (!roster || !userId) return false;
  return String(roster.owner_id) === String(userId)
    || (Array.isArray(roster.co_owners) && roster.co_owners.map(String).includes(String(userId)));
}

function teamDisplayName(users, roster) {
  const user = (users ?? []).find((entry) => String(entry.user_id) === String(roster?.owner_id));
  return user?.metadata?.team_name || user?.display_name || null;
}

/**
 * The provider query for the games to watch. Playoff games are read by date:
 * the provider's Super Bowl week can differ from Sleeper's week 4 (it was 5 in
 * the 2025 season), and a playoff week number also matches that regular-season
 * week. The days on each side
 * cover night games, whose UTC date is one day later.
 */
function buildGamesQuery({ season, week, postseason, nowMs }) {
  if (!postseason) return { season, week };
  const date = [-1, 0, 1].map((days) => new Date(nowMs + days * DAY).toISOString().slice(0, 10)).join(',');
  return { season, date };
}

export function createPushWatcher({
  store,
  dispatcher,
  reader,
  gateway,
  sleeper,
  config,
  fetchDesignations = null,
  now = () => Date.now(),
  logger = console,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
} = {}) {
  let timer = null;
  let running = false;
  let weekKey = null;
  let gamesPollAt = 0;
  let lastOutCheckAt = 0;
  let leagueRefreshDue = true;
  let leagueRefreshedAt = 0;
  // Leagues tried since the last full refresh, so a deleted or invalid league
  // is not re-read on every tick.
  const attemptedLeagues = new Set();
  let weekGames = [];
  const games = new Map();
  const leagues = new Map();
  let windows = { finalAt: {}, sent: [] };
  const status = {
    lastTickAt: null,
    lastError: null,
    idle: true,
    watchedGames: 0,
    leagues: 0,
    skippedForHeadroom: 0,
  };

  function hasHeadroom() {
    const rateLimit = gateway?.getStatus?.()?.rateLimit;
    if (!rateLimit) return false;
    if (rateLimit.backoffUntil && Date.parse(rateLimit.backoffUntil) > now()) return false;
    return Number(rateLimit.remainingRequests ?? 0) >= config.minRemainingRpm;
  }

  function resetWeek(key) {
    weekKey = key;
    games.clear();
    weekGames = [];
    gamesPollAt = 0;
    const saved = store.getWatchState(`windows:${weekKey}`);
    windows = saved ?? { finalAt: {}, sent: [], baselined: false };
  }

  function loadGameEntry(gameId) {
    if (games.has(gameId)) return games.get(gameId);
    const saved = store.getWatchState(`game:${gameId}`);
    const entry = saved
      ? {
          desc: saved.desc ?? null,
          memory: saved.memory ?? {},
          processed: new Set(saved.processed ?? []),
          baselined: true,
          playsFinalized: Boolean(saved.playsFinalized),
          dirty: false,
        }
      : { desc: null, memory: {}, processed: new Set(), baselined: false, playsFinalized: false, dirty: false };
    games.set(gameId, entry);
    return entry;
  }

  function persistGame(gameId, entry) {
    if (!entry.dirty) return;
    entry.dirty = false;
    store.setWatchState(`game:${gameId}`, {
      desc: entry.desc,
      memory: entry.memory,
      processed: [...entry.processed],
      playsFinalized: entry.playsFinalized,
    });
  }

  // ---- Leagues --------------------------------------------------------------

  async function refreshLeague(leagueId, week, players) {
    const [league, users, rosters, matchups] = await Promise.all([
      sleeper.getLeague(leagueId),
      sleeper.getUsers(leagueId),
      sleeper.getRosters(leagueId, config.leagueRefreshMs),
      sleeper.getMatchups(leagueId, week, config.leagueRefreshMs),
    ]);
    if (!league || league.sport !== 'nfl' || !Array.isArray(rosters) || !Array.isArray(matchups)) {
      leagues.delete(leagueId);
      return;
    }
    const byRoster = new Map();
    const starterRoster = new Map();
    matchups.forEach((row) => {
      const starters = (row.starters ?? []).map(String).filter((id) => id && id !== '0');
      byRoster.set(String(row.roster_id), { matchupId: row.matchup_id ?? null, starters });
      starters.forEach((id) => starterRoster.set(id, String(row.roster_id)));
    });
    const starterIds = [...starterRoster.keys()];
    const rows = starterIds.map((id) => ({ id, player: players?.[id] ?? null })).filter((row) => row.player);
    leagues.set(leagueId, {
      leagueId,
      name: league.name ?? null,
      scoring: importLeagueScoring(league.scoring_settings ?? {}),
      users,
      rosters,
      byRoster,
      starterRoster,
      starterTeams: new Set(rows.map((row) => getTeamAbbr(row.player.team)).filter(Boolean)),
      nameIndex: buildStarterNameIndex(rows, { players }),
      positionsById: new Map(rows.map((row) => [row.id, String(row.player.position ?? '').toUpperCase()])),
      players,
    });
  }

  /** Subscriber links to leagues: which roster is theirs and who they face this week. */
  function buildLeagueLinks(fantasySubs) {
    const links = new Map();
    fantasySubs.forEach((sub) => {
      Object.entries(sub.prefs.leagues ?? {}).forEach(([leagueId, enabled]) => {
        if (!enabled) return;
        const list = links.get(leagueId) ?? [];
        list.push({ sub, rosterId: null, opponentRosterId: null });
        links.set(leagueId, list);
      });
    });
    links.forEach((list, leagueId) => {
      const ctx = leagues.get(leagueId);
      list.forEach((link) => {
        const roster = (ctx?.rosters ?? []).find((entry) => rosterOwnedBy(entry, link.sub.sleeperUserId));
        if (!roster) return;
        link.rosterId = String(roster.roster_id);
        const mine = ctx.byRoster.get(link.rosterId);
        const opponent = mine?.matchupId == null ? null : [...ctx.byRoster.entries()]
          .find(([rosterId, row]) => rosterId !== link.rosterId && row.matchupId === mine.matchupId);
        link.opponentRosterId = opponent?.[0] ?? null;
      });
    });
    return links;
  }

  // ---- Games ----------------------------------------------------------------

  function shouldPollGames() {
    if (now() >= gamesPollAt) return true;
    return weekGames.some((game) => game.status === NFL_GAME_STATUS.LIVE || game.status === NFL_GAME_STATUS.HALFTIME
      || game.status === NFL_GAME_STATUS.DELAYED
      || (game.status === NFL_GAME_STATUS.SCHEDULED && game.kickoffMs != null && game.kickoffMs - now() <= PREGAME_LEAD_MS));
  }

  function nflFollowers(subs, game) {
    return subs.filter((sub) => hasAnyType(sub.prefs, NFL_TYPES) && isGameFollowed(sub.prefs, game, now()));
  }

  function enqueueTyped(sub, alert, type) {
    dispatcher.enqueue(sub.id, {
      key: `${type}:${alert.keyBase}`,
      type,
      tag: alert.tag,
      title: alert.title,
      line: alert.line,
      url: alert.url,
      playKey: alert.playKey,
    });
  }

  function fantasyLinksForGame(links, game) {
    const result = [];
    links.forEach((list, leagueId) => {
      const ctx = leagues.get(leagueId);
      if (!ctx || !(ctx.starterTeams.has(game.homeTeam) || ctx.starterTeams.has(game.awayTeam))) return;
      const active = list.filter((link) => link.rosterId);
      if (active.length) result.push({ ctx, links: active });
    });
    return result;
  }

  async function processPlays({ game, rawGame, entry, followers, fantasy, week }) {
    if (!hasHeadroom()) {
      status.skippedForHeadroom += 1;
      return;
    }
    const snapshot = await reader.getPlays(Number(game.gameId), rawGame?.postseason === true ? 3 : 2);
    const rawPlays = Array.isArray(snapshot?.plays) ? snapshot.plays : [];
    const prepared = prepareGamePlays(rawPlays, game);
    const fresh = prepared.filter((item) => !entry.processed.has(item.play.id));
    fresh.forEach((item) => entry.processed.add(item.play.id));
    if (fresh.length) entry.dirty = true;
    if (!entry.baselined) {
      // First sighting of a game already under way: the plays so far are
      // history, not news.
      entry.baselined = true;
      entry.dirty = true;
      return;
    }
    if (!fresh.length) return;

    const classifiedById = new Map();
    fresh.forEach((item) => {
      const { classified, alert } = buildPlayNflAlert(game, item);
      classifiedById.set(item.play.id, classified);
      if (!alert) return;
      followers.forEach((sub) => {
        const type = alert.types.find((candidate) => isPushTypeEnabled(sub.prefs, candidate));
        if (type) enqueueTyped(sub, alert, type);
      });
    });

    fantasy.forEach(({ ctx, links }) => {
      const events = buildPlayEvents(
        { [game.gameId]: rawPlays },
        ctx.nameIndex,
        ctx.scoring,
        ctx.positionsById,
        new Map([[game.gameId, rawGame]]),
      ).filter((event) => classifiedById.has(String(event.sharedPlayId)));
      events.forEach((event) => {
        const ownerRosterId = ctx.starterRoster.get(String(event.playerId));
        if (!ownerRosterId) return;
        links.forEach((link) => {
          const side = link.rosterId === ownerRosterId ? 'mine' : link.opponentRosterId === ownerRosterId ? 'opponent' : null;
          if (!side) return;
          const alert = buildStarterPlayAlert({
            event,
            classified: classifiedById.get(String(event.sharedPlayId)),
            leagueId: ctx.leagueId,
            leagueName: ctx.name,
            rosterId: link.rosterId,
            week,
            playerName: playerName(ctx.players?.[event.playerId], event.playerId),
            side,
          });
          if (alert && isPushTypeEnabled(link.sub.prefs, alert.type)) dispatcher.enqueue(link.sub.id, alert);
        });
      });
    });
  }

  // ---- Windows and matchup summaries ---------------------------------------

  async function processWindows(links, week) {
    const grouped = groupGameWindows(weekGames);
    let changed = false;
    grouped.forEach((window) => {
      if (window.final && windows.finalAt[window.id] == null) {
        windows.finalAt[window.id] = now();
        // A window already over when the watcher first sees this week is
        // history: never send it late.
        if (!windows.baselined) windows.sent.push(window.id);
        changed = true;
      }
    });
    if (!windows.baselined) {
      windows.baselined = true;
      changed = true;
    }
    const due = grouped.filter((window) => windows.finalAt[window.id] != null
      && !windows.sent.includes(window.id)
      && now() - windows.finalAt[window.id] >= WINDOW_SETTLE_MS);
    for (const window of due) {
      windows.sent.push(window.id);
      changed = true;
      for (const [leagueId, list] of links) {
        const ctx = leagues.get(leagueId);
        if (!ctx) continue;
        let matchups = null;
        for (const link of list) {
          if (!link.rosterId) continue;
          const mine = ctx.byRoster.get(link.rosterId);
          const theirs = link.opponentRosterId ? ctx.byRoster.get(link.opponentRosterId) : null;
          const starters = [...(mine?.starters ?? []), ...(theirs?.starters ?? [])];
          const teamOf = (id) => getTeamAbbr(ctx.players?.[id]?.team);
          const matchupTeams = new Set(starters.map(teamOf).filter(Boolean));
          if (![...window.teams].some((team) => matchupTeams.has(team))) continue;
          const gameOfTeam = (team) => weekGames.find((game) => game.homeTeam === team || game.awayTeam === team);
          const unfinished = (ids) => ids.filter((id) => {
            const game = gameOfTeam(teamOf(id));
            return game && game.status !== NFL_GAME_STATUS.FINAL;
          }).length;
          const left = { mine: unfinished(mine?.starters ?? []), theirs: unfinished(theirs?.starters ?? []) };
          const type = left.mine + left.theirs === 0 ? 'fantasy.matchupFinal' : 'fantasy.windowUpdate';
          if (!isPushTypeEnabled(link.sub.prefs, type)) continue;
          matchups = matchups ?? await sleeper.getMatchups(leagueId, week, MINUTE).catch(() => null);
          const pointsOf = (rosterId) => Number((matchups ?? []).find((row) => String(row.roster_id) === String(rosterId))?.points ?? 0);
          const opponentRoster = (ctx.rosters ?? []).find((roster) => String(roster.roster_id) === link.opponentRosterId);
          dispatcher.enqueue(link.sub.id, buildMatchupSummaryAlert({
            type,
            leagueId,
            leagueName: ctx.name,
            rosterId: link.rosterId,
            week,
            myPoints: pointsOf(link.rosterId),
            opponentPoints: link.opponentRosterId ? pointsOf(link.opponentRosterId) : 0,
            opponentName: teamDisplayName(ctx.users, opponentRoster),
            windowId: window.id,
            playersLeft: left,
          }));
        }
      }
    }
    if (changed) store.setWatchState(`windows:${weekKey}`, windows);
  }

  // ---- Starters ruled out --------------------------------------------------

  async function processStarterStatus(links, season, week) {
    const checks = [];
    links.forEach((list, leagueId) => {
      const ctx = leagues.get(leagueId);
      if (!ctx) return;
      list.forEach((link) => {
        if (!link.rosterId || !isPushTypeEnabled(link.sub.prefs, 'fantasy.starterOut')) return;
        (ctx.byRoster.get(link.rosterId)?.starters ?? []).forEach((playerId) => {
          const player = ctx.players?.[playerId];
          if (!player || player.position === 'DEF') return;
          const team = getTeamAbbr(player.team);
          const game = weekGames.find((entry) => entry.homeTeam === team || entry.awayTeam === team);
          if (!game || game.status !== NFL_GAME_STATUS.SCHEDULED) return;
          checks.push({ ctx, link, playerId, player, team });
        });
      });
    });
    if (!checks.length) return;

    const designations = new Map();
    if (fetchDesignations && gateway?.supports?.('designations') && hasHeadroom()) {
      const teams = [...new Set(checks.map((check) => check.team))].slice(0, 32);
      try {
        const result = await fetchDesignations({ season, week, teams: teams.join(','), gateway });
        (result?.data ?? []).forEach((row) => {
          const name = [row.player?.first_name, row.player?.last_name].filter(Boolean).join(' ');
          const key = getProviderIdentityKey(getProviderPlayerIdentity({
            name, team: row.team?.abbreviation, position: row.player?.position_abbreviation ?? row.player?.position,
          }));
          if (key) designations.set(key, row);
        });
      } catch (error) {
        logger.warn?.('Push designation check skipped:', error?.message ?? error);
      }
    }

    checks.forEach(({ ctx, link, playerId, player, team }) => {
      const key = getProviderIdentityKey(getProviderPlayerIdentity({ name: playerName(player, playerId), team, position: player.position }));
      const row = key ? designations.get(key) : null;
      const providerStatus = row?.active === false ? 'Inactive' : canonicalizeAvailabilityStatus(row?.game_status) ?? row?.game_status ?? null;
      const label = OUT_STATUSES.get(providerStatus) ?? OUT_STATUSES.get(player.injury_status ?? '') ?? null;
      if (!label) return;
      dispatcher.enqueue(link.sub.id, buildStarterOutAlert({
        leagueId: ctx.leagueId,
        leagueName: ctx.name,
        rosterId: link.rosterId,
        week,
        playerId,
        playerName: playerName(player, playerId),
        status: label,
      }));
    });
  }

  // ---- Tick -----------------------------------------------------------------

  async function tick() {
    if (running) return;
    running = true;
    status.lastTickAt = new Date(now()).toISOString();
    try {
      await dispatcher.releaseHeld();
      const subs = store.listSubscriptions().filter((sub) => sub.prefs.enabled);
      status.idle = subs.length === 0;
      if (!subs.length) return;

      const nflState = await sleeper.getState();
      const season = Number(nflState?.season);
      const week = Number(nflState?.week ?? nflState?.display_week);
      const postseason = nflState?.season_type === 'post';
      if ((!postseason && nflState?.season_type !== 'regular') || !Number.isInteger(season)) return;
      if (!postseason && (!Number.isInteger(week) || week < 1)) return;
      const nextWeekKey = `${season}:${postseason ? 'post' : week}`;
      if (weekKey !== nextWeekKey) {
        resetWeek(nextWeekKey);
        leagueRefreshDue = true;
      }

      // Regular-season leagues are over in the NFL playoffs, and a restarted
      // week number would load their September lineups. With no fantasy
      // subscribers, leagues left from the regular season are dropped below
      // and every fantasy alert stays off.
      const fantasySubs = postseason
        ? []
        : subs.filter((sub) => sub.sleeperUserId && hasAnyType(sub.prefs, FANTASY_TYPES));
      const leagueIds = new Set(fantasySubs.flatMap((sub) => (
        Object.entries(sub.prefs.leagues ?? {}).filter(([, on]) => on).map(([id]) => id)
      )));
      [...leagues.keys()].forEach((leagueId) => { if (!leagueIds.has(leagueId)) leagues.delete(leagueId); });
      if (now() - leagueRefreshedAt >= config.leagueRefreshMs) leagueRefreshDue = true;
      const missingLeague = [...leagueIds].some((leagueId) => !leagues.has(leagueId) && !attemptedLeagues.has(leagueId));
      if (fantasySubs.length && (leagueRefreshDue || missingLeague)) {
        const players = await sleeper.getPlayers().catch(() => null);
        if (leagueRefreshDue) attemptedLeagues.clear();
        leagueIds.forEach((leagueId) => attemptedLeagues.add(leagueId));
        await Promise.all([...leagueIds].map((leagueId) => refreshLeague(leagueId, week, players)
          .catch((error) => logger.warn?.(`Push league refresh failed: ${error?.message ?? error}`))));
        leagueRefreshDue = false;
        leagueRefreshedAt = now();
      }
      status.leagues = leagues.size;
      const links = buildLeagueLinks(fantasySubs);

      if (shouldPollGames() && hasHeadroom()) {
        const { data } = await reader.getGames(buildGamesQuery({ season, week, postseason, nowMs: now() }));
        const rawGames = Array.isArray(data) ? data : [];
        weekGames = rawGames.map(describeGame).filter(Boolean);
        weekGames.forEach((game, index) => { game.raw = rawGames[index]; });
        gamesPollAt = now() + IDLE_GAMES_POLL_MS;
      }

      let watched = 0;
      for (const game of weekGames) {
        const entry = loadGameEntry(game.gameId);
        const previous = entry.desc;
        // Seen before kickoff: every play of this game is news.
        if (previous?.status === NFL_GAME_STATUS.SCHEDULED) entry.baselined = true;
        const { raw, ...snapshot } = game;
        const followers = nflFollowers(subs, game);
        const fantasy = fantasyLinksForGame(links, game);

        const { events, memory } = detectGameStateEvents(previous, game, entry.memory);
        entry.memory = memory;
        if (!previous || previous.status !== game.status || previous.period !== game.period
          || previous.homeScore !== game.homeScore || previous.awayScore !== game.awayScore) {
          entry.desc = snapshot;
          entry.dirty = true;
        }
        events.forEach((stateEvent) => {
          buildGameStateNflEvents(game, stateEvent).forEach((alert) => {
            followers.forEach((sub) => {
              if (isPushTypeEnabled(sub.prefs, alert.type)) dispatcher.enqueue(sub.id, alert);
            });
          });
        });

        const inPlay = game.status === NFL_GAME_STATUS.LIVE || game.status === NFL_GAME_STATUS.HALFTIME
          || game.status === NFL_GAME_STATUS.DELAYED;
        const needsFinalPass = game.status === NFL_GAME_STATUS.FINAL && !entry.playsFinalized && entry.baselined;
        if ((followers.length || fantasy.length) && (inPlay || needsFinalPass)) {
          watched += 1;
          try {
            await processPlays({ game, rawGame: raw, entry, followers, fantasy, week });
            if (needsFinalPass) {
              entry.playsFinalized = true;
              entry.dirty = true;
            }
          } catch (error) {
            logger.warn?.(`Push play check failed for game ${game.gameId}: ${error?.message ?? error}`);
          }
        } else if (game.status === NFL_GAME_STATUS.FINAL && !entry.playsFinalized) {
          entry.playsFinalized = true;
          entry.baselined = true;
          entry.dirty = true;
        }
        persistGame(game.gameId, entry);
      }
      status.watchedGames = watched;

      if (links.size) {
        await processWindows(links, week);
        if (now() - lastOutCheckAt >= config.leagueRefreshMs) {
          lastOutCheckAt = now();
          await processStarterStatus(links, season, week);
        }
      }
      status.lastError = null;
    } catch (error) {
      status.lastError = error?.message ?? String(error);
      logger.warn?.(`Push watcher tick failed: ${status.lastError}`);
    } finally {
      running = false;
    }
  }

  function start() {
    if (timer) return;
    timer = setIntervalFn(() => { tick(); }, config.watchIntervalMs);
    timer?.unref?.();
    setInterval(() => store.prune(), 6 * 60 * MINUTE).unref?.();
  }

  function stop() {
    if (timer) clearIntervalFn(timer);
    timer = null;
  }

  return {
    start,
    stop,
    tick,
    refreshLeagues: () => { leagueRefreshDue = true; },
    getStatus: () => ({ ...status }),
  };
}
