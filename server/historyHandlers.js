import express from 'express';
import { getTeamAbbr, normalizeName } from '../src/utils/liveScoringFeed.js';
import { isNflSeasonCompleted } from '../src/utils/nflSeason.js';
import { positionGroup } from '../src/utils/playerMetrics.js';
import { sendCachedJson } from './httpCache.js';

export const HISTORY_MIN_SEASON = 2002;
export const PBP_MIN_SEASON = 2022;

const STATIC_CACHE_CONTROL = 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400';
const ACTIVE_CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';

function defaultCurrentSeason(nowMs = Date.now()) {
  const date = new Date(nowMs);
  return date.getUTCMonth() >= 2 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
}

function parseHistorySeason(value, nowMs = Date.now()) {
  const season = Number.parseInt(String(value ?? ''), 10);
  const maxSeason = defaultCurrentSeason(nowMs) + 1;
  if (!Number.isInteger(season) || season < HISTORY_MIN_SEASON || season > maxSeason) return null;
  return season;
}

function parsePlayerId(value) {
  const raw = String(value ?? '').trim().replace(/^bdl-/i, '');
  const id = Number.parseInt(raw, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function slugifyPlayerName(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'player';
}

function parseListParam(value) {
  return String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function calcWinPct(w, l, t) {
  const gp = w + l + t;
  return gp > 0 ? (w + t * 0.5) / gp : 0;
}

function formatPct(pct) {
  if (!Number.isFinite(pct)) return '.000';
  if (pct >= 1) return '1.000';
  return `.${String(Math.round(pct * 1000)).padStart(3, '0')}`;
}

function formatRecord(w, l, t) {
  return t > 0 ? `${w}-${l}-${t}` : `${w}-${l}`;
}

function sortStandingsRows(left, right) {
  if (right.winPct !== left.winPct) return right.winPct - left.winPct;
  if (right.pointDiff !== left.pointDiff) return right.pointDiff - left.pointDiff;
  if (right.pointsFor !== left.pointsFor) return right.pointsFor - left.pointsFor;
  return String(left.id).localeCompare(String(right.id));
}

// Provider rows carry division and conference records as "W-L" or "W-L-T" text.
function parseRecordText(value) {
  const parts = String(value ?? '').split('-').map((part) => Number.parseInt(part, 10));
  if (parts.length < 2 || parts.some((part) => !Number.isFinite(part))) return null;
  return { w: parts[0], l: parts[1], t: parts[2] ?? 0 };
}

function normalizeStandingsRow(row) {
  const divText = parseRecordText(row.division_record);
  const confText = parseRecordText(row.conference_record);
  const w = Number(row.wins ?? 0);
  const l = Number(row.losses ?? 0);
  const t = Number(row.ties ?? 0);
  const pf = Number(row.pointsFor ?? row.points_for ?? 0);
  const pa = Number(row.pointsAgainst ?? row.points_against ?? 0);
  const pct = calcWinPct(w, l, t);
  const divW = Number(row.divisionWins ?? row.division_wins ?? divText?.w ?? 0);
  const divL = Number(row.divisionLosses ?? row.division_losses ?? divText?.l ?? 0);
  const divT = Number(row.divisionTies ?? row.division_ties ?? divText?.t ?? 0);
  const confW = Number(row.conferenceWins ?? row.conference_wins ?? confText?.w ?? 0);
  const confL = Number(row.conferenceLosses ?? row.conference_losses ?? confText?.l ?? 0);
  const confT = Number(row.conferenceTies ?? row.conference_ties ?? confText?.t ?? 0);
  const teamCode = getTeamAbbr(row.team ?? row.team?.abbreviation ?? row.abbreviation ?? '');
  return {
    id: teamCode,
    abbreviation: teamCode,
    name: row.teamName ?? row.team?.full_name ?? row.team?.name ?? teamCode,
    conference: String(row.conference ?? row.team?.conference ?? '').toUpperCase(),
    division: row.division ?? '',
    wins: w,
    losses: l,
    ties: t,
    winPct: pct,
    winPctDisplay: formatPct(pct),
    record: formatRecord(w, l, t),
    pointsFor: pf,
    pointsAgainst: pa,
    pointDiff: pf - pa,
    divisionWins: divW,
    divisionLosses: divL,
    divisionTies: divT,
    divisionRecord: formatRecord(divW, divL, divT),
    conferenceWins: confW,
    conferenceLosses: confL,
    conferenceTies: confT,
    conferenceRecord: formatRecord(confW, confL, confT),
  };
}

function buildPlayerRoute(bdlPlayerId, name, season = null) {
  return {
    activeTab: 'statistics',
    statisticsView: 'player',
    statisticsPlayerId: `bdl-${bdlPlayerId}`,
    statisticsPlayerSlug: slugifyPlayerName(name),
    ...(season != null ? { statisticsSeason: Number(season) } : {}),
  };
}

function formatNumber(value, decimals = 0) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '0';
  return decimals > 0 ? n.toFixed(decimals) : Math.round(n).toLocaleString('en-US');
}

function buildHistoricalPlayerValues(entry) {
  const group = positionGroup(entry.position);
  if (group === 'QB' || Number(entry.passAtt) >= 20 || Number(entry.passYd) >= 100) {
    return [
      { key: 'gp', label: 'Games', display: formatNumber(entry.gamesPlayed) },
      { key: 'pass_yd', label: 'Passing yards', display: formatNumber(entry.passYd) },
      { key: 'pass_td', label: 'Passing TDs', display: formatNumber(entry.passTd) },
      { key: 'pass_int', label: 'Interceptions', display: formatNumber(entry.passInt) },
      ...(Number(entry.rushYd) > 0 ? [{ key: 'rush_yd', label: 'Rushing yards', display: formatNumber(entry.rushYd) }] : []),
    ];
  }
  if (group === 'RB' || (Number(entry.rushAtt) > 0 && Number(entry.rushYd) >= Number(entry.recYd))) {
    return [
      { key: 'gp', label: 'Games', display: formatNumber(entry.gamesPlayed) },
      { key: 'rush_yd', label: 'Rushing yards', display: formatNumber(entry.rushYd) },
      { key: 'rush_td', label: 'Rushing TDs', display: formatNumber(entry.rushTd) },
      { key: 'rec', label: 'Receptions', display: formatNumber(entry.rec) },
      { key: 'rec_yd', label: 'Receiving yards', display: formatNumber(entry.recYd) },
    ];
  }
  if (group === 'WR' || group === 'TE' || Number(entry.rec) > 0) {
    return [
      { key: 'gp', label: 'Games', display: formatNumber(entry.gamesPlayed) },
      { key: 'rec', label: 'Receptions', display: formatNumber(entry.rec) },
      { key: 'rec_yd', label: 'Receiving yards', display: formatNumber(entry.recYd) },
      { key: 'rec_td', label: 'Receiving TDs', display: formatNumber(entry.recTd) },
    ];
  }
  if (group === 'K' || Number(entry.fga) > 0) {
    return [
      { key: 'gp', label: 'Games', display: formatNumber(entry.gamesPlayed) },
      { key: 'fg', label: 'Field goals', display: `${entry.fgm ?? 0}/${entry.fga ?? 0}` },
      { key: 'pts', label: 'Points', display: formatNumber(entry.totalPoints) },
    ];
  }
  return [
    { key: 'gp', label: 'Games', display: formatNumber(entry.gamesPlayed) },
    { key: 'tkl', label: 'Tackles', display: formatNumber(entry.tackles) },
    { key: 'sack', label: 'Sacks', display: formatNumber(entry.sacks, 1) },
    { key: 'int', label: 'Interceptions', display: formatNumber(entry.defInt) },
  ];
}

export function createHistoryService({
  statsStore = null,
  gateway = null,
  now = () => Date.now(),
} = {}) {
  function bdlReady() {
    return Boolean(gateway?.supports?.('games'));
  }

  return {
    seasons() {
      const nowMs = now();
      const currentSeason = defaultCurrentSeason(nowMs);
      const storedRows = statsStore?.listAvailableSeasons?.() ?? [];
      const storedBySeason = new Map(storedRows.map((entry) => [entry.season, entry]));
      const canFetchLive = bdlReady();

      const seasons = [];
      for (let season = currentSeason; season >= HISTORY_MIN_SEASON; season -= 1) {
        const stored = storedBySeason.get(season) ?? null;
        const hasAny = Boolean(
          stored && (stored.hasGames || stored.hasStandings || stored.hasPlayerStats || stored.hasTeamStats),
        );
        if (!canFetchLive && !hasAny) continue;
        seasons.push({
          season,
          hasPbp: season >= PBP_MIN_SEASON,
          cached: {
            games: Boolean(stored?.hasGames),
            standings: Boolean(stored?.hasStandings),
            playerStats: Boolean(stored?.hasPlayerStats),
            teamStats: Boolean(stored?.hasTeamStats),
            sealed: Boolean(stored?.sealed),
          },
        });
      }

      return {
        minSeason: HISTORY_MIN_SEASON,
        pbpMinSeason: PBP_MIN_SEASON,
        currentSeason,
        seasons,
      };
    },

    async standings({ season: rawSeason } = {}) {
      const nowMs = now();
      const season = parseHistorySeason(rawSeason, nowMs);
      if (!season) throw httpError(400, `A season from ${HISTORY_MIN_SEASON} on is required.`);

      const stored = statsStore?.getTeamSeasonStats?.(season, { postseason: false }) ?? [];
      if (stored.length > 0) {
        const teams = stored.map(normalizeStandingsRow).sort(sortStandingsRows);
        return {
          season,
          source: 'archive',
          complete: true,
          teams,
        };
      }

      if (!bdlReady()) {
        throw httpError(404, 'Standings for that season are not available.');
      }

      const params = new URLSearchParams({ season: String(season) });
      const completed = isNflSeasonCompleted(season, nowMs);
      const ttlMs = completed ? 24 * 60 * 60_000 : 15 * 60_000;
      const result = await gateway.request({
        path: '/nfl/v1/standings',
        params,
        capability: 'games',
        paginate: true,
        maxPages: 5,
        cacheTtlMs: ttlMs,
        staleTtlMs: 6 * 60 * 60_000,
        refreshAfterMs: ttlMs,
        freshnessKey: `history-standings:${season}:${ttlMs}`,
      });
      const rawRows = Array.isArray(result.payload?.data) ? result.payload.data : [];
      if (!rawRows.length) {
        throw httpError(404, 'Standings for that season are not available.');
      }
      if (statsStore && !result.freshness?.stale) {
        try {
          statsStore.putTeamSeasonStats(season, rawRows, { postseason: false });
        } catch {
          // Non-fatal persistence failure.
        }
      }
      const teams = rawRows
        .map((row) => normalizeStandingsRow({
          team: row.team?.abbreviation ?? row.team,
          teamName: row.team?.full_name ?? row.team?.name,
          conference: row.team?.conference,
          division: row.team?.conference && row.team?.division
            ? `${String(row.team.conference).toUpperCase()} ${String(row.team.division).charAt(0).toUpperCase()}${String(row.team.division).slice(1).toLowerCase()}`
            : row.team?.division,
          ...row,
        }))
        .sort(sortStandingsRows);
      return {
        season,
        source: 'live',
        complete: true,
        teams,
      };
    },

    // SQLite-only search endpoint: 0 BDL calls on any query.
    search(query = {}) {
      const availableSeasons = statsStore?.listAvailableSeasons?.().map((s) => s.season) ?? [];
      if (!statsStore) {
        return { players: [], answer: null, availableSeasons };
      }
      const nowMs = now();
      const rawQ = String(query.q ?? '').trim();
      const season = query.season != null && String(query.season).trim() !== ''
        ? parseHistorySeason(query.season, nowMs)
        : null;
      const teams = parseListParam(query.teams ?? query.team).map(getTeamAbbr).filter(Boolean);
      const positions = parseListParam(query.positions ?? query.position).map((p) => p.toUpperCase());
      const divisions = parseListParam(query.divisions ?? query.division);
      const conferences = parseListParam(query.conferences ?? query.conference).map((c) => c.toUpperCase());
      const stats = parseListParam(query.stats ?? query.stat).map((s) => s.toLowerCase());
      const intents = parseListParam(query.intents ?? query.intent).map((i) => i.toLowerCase());
      const direction = String(query.direction ?? '').trim().toLowerCase() === 'asc' ? 'asc' : 'desc';
      const limit = Math.min(Math.max(1, Number.parseInt(String(query.limit ?? '8'), 10) || 8), 12);

      const playersRaw = rawQ
        ? statsStore.searchHistoricalPlayers({
          query: rawQ,
          season,
          team: teams.length === 1 ? teams[0] : null,
          position: positions.length === 1 ? positions[0] : null,
          limit,
        })
        : [];

      const players = playersRaw.map((player) => ({
        id: `bdl-${player.bdlPlayerId}`,
        bdlPlayerId: player.bdlPlayerId,
        name: player.name,
        position: player.position,
        positionGroup: player.positionGroup,
        team: player.teams[0] ?? '',
        teams: player.teams,
        firstSeason: player.firstSeason,
        lastSeason: player.lastSeason,
        seasonCount: player.seasonCount,
        jerseyNumber: player.jerseyNumber,
        gamesPlayed: player.gamesPlayed,
        route: buildPlayerRoute(player.bdlPlayerId, player.name, season),
      }));

      let answer = null;

      // 1. Historical / Retired player stat card when a specific player is matched.
      if (players.length > 0 && (season != null || stats.length > 0 || players.length === 1 || normalizeName(players[0].name) === normalizeName(rawQ))) {
        const profile = statsStore.getHistoricalPlayer(players[0].bdlPlayerId);
        if (profile) {
          const seasonRow = season != null
            ? profile.seasons.find((entry) => entry.season === season) ?? null
            : null;
          if (seasonRow) {
            answer = {
              kind: 'playerStat',
              title: profile.name,
              subtitle: `${season} · ${seasonRow.team || profile.team}${profile.position ? ` · ${profile.position}` : ''}`,
              values: buildHistoricalPlayerValues(seasonRow),
              route: buildPlayerRoute(profile.bdlPlayerId, profile.name, season),
            };
          } else if (season == null) {
            const yearsLabel = profile.firstSeason === profile.lastSeason
              ? String(profile.firstSeason)
              : `${profile.firstSeason}–${profile.lastSeason}`;
            answer = {
              kind: 'playerStat',
              title: profile.name,
              subtitle: `Career (${yearsLabel}) · ${profile.teams.join(', ') || profile.team}${profile.position ? ` · ${profile.position}` : ''}`,
              values: buildHistoricalPlayerValues({
                position: profile.position,
                ...profile.career,
              }),
              route: buildPlayerRoute(profile.bdlPlayerId, profile.name),
            };
          }
        }
      }

      // 2. Historical season queries (when a year is explicitly given and no player matched above).
      if (!answer && season != null) {
        const isStandingsAsk = intents.includes('standings') || divisions.length > 0 || conferences.length > 0;
        if (isStandingsAsk) {
          const seasonRows = statsStore.getTeamSeasonStats(season, { postseason: false }).map(normalizeStandingsRow);
          let filtered = seasonRows;
          if (divisions.length > 0) {
            const divSet = new Set(divisions.map((d) => d.toLowerCase()));
            filtered = filtered.filter((r) => divSet.has(String(r.division ?? '').toLowerCase()));
          } else if (conferences.length > 0) {
            const confSet = new Set(conferences);
            filtered = filtered.filter((r) => confSet.has(r.conference));
          } else if (teams.length > 0) {
            const teamSet = new Set(teams);
            filtered = filtered.filter((r) => teamSet.has(r.id));
          }
          filtered.sort(sortStandingsRows);
          if (filtered.length > 0) {
            const scopeLabel = divisions[0] ?? conferences[0] ?? 'NFL';
            answer = {
              kind: 'standings',
              title: `${season} ${scopeLabel} standings`,
              subtitle: `${filtered.length} ${filtered.length === 1 ? 'team' : 'teams'}`,
              columns: [
                { key: 'rec', label: 'Rec' },
                { key: 'pf', label: 'PF' },
                { key: 'pa', label: 'PA' },
                { key: 'diff', label: '+/-' },
              ],
              rows: filtered.slice(0, 8).map((row, idx) => ({
                key: `${season}:${row.id}`,
                rank: idx + 1,
                label: row.name,
                sublabel: row.division || row.conference,
                values: [
                  row.record,
                  String(row.pointsFor),
                  String(row.pointsAgainst),
                  row.pointDiff > 0 ? `+${row.pointDiff}` : String(row.pointDiff),
                ],
                teamId: row.id,
                route: { activeTab: 'statistics', statisticsView: 'standings', statisticsStandingsSeason: season },
              })),
            };
          }
        } else if (stats.length > 0 || intents.includes('leaders')) {
          const statKey = stats[0] ?? 'yards';
          const { spec, rows } = statsStore.queryHistoricalLeaders({
            season,
            stat: statKey,
            positions,
            teamIds: teams,
            direction,
            limit: 5,
          });
          if (rows.length > 0) {
            answer = {
              kind: 'leaders',
              title: `${season} NFL ${spec.label} leaders`,
              subtitle: [positions.join('/'), teams.join('/')].filter(Boolean).join(' · ') || 'Regular season',
              rows: rows.map((row) => ({
                key: `bdl-${row.bdlPlayerId}:${season}`,
                rank: row.rank,
                label: row.name,
                sublabel: `${row.team || 'NFL'}${row.position ? ` · ${row.position}` : ''}`,
                display: formatNumber(row.value, spec.decimals),
                route: buildPlayerRoute(row.bdlPlayerId, row.name, season),
              })),
            };
          }
        } else if (teams.length === 1) {
          const teamCode = teams[0];
          const seasonRows = statsStore.getTeamSeasonStats(season, { postseason: false }).map(normalizeStandingsRow);
          const match = seasonRows.find((r) => r.id === teamCode);
          if (match) {
            const diffSign = match.pointDiff > 0 ? `+${match.pointDiff}` : String(match.pointDiff);
            answer = {
              kind: 'teamStats',
              title: match.name,
              subtitle: `${season} · ${match.division || match.conference}`,
              values: [
                { key: 'rec', label: 'Record', display: match.record },
                { key: 'pf', label: 'Points for', display: formatNumber(match.pointsFor) },
                { key: 'pa', label: 'Points against', display: formatNumber(match.pointsAgainst) },
                { key: 'diff', label: 'Point diff', display: diffSign },
              ],
              route: season >= PBP_MIN_SEASON
                ? { activeTab: 'statistics', statisticsView: 'team', statisticsTeamId: teamCode, statisticsSeason: season }
                : { activeTab: 'statistics', statisticsView: 'standings', statisticsStandingsSeason: season },
            };
          }
        }
      }

      return { players, answer, availableSeasons };
    },

    player({ bdlPlayerId: rawId } = {}) {
      const bdlPlayerId = parsePlayerId(rawId);
      if (!bdlPlayerId) throw httpError(400, 'A valid player ID is required.');
      const profile = statsStore?.getHistoricalPlayer?.(bdlPlayerId) ?? null;
      if (!profile) throw httpError(404, 'Player history is not available.');
      return {
        ...profile,
        hasPbpOverlap: profile.lastSeason >= PBP_MIN_SEASON,
      };
    },

    async playerGameLog({ bdlPlayerId: rawId, season: rawSeason } = {}) {
      const nowMs = now();
      const bdlPlayerId = parsePlayerId(rawId);
      const season = parseHistorySeason(rawSeason, nowMs);
      if (!bdlPlayerId || !season) {
        throw httpError(400, 'A valid player ID and NFL season are required.');
      }

      const scopeKey = `${bdlPlayerId}:${season}`;
      const existing = statsStore?.getSnapshot?.('player-gamelog', scopeKey) ?? null;
      if (existing) {
        return { snapshot: existing, payload: null, season, completed: isNflSeasonCompleted(season, nowMs) };
      }

      if (!bdlReady() || !gateway?.supports?.('stats')) {
        throw httpError(503, 'Game log data is not available right now.');
      }

      const params = new URLSearchParams({ season_type: '2' });
      params.append('player_ids[]', String(bdlPlayerId));
      params.append('seasons[]', String(season));
      const completed = isNflSeasonCompleted(season, nowMs);
      const ttlMs = completed ? 24 * 60 * 60_000 : 15 * 60_000;

      const result = await gateway.request({
        path: '/nfl/v1/stats',
        params,
        capability: 'stats',
        paginate: true,
        maxPages: 5,
        cacheTtlMs: ttlMs,
        staleTtlMs: 6 * 60 * 60_000,
        refreshAfterMs: ttlMs,
        freshnessKey: `history-gamelog:${scopeKey}:${ttlMs}`,
      });

      const games = (Array.isArray(result.payload?.data) ? result.payload.data : [])
        .slice()
        .sort((left, right) => Number(left.game?.week ?? 0) - Number(right.game?.week ?? 0));

      const body = { ok: true, bdlPlayerId, season, games };
      let snapshot = null;
      if (statsStore && !result.freshness?.stale && games.length > 0) {
        try {
          snapshot = statsStore.putSnapshot('player-gamelog', scopeKey, {
            season,
            version: `${season}:${games.length}`,
            payload: body,
            verified: completed,
          });
        } catch {
          snapshot = null;
        }
      }
      return { snapshot, payload: body, season, completed };
    },
  };
}

function sendHistoryError(res, error) {
  const status = error?.statusCode ?? 500;
  return res.status(status).set('Cache-Control', 'no-store').json({
    ok: false,
    error: status >= 500 ? 'Historical NFL data is unavailable right now.' : error.message,
  });
}

export function createHistoryRouter(options = {}) {
  const router = express.Router();
  const now = options.now ?? (() => Date.now());
  const service = options.service ?? createHistoryService(options);

  router.get('/seasons', (req, res) => {
    try {
      const payload = service.seasons();
      return sendCachedJson(req, res, {
        payload: { ok: true, ...payload },
        cacheControl: ACTIVE_CACHE_CONTROL,
      });
    } catch (error) {
      return sendHistoryError(res, error);
    }
  });

  router.get('/standings', async (req, res) => {
    try {
      const payload = await service.standings({ season: req.query.season });
      const completed = isNflSeasonCompleted(payload.season, now());
      return sendCachedJson(req, res, {
        payload: { ok: true, ...payload },
        cacheControl: completed ? STATIC_CACHE_CONTROL : ACTIVE_CACHE_CONTROL,
      });
    } catch (error) {
      return sendHistoryError(res, error);
    }
  });

  router.get('/search', (req, res) => {
    try {
      const payload = service.search(req.query);
      return sendCachedJson(req, res, {
        payload: { ok: true, ...payload },
        cacheControl: ACTIVE_CACHE_CONTROL,
      });
    } catch (error) {
      return sendHistoryError(res, error);
    }
  });

  router.get('/player/:bdlPlayerId', (req, res) => {
    try {
      const payload = service.player({ bdlPlayerId: req.params.bdlPlayerId });
      return sendCachedJson(req, res, {
        payload: { ok: true, ...payload },
        cacheControl: 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600',
      });
    } catch (error) {
      return sendHistoryError(res, error);
    }
  });

  router.get('/player/:bdlPlayerId/gamelog', async (req, res) => {
    try {
      const result = await service.playerGameLog({
        bdlPlayerId: req.params.bdlPlayerId,
        season: req.query.season,
      });
      return sendCachedJson(req, res, {
        payload: result.snapshot ? null : result.payload,
        gzipBody: result.snapshot?.bodyGz ?? null,
        etag: result.snapshot?.etag ?? null,
        cacheControl: result.completed ? STATIC_CACHE_CONTROL : ACTIVE_CACHE_CONTROL,
      });
    } catch (error) {
      return sendHistoryError(res, error);
    }
  });

  return router;
}
