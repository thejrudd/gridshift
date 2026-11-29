import { calcPoints, calcPointsFromTotals } from '../src/utils/scoringEngine.js';

const MAX_BATCH_PLAYERS = 500;
const VALID_MODES = new Set(['weekly', 'totals']);

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function createScoringError(message, statusCode = 400, code = 'invalid_request') {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function normalizeMode(rawMode, fallback = 'weekly') {
  if (rawMode == null || rawMode === '') return fallback;
  const normalized = String(rawMode).trim().toLowerCase();
  if (!VALID_MODES.has(normalized)) {
    throw createScoringError('Scoring mode must be "weekly" or "totals".');
  }
  return normalized;
}

function normalizePosition(rawPosition) {
  if (rawPosition == null || rawPosition === '') return null;
  if (typeof rawPosition !== 'string') {
    throw createScoringError('Player position must be a string.');
  }
  const normalized = rawPosition.trim().toUpperCase();
  return normalized || null;
}

function normalizeScoringSettings(rawSettings, label = 'scoringSettings') {
  if (rawSettings == null) return null;
  if (!isPlainObject(rawSettings)) {
    throw createScoringError(`${label} must be a JSON object.`);
  }
  return rawSettings;
}

function scoreStats(stats, scoringSettings, position, mode) {
  return mode === 'totals'
    ? calcPointsFromTotals(stats, scoringSettings, position)
    : calcPoints(stats, scoringSettings, position);
}

/**
 * Pure server-side fantasy scoring payload evaluator backed by `scoringEngine.js`.
 * Supports:
 * - Single stat line: `{ stats, position?, scoringSettings?, mode? }`
 * - Batch players: `{ players: [{ id?, playerId?, stats, position?, scoringSettings?, mode? }], scoringSettings?, mode? }`
 */
export function calculateScoringPayload(body) {
  if (!isPlainObject(body)) {
    throw createScoringError('Scoring request body must be a JSON object.');
  }

  const defaultMode = normalizeMode(body.mode, 'weekly');
  const defaultScoring = normalizeScoringSettings(body.scoringSettings ?? body.scoring);

  if (body.players !== undefined) {
    if (!Array.isArray(body.players)) {
      throw createScoringError('players must be an array.');
    }
    if (body.players.length > MAX_BATCH_PLAYERS) {
      throw createScoringError(`players batch cannot exceed ${MAX_BATCH_PLAYERS} entries.`);
    }

    const results = body.players.map((entry, index) => {
      if (!isPlainObject(entry)) {
        throw createScoringError(`players[${index}] must be a JSON object.`);
      }
      if (!isPlainObject(entry.stats)) {
        throw createScoringError(`players[${index}].stats must be a JSON object.`);
      }
      const entryMode = normalizeMode(entry.mode, defaultMode);
      const entryScoring = entry.scoringSettings !== undefined || entry.scoring !== undefined
        ? normalizeScoringSettings(entry.scoringSettings ?? entry.scoring, `players[${index}].scoringSettings`)
        : defaultScoring;
      const position = normalizePosition(entry.position);
      const points = scoreStats(entry.stats, entryScoring, position, entryMode);
      return {
        ...(entry.id != null ? { id: String(entry.id) } : {}),
        ...(entry.playerId != null ? { playerId: String(entry.playerId) } : {}),
        position,
        points,
      };
    });

    return {
      mode: defaultMode,
      results,
    };
  }

  if (!isPlainObject(body.stats)) {
    throw createScoringError('Request must include either a stats object or a players array.');
  }

  const position = normalizePosition(body.position);
  const points = scoreStats(body.stats, defaultScoring, position, defaultMode);
  return {
    mode: defaultMode,
    position,
    points,
  };
}
