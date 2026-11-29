import express from 'express';
import process from 'node:process';
import { createServiceApiAuthMiddleware } from './serviceApiAuth.js';
import { calculateScoringPayload } from './v1Scoring.js';

const API_VERSION = 'v1';

export { calculateScoringPayload };

function noStore(res) {
  return res.set('Cache-Control', 'no-store');
}

function sendV1Error(res, error, fallbackMessage = 'GridShift v1 service request failed.') {
  return noStore(res).status(error?.statusCode ?? 400).json({
    ok: false,
    version: API_VERSION,
    error: {
      code: error?.code ?? 'invalid_request',
      message: error?.message ?? fallbackMessage,
    },
  });
}

export function createV1ServiceRouter({
  keys,
  env = process.env,
  seasonSchedule = null,
  balldontlieGateway = null,
  playerDataService = null,
} = {}) {
  const router = express.Router();

  router.use(createServiceApiAuthMiddleware({ keys, env }));

  router.get('/health', (_req, res) => {
    const bdlStatus = balldontlieGateway?.getStatus?.() ?? null;
    const playerDataStatus = playerDataService?.getStatus?.() ?? null;
    return noStore(res).json({
      ok: true,
      version: API_VERSION,
      data: {
        status: 'ok',
        capabilities: {
          schedule: Boolean(seasonSchedule?.getSchedule),
          scoring: true,
          balldontlie: Boolean(bdlStatus?.apiKeyReady ?? bdlStatus?.enabled),
          playerData: Boolean(playerDataStatus?.enabled),
        },
      },
    });
  });

  router.get('/schedule/season', (_req, res) => {
    if (!seasonSchedule?.getSchedule) {
      return noStore(res).status(503).json({
        ok: false,
        version: API_VERSION,
        error: {
          code: 'service_unavailable',
          message: 'Season schedule service is unavailable.',
        },
      });
    }
    return noStore(res).json({
      ok: true,
      version: API_VERSION,
      data: seasonSchedule.getSchedule(),
    });
  });

  router.post('/scoring/calculate', (req, res) => {
    try {
      const data = calculateScoringPayload(req.body);
      return noStore(res).json({
        ok: true,
        version: API_VERSION,
        data,
      });
    } catch (error) {
      return sendV1Error(res, error, 'Invalid scoring calculation request.');
    }
  });

  return router;
}
