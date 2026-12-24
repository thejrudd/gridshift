// playInsightsService.js — league-wide play types, opponent splits, and
// adjusted ratings for a regular season (`src/utils/playTypes/playTypeModel.js`).
//
// Reads only finished games already on disk in the archive, which the season
// sync worker fills. It never asks the provider for plays, so a public request
// cannot start a season-sized download. Until nearly every finished game is
// archived the payload says `available: false` and the pages hide the feature.

import process from 'node:process';
import { setImmediate } from 'node:timers';
import { isFinalGame } from '../src/utils/liveScoringFeed.js';
import { buildPlayInsights, classifyGame, peopleFromBox } from '../src/utils/playTypes/playTypeModel.js';
import { createBuiltGameCache } from './finishedGameDetails.js';
import { computeEtag } from './httpCache.js';
import { fetchStatisticsScoresGames, isCompletedSeason } from './statisticsScoresHandlers.js';

// Raise when the model changes, so stored snapshots are rebuilt.
const MODEL_VERSION = 2;
const SNAPSHOT_KIND = 'play-insights';
const MIN_SEASON = 2022;
const MIN_GAMES = 32;
const MIN_COVERAGE = 0.9;
const MAX_GAME_ENTRIES = 300; // one season
const PARTIAL_TTL_MS = 60_000;
const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60_000; // picks up stat corrections during a season
const YIELD_EVERY = 4;

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

export function createPlayInsightsService({
  gateway,
  archive = null,
  statsStore = null,
  env = process.env,
  now = () => Date.now(),
  fetchGames = fetchStatisticsScoresGames,
} = {}) {
  const builtGames = createBuiltGameCache({ maxEntries: MAX_GAME_ENTRIES, now });
  const partial = new Map(); // season -> { at, version, games, result }
  const inFlight = new Map(); // season -> Promise

  function readGame(gameId) {
    const cached = builtGames.get(gameId);
    if (cached) return cached;
    const box = archive.get(`scores-detail:2:${gameId}`)?.payload;
    if (!box?.data || !box.playerStats?.length) return null;
    const plays = archive.get(`${gameId}:2`)?.payload?.data;
    if (!Array.isArray(plays) || plays.length === 0) return null;
    const built = { id: gameId, plays: classifyGame({ game: box.data, plays }), people: peopleFromBox(box.playerStats) };
    builtGames.set(gameId, built);
    return built;
  }

  async function build(season) {
    const unavailable = { snapshot: null, payload: { ok: true, season, available: false }, season, complete: false };
    if (!archive || !gateway?.supports?.('plays')) return unavailable;
    const completed = isCompletedSeason(season, now());
    const stored = statsStore?.getSnapshot?.(SNAPSHOT_KIND, String(season)) ?? null;
    if (stored?.verified && completed && stored.version.startsWith(`${MODEL_VERSION}:`)) {
      return { snapshot: stored, payload: null, season, complete: true };
    }
    const { games = [] } = await fetchGames({ season, phase: 'regular', gateway, env, statsStore, now });
    const finals = games.filter((game) => !game.postseason && isFinalGame(game));
    const signature = finals.map((game) => `${game.id}:${game.home_team_score ?? ''}:${game.visitor_team_score ?? ''}`).sort().join(',');
    const version = `${MODEL_VERSION}:${computeEtag(signature).replace(/"/g, '')}`;
    if (stored?.version === version && (completed || now() - stored.createdAt < SNAPSHOT_MAX_AGE_MS)) {
      return { snapshot: stored, payload: null, season, complete: true };
    }
    const recent = partial.get(season);
    if (recent?.version === version && now() - recent.at < PARTIAL_TTL_MS) return recent.result;

    const built = [];
    for (let index = 0; index < finals.length; index += 1) {
      const game = readGame(finals[index].id);
      if (game) built.push(game);
      // Unpacking a season takes a while; let other requests in between.
      if (index % YIELD_EVERY === YIELD_EVERY - 1) await nextTurn();
    }
    // Games still missing: keep the last result until another one is archived.
    if (recent?.version === version && recent.games === built.length && built.length < finals.length) {
      recent.at = now();
      return recent.result;
    }
    // A group of games that just ended is archived over several minutes. The last
    // full build stands in until enough of them are in.
    let result = stored?.version.startsWith(`${MODEL_VERSION}:`)
      ? { snapshot: stored, payload: null, season, complete: false }
      : unavailable;
    if (built.length >= MIN_GAMES && built.length / finals.length >= MIN_COVERAGE) {
      const complete = built.length === finals.length;
      const payload = { ok: true, season, available: true, ...buildPlayInsights(built) };
      const snapshot = complete && statsStore
        ? { ...statsStore.putSnapshot(SNAPSHOT_KIND, String(season), { season, version, payload, verified: completed }), version }
        : null;
      result = { snapshot, payload, season, complete };
    }
    partial.set(season, { at: now(), version, games: built.length, result });
    return result;
  }

  return {
    /** `{ snapshot, payload, season, complete }`; concurrent requests for a season share one build. */
    seasonWithMeta(query = {}) {
      const season = Number.parseInt(String(query.season ?? ''), 10);
      if (!Number.isInteger(season) || season < MIN_SEASON || season > new Date(now()).getUTCFullYear() + 1) {
        const error = new Error(`A season from ${MIN_SEASON} on is required.`);
        error.statusCode = 400;
        return Promise.reject(error);
      }
      if (!inFlight.has(season)) inFlight.set(season, build(season).finally(() => inFlight.delete(season)));
      return inFlight.get(season);
    },
  };
}
