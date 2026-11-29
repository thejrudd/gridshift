import crypto from 'node:crypto';
import process from 'node:process';

const API_VERSION = 'v1';

function sha256Digest(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

function readHeaderValue(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const raw = headers[name];
  if (Array.isArray(raw)) return String(raw[0] ?? '').trim();
  return String(raw ?? '').trim();
}

/**
 * Parse comma-separated private app-to-app API keys from env or an array.
 * Returns a deduplicated list of non-empty key strings.
 */
export function parseServiceApiKeys(raw = process.env.GRIDSHIFT_SERVICE_API_KEYS) {
  const entries = Array.isArray(raw)
    ? raw.map((item) => String(item ?? '').trim())
    : String(raw ?? '').split(',').map((item) => item.trim());
  return [...new Set(entries.filter(Boolean))];
}

/**
 * Extract a service API key from `Authorization: Bearer <key>` or
 * `X-GridShift-Api-Key: <key>`.
 */
export function extractServiceApiKey(req) {
  const authorization = readHeaderValue(req?.headers, 'authorization');
  if (/^Bearer\s+/i.test(authorization)) {
    const token = authorization.replace(/^Bearer\s+/i, '').trim();
    return token || null;
  }
  const headerKey = readHeaderValue(req?.headers, 'x-gridshift-api-key');
  return headerKey || null;
}

/**
 * Constant-time verification of a candidate API key against configured keys
 * using SHA-256 digests and `crypto.timingSafeEqual`.
 */
export function verifyServiceApiKey(candidate, validKeys) {
  if (typeof candidate !== 'string' || !candidate.trim()) return false;
  const keys = Array.isArray(validKeys) ? validKeys : parseServiceApiKeys(validKeys);
  if (keys.length === 0) return false;

  const candidateDigest = sha256Digest(candidate.trim());
  let matched = false;
  for (const validKey of keys) {
    if (typeof validKey !== 'string' || !validKey) continue;
    const expectedDigest = sha256Digest(validKey);
    if (crypto.timingSafeEqual(candidateDigest, expectedDigest)) {
      matched = true;
    }
  }
  return matched;
}

/**
 * Express middleware enforcing private app-to-app API key authentication for
 * `/api/v1` endpoints.
 */
export function createServiceApiAuthMiddleware({ keys, env = process.env } = {}) {
  const configuredKeys = keys !== undefined
    ? parseServiceApiKeys(keys)
    : parseServiceApiKeys(env?.GRIDSHIFT_SERVICE_API_KEYS);

  return function serviceApiAuthMiddleware(req, res, next) {
    if (configuredKeys.length === 0) {
      return res.status(503).set('Cache-Control', 'no-store').json({
        ok: false,
        version: API_VERSION,
        error: {
          code: 'service_unavailable',
          message: 'GridShift v1 service API is not configured on this server.',
        },
      });
    }

    const candidate = extractServiceApiKey(req);
    if (!candidate || !verifyServiceApiKey(candidate, configuredKeys)) {
      return res.status(401).set('Cache-Control', 'no-store').json({
        ok: false,
        version: API_VERSION,
        error: {
          code: 'unauthorized',
          message: 'A valid GridShift service API key is required.',
        },
      });
    }

    return next();
  };
}
