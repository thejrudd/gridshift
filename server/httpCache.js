import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import { gunzipSync } from 'node:zlib';

export function computeEtag(input) {
  const hash = crypto.createHash('sha256').update(input).digest('hex').slice(0, 32);
  return `"${hash}"`;
}

export function ifNoneMatchMatches(req, etag) {
  if (!etag) return false;
  const header = req?.get?.('If-None-Match') ?? req?.headers?.['if-none-match'];
  if (!header) return false;
  const normalizedTarget = String(etag).replace(/^W\//, '').trim();
  return String(header)
    .split(/\s*,\s*/)
    .some((tag) => {
      const cleaned = tag.replace(/^W\//, '').trim();
      return cleaned === '*' || cleaned === normalizedTarget;
    });
}

export function sendCachedJson(req, res, {
  payload = null,
  gzipBody = null,
  etag = null,
  cacheControl = 'no-store',
  extraHeaders = null,
} = {}) {
  const bodyBuffer = gzipBody
    ? null
    : Buffer.from(JSON.stringify(payload), 'utf8');
  const resolvedEtag = etag ?? computeEtag(gzipBody ?? bodyBuffer);

  res.set({
    'Cache-Control': cacheControl,
    ETag: resolvedEtag,
    Vary: 'Accept-Encoding',
    ...(extraHeaders ?? {}),
  });

  if (ifNoneMatchMatches(req, resolvedEtag)) {
    return res.status(304).end();
  }

  res.set('Content-Type', 'application/json; charset=utf-8');
  if (gzipBody && req?.acceptsEncodings?.('gzip')) {
    res.set('Content-Encoding', 'gzip');
    return res.send(gzipBody);
  }
  if (gzipBody && payload == null) {
    return res.send(gunzipSync(gzipBody));
  }
  if (payload != null) {
    return res.send(bodyBuffer ?? Buffer.from(JSON.stringify(payload), 'utf8'));
  }
  return res.json({});
}
