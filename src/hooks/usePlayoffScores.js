import { useCallback, useEffect, useState } from 'react';
import { getLiveMatchups, getLivePostseasonStats, getNflState } from '../api/sleeperApi.js';
import { buildRoundGames, needsEstimatedScores } from '../utils/playoffLeague/playoffLeagueScores.js';
import { fetchPlayoffRoundGames } from '../utils/playoffLeague/playoffRoundGames.js';
import { createVisiblePoller } from '../utils/visiblePolling.js';

const LIVE_REFRESH_MS = 30_000;
const IDLE_REFRESH_MS = 5 * 60_000;
const UNKNOWN_REFRESH_MS = 60_000;
// A request that hangs must not stop the refresh for good.
const BUSY_LIMIT_MS = 20_000;
const EMPTY = { leagueId: null, data: null, currentRound: null, failed: false, stale: false, updatedAt: null };

const settle = (promise) => promise.then((value) => ({ ok: true, value }), () => ({ ok: false, value: null }));

async function loadRows(leagueId, round) {
  const rows = await getLiveMatchups(leagueId, round);
  if (rows != null && !Array.isArray(rows)) throw new Error('Sleeper returned scores in an unknown format.');
  return rows ?? [];
}

async function getRoundFromSleeper(season) {
  const { ok, value } = await settle(getNflState());
  const isPostseason = ok && value?.season_type === 'post' && String(value.season) === String(season);
  return isPostseason ? Math.min(4, Math.max(1, Number(value.week) || 1)) : 1;
}

export function getPlayoffScoresDelay(roundGames, nowMs = Date.now()) {
  if (roundGames.live) return LIVE_REFRESH_MS;
  if (roundGames.games.length === 0) return UNKNOWN_REFRESH_MS;
  const next = roundGames.games
    .filter((game) => game.status === 'scheduled')
    .map((game) => (game.kickoff ? Date.parse(game.kickoff) - nowMs : UNKNOWN_REFRESH_MS))
    .sort((left, right) => left - right)[0];
  if (next == null) return IDLE_REFRESH_MS;
  return Math.min(IDLE_REFRESH_MS, Math.max(LIVE_REFRESH_MS, next));
}

/**
 * Loads each playoff round up to the current one: NFL games, Sleeper scores,
 * and raw stats only when Sleeper has no usable scores. A finished round loads
 * once. A failed refresh keeps the last good data and reports `stale`.
 */
export default function usePlayoffScores(league, enabled) {
  const leagueId = league?.league_id ?? null;
  const season = league?.season ?? null;
  const [state, setState] = useState(EMPTY);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled || !leagueId) return undefined;
    let cancelled = false;
    let busySince = 0;
    let sequence = 0;
    let delay = null;
    let data = { games: {}, rows: {}, stats: {} };
    const settled = new Set();

    const loadRound = async (round, preloaded, target) => {
      const [games, rows] = await Promise.all([
        preloaded ?? settle(fetchPlayoffRoundGames(season, round)),
        settle(loadRows(leagueId, round)),
      ]);
      if (games.ok) target.games[round] = games.value.games;
      if (rows.ok) target.rows[round] = rows.value;
      const roundGames = buildRoundGames(target.games, round);
      let statsOk = true;
      if (rows.ok && needsEstimatedScores(rows.value, roundGames)) {
        const stats = await settle(getLivePostseasonStats(season, round));
        statsOk = stats.ok;
        if (stats.ok) target.stats[round] = stats.value ?? {};
      }
      return { round, ok: games.ok && rows.ok && statsOk, rowsOk: rows.ok, final: roundGames.final };
    };

    const load = async () => {
      if (busySince && Date.now() - busySince < BUSY_LIMIT_MS) return;
      busySince = Date.now();
      sequence += 1;
      const id = sequence;
      const target = { games: { ...data.games }, rows: { ...data.rows }, stats: { ...data.stats } };
      const first = await settle(fetchPlayoffRoundGames(season, 1));
      const currentRound = first.value?.currentRound ?? await getRoundFromSleeper(season);
      const pending = Array.from({ length: currentRound }, (_, index) => index + 1).filter((round) => !settled.has(round));
      const results = await Promise.all(pending.map((round) => loadRound(round, round === 1 ? first : null, target)));
      // A newer load, or another league, owns the screen now.
      if (cancelled || id !== sequence) return;
      busySince = 0;
      data = target;
      results.forEach((result) => {
        if (result.ok && result.final && result.round < currentRound) settled.add(result.round);
      });
      const current = results.find((result) => result.round === currentRound);
      const ok = results.every((result) => result.ok);
      delay = getPlayoffScoresDelay(buildRoundGames(target.games, currentRound));
      setState((previous) => {
        const usable = target.rows[currentRound] != null;
        return {
          leagueId,
          data: usable ? target : null,
          currentRound,
          failed: !usable,
          stale: usable && !ok,
          updatedAt: current?.rowsOk ? Date.now() : previous.leagueId === leagueId ? previous.updatedAt : null,
        };
      });
      poller.reschedule();
    };

    const poller = createVisiblePoller({ run: load, getDelay: () => delay ?? BUSY_LIMIT_MS });
    poller.start();
    void load();
    return () => {
      cancelled = true;
      poller.stop();
    };
  }, [attempt, enabled, leagueId, season]);

  const retry = useCallback(() => {
    setState(EMPTY);
    setAttempt((value) => value + 1);
  }, []);

  return { ...(leagueId && state.leagueId === leagueId ? state : EMPTY), retry };
}
