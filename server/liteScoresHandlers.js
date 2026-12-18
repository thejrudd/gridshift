import express from 'express';
import { normalizeEspnScoreboardEvent } from '../src/utils/espnNflScoreboard.js';
import { fetchStatisticsScoresEspnWeek } from './statisticsScoresHandlers.js';

export function createLiteScoresRouter({ fetchCurrent = () => fetchStatisticsScoresEspnWeek({ current: true }) } = {}) {
  const router = express.Router();
  router.get('/', async (_request, reply) => {
    try {
      const { scoreboard, cache } = await fetchCurrent();
      const games = scoreboard.events.flatMap((event) => {
        const game = normalizeEspnScoreboardEvent(event);
        if (!game) return [];
        const state = game.status === 'final'
          ? 'final'
          : ['live', 'halftime', 'delayed'].includes(game.status) ? 'live' : 'upcoming';
        return [{
          home: game.homeTeam,
          away: game.awayTeam,
          homeScore: state === 'upcoming' ? null : game.homeScore,
          awayScore: state === 'upcoming' ? null : game.awayScore,
          state,
          status: game.statusLabel,
          detail: game.live?.downDistance ?? (game.network === 'TV TBD' ? '' : game.network),
        }];
      });
      reply.set('Cache-Control', 'no-store').json({
        week: Number.isInteger(scoreboard.week?.number) ? scoreboard.week.number : null,
        updatedAt: cache.fetchedAt,
        games,
      });
    } catch {
      reply.status(503).json({ error: { code: 'scores_unavailable', message: 'NFL scores are unavailable.' } });
    }
  });
  return router;
}
