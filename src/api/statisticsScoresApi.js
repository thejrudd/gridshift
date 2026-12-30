import { fetchEspnScoreboardWeek, NFL_SEASON_PHASES } from '../utils/espnNflScoreboard.js';
import { POSTSEASON_PHASE } from '../utils/nflPostseason.js';
import { normalizeStatisticsScoresProvider } from '../utils/statisticsScoresProvider.js';

async function parseScoresResponse(response, fallbackMessage) {
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok || payload?.ok === false) {
    throw new Error(payload?.error || fallbackMessage);
  }
  return payload;
}

function appendSource(params, source) {
  const normalized = normalizeStatisticsScoresProvider(source);
  if (normalized) params.set('source', normalized);
  return params;
}

// For `postseason`, `week` is the playoff round, 1–4 (nflPostseason.js).
const API_PHASES = new Set([...Object.values(NFL_SEASON_PHASES), POSTSEASON_PHASE]);

function normalizePhase(phase) {
  const normalized = String(phase ?? '').trim().toLowerCase();
  return API_PHASES.has(normalized) ? normalized : null;
}

function appendPhase(params, phase) {
  const normalized = normalizePhase(phase);
  if (normalized) params.set('phase', normalized);
  return params;
}

export async function getStatisticsScoresStatus({ source, signal } = {}) {
  const params = appendSource(new URLSearchParams(), source);
  const query = params.size ? `?${params}` : '';
  const response = await fetch(`/api/statistics/scores/status${query}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseScoresResponse(response, 'Could not load the Statistics Scores provider status.');
}

export async function getStatisticsScoresGames({ season, phase, source, signal } = {}) {
  const expectedPhase = normalizePhase(phase);
  const params = appendPhase(
    appendSource(new URLSearchParams({ season: String(season) }), source),
    phase,
  );
  const response = await fetch(`/api/statistics/scores/games?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  const payload = await parseScoresResponse(response, 'Could not load BALLDONTLIE Scores data.');
  if (expectedPhase && payload.phase !== expectedPhase) {
    throw new Error('The local Statistics Scores API is out of date. Restart npm run dev, then select BALLDONTLIE again.');
  }
  return payload;
}

async function getServerEspnWeek({ season, phase, week, signal }) {
  const params = appendPhase(new URLSearchParams({
    season: String(season),
    week: String(week),
  }), phase);
  const response = await fetch(`/api/statistics/scores/espn-week?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  const payload = await parseScoresResponse(response, 'Could not load ESPN live scores.');
  const expectedPhase = normalizePhase(phase);
  if (expectedPhase && payload.phase !== expectedPhase) {
    throw new Error('The Statistics Scores ESPN response used the wrong NFL phase.');
  }
  return payload;
}

// The server proxy is the first choice. ESPN can refuse the server's network
// (a 403 for a blocked host) while it still answers browsers, so a failed
// proxy request asks ESPN from the browser and returns the same envelope.
// Every scoreboard consumer (Standings, Playoff Picture, Schedule, Scores,
// heatmap) reads this function, so the records stay current either way.
export async function getStatisticsScoresEspnWeek({ season, phase, week, signal } = {}) {
  try {
    return await getServerEspnWeek({ season, phase, week, signal });
  } catch (serverError) {
    if (signal?.aborted) throw serverError;
    const resolvedPhase = normalizePhase(phase) ?? NFL_SEASON_PHASES.REGULAR;
    try {
      const scoreboard = await fetchEspnScoreboardWeek({ season, week, phase: resolvedPhase, signal });
      return {
        ok: true,
        provider: 'espn',
        source: 'browser',
        season: Number(season),
        phase: resolvedPhase,
        week: Number(week),
        scoreboard,
        cache: { hit: false, fetchedAt: new Date().toISOString() },
      };
    } catch (browserError) {
      if (signal?.aborted) throw browserError;
      throw serverError;
    }
  }
}

export async function getStatisticsScoresLiveWeek({ season, phase, week, signal } = {}) {
  const params = appendPhase(new URLSearchParams({
    season: String(season),
    week: String(week),
  }), phase);
  const response = await fetch(`/api/statistics/scores/live-week?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  const payload = await parseScoresResponse(response, 'Could not load the live NFL scoreboard snapshot.');
  const expectedPhase = normalizePhase(phase);
  if (expectedPhase && payload.phase !== expectedPhase) {
    throw new Error('The Statistics Scores live response used the wrong NFL phase.');
  }
  return payload;
}

export async function getStatisticsScoresWeekExport({
  season,
  phase = 'regular',
  week,
  detail = 'box_score',
  signal,
} = {}) {
  const params = appendPhase(new URLSearchParams({
    season: String(season),
    week: String(week),
    detail: String(detail),
  }), phase);
  const response = await fetch(`/api/statistics/scores/week-export?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  const payload = await parseScoresResponse(response, 'Could not load the NFL week export package.');
  const expectedPhase = normalizePhase(phase);
  if (expectedPhase && payload.phase !== expectedPhase) {
    throw new Error('The Statistics Scores export response used the wrong NFL phase.');
  }
  return payload;
}

export async function getStatisticsScoresGamePlays(gameId, { signal } = {}) {
  const response = await fetch(`/api/statistics/scores/game/${encodeURIComponent(gameId)}/plays`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseScoresResponse(response, 'Could not load BALLDONTLIE game detail.');
}

export async function getStatisticsScoresGameDetail(gameId, { phase, signal, includePlays = true } = {}) {
  const params = appendPhase(new URLSearchParams(), phase);
  if (!includePlays) params.set('plays', '0');
  const query = params.size ? `?${params}` : '';
  const response = await fetch(`/api/statistics/scores/game/${encodeURIComponent(gameId)}/detail${query}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseScoresResponse(response, 'Could not load BALLDONTLIE game detail.');
}

export async function getStatisticsScoresPreseason({ season, source, signal } = {}) {
  const params = appendSource(new URLSearchParams({ season: String(season) }), source);
  const response = await fetch(`/api/statistics/scores/preseason?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseScoresResponse(response, 'Could not load BALLDONTLIE preseason scores.');
}

// ESPN season team statistics for the Schedule NFL matchup drill-in, through
// the sidecar cache. Resolves to `{ team, season, stats }` where `stats` is
// keyed "<category>.<stat>".
export async function getNflTeamSeasonStats({ team, season, signal } = {}) {
  const params = new URLSearchParams({ team: String(team ?? ''), season: String(season ?? '') });
  const response = await fetch(`/api/statistics/scores/team-stats?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseScoresResponse(response, 'Could not load ESPN team statistics.');
}
