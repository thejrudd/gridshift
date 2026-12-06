import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { gunzipSync, gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { getTeamAbbr, isFinalGame, normalizeName } from '../src/utils/liveScoringFeed.js';
import { positionGroup } from '../src/utils/playerMetrics.js';
import { computeEtag } from './httpCache.js';

const DATABASE_FILENAME = 'nfl-stats.sqlite';
const DEFAULT_DATA_DIR = '/data';
const DEFAULT_LOCAL_DATA_DIR = path.join(os.tmpdir(), 'gridshift-stats-data');
const DEFAULT_MAX_SNAPSHOT_BYTES = 512 * 1024 * 1024;
const READ_TOUCH_INTERVAL_MS = 60 * 60 * 1000;
const EVICTION_TARGET_RATIO = 0.9;

function parsePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function asInt(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function asNum(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizePlayerLookupName(value) {
  return normalizeName(value)
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeDivisionName(conference, division) {
  const conf = String(conference ?? '').trim().toUpperCase();
  const rawDiv = String(division ?? '').trim();
  if (!rawDiv) return '';
  if (/^(AFC|NFC)\s+/i.test(rawDiv)) {
    const [prefix, dir] = rawDiv.split(/\s+/);
    return `${prefix.toUpperCase()} ${dir.charAt(0).toUpperCase()}${dir.slice(1).toLowerCase()}`;
  }
  const titled = `${rawDiv.charAt(0).toUpperCase()}${rawDiv.slice(1).toLowerCase()}`;
  return conf ? `${conf} ${titled}` : titled;
}

function parseRecordTriplet(recordText) {
  const parts = String(recordText ?? '').trim().split('-').map((part) => Number.parseInt(part, 10));
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n))) return { w: 0, l: 0, t: 0 };
  return { w: parts[0], l: parts[1], t: parts[2] ?? 0 };
}

function normalizeGameTeamCode(team) {
  return getTeamAbbr(team?.abbreviation ?? team?.name ?? team ?? '');
}

const STAT_COLUMN_MAP = Object.freeze({
  pass_cmp: { col: 'pass_cmp', label: 'Completions', decimals: 0 },
  pass_att: { col: 'pass_att', label: 'Pass attempts', decimals: 0 },
  pass_yd: { col: 'pass_yd', label: 'Passing yards', decimals: 0 },
  pass_td: { col: 'pass_td', label: 'Passing TDs', decimals: 0 },
  pass_int: { col: 'pass_int', label: 'Interceptions', decimals: 0 },
  rush_att: { col: 'rush_att', label: 'Carries', decimals: 0 },
  rush_yd: { col: 'rush_yd', label: 'Rushing yards', decimals: 0 },
  rush_td: { col: 'rush_td', label: 'Rushing TDs', decimals: 0 },
  rec: { col: 'rec', label: 'Receptions', decimals: 0 },
  rec_tgt: { col: 'rec_tgt', label: 'Targets', decimals: 0 },
  rec_yd: { col: 'rec_yd', label: 'Receiving yards', decimals: 0 },
  rec_td: { col: 'rec_td', label: 'Receiving TDs', decimals: 0 },
  tkl: { col: 'tackles', label: 'Tackles', decimals: 0 },
  idp_tkl: { col: 'tackles', label: 'Tackles', decimals: 0 },
  sack: { col: 'sacks', label: 'Sacks', decimals: 1 },
  idp_sack: { col: 'sacks', label: 'Sacks', decimals: 1 },
  int: { col: 'def_int', label: 'Interceptions', decimals: 0 },
  idp_int: { col: 'def_int', label: 'Interceptions', decimals: 0 },
  fgm: { col: 'fgm', label: 'Field goals made', decimals: 0 },
  fga: { col: 'fga', label: 'Field goal attempts', decimals: 0 },
  pts: { col: 'total_points', label: 'Points', decimals: 0 },
});

const STAT_ALLOWED_GROUPS = Object.freeze({
  tkl: new Set(['DL', 'LB', 'DB']),
  idp_tkl: new Set(['DL', 'LB', 'DB']),
  sack: new Set(['DL', 'LB', 'DB']),
  idp_sack: new Set(['DL', 'LB', 'DB']),
  int: new Set(['DL', 'LB', 'DB']),
  idp_int: new Set(['DL', 'LB', 'DB']),
});

function resolveLeaderStatSpec(statKey, positions = []) {
  const key = String(statKey ?? '').trim().toLowerCase();
  if (key === 'yards') {
    if (positions.includes('QB')) return { key: 'pass_yd', ...STAT_COLUMN_MAP.pass_yd };
    if (positions.includes('RB')) return { key: 'rush_yd', ...STAT_COLUMN_MAP.rush_yd };
    if (positions.includes('WR') || positions.includes('TE')) return { key: 'rec_yd', ...STAT_COLUMN_MAP.rec_yd };
    return { key: 'pass_yd', ...STAT_COLUMN_MAP.pass_yd };
  }
  if (key === 'td') {
    if (positions.includes('QB')) return { key: 'pass_td', ...STAT_COLUMN_MAP.pass_td };
    if (positions.includes('RB')) return { key: 'rush_td', ...STAT_COLUMN_MAP.rush_td };
    if (positions.includes('WR') || positions.includes('TE')) return { key: 'rec_td', ...STAT_COLUMN_MAP.rec_td };
    return { key: 'rush_td', ...STAT_COLUMN_MAP.rush_td };
  }
  if (STAT_COLUMN_MAP[key]) return { key, ...STAT_COLUMN_MAP[key] };
  if (positions.includes('RB')) return { key: 'rush_yd', ...STAT_COLUMN_MAP.rush_yd };
  if (positions.includes('WR') || positions.includes('TE')) return { key: 'rec_yd', ...STAT_COLUMN_MAP.rec_yd };
  if (positions.some((pos) => ['DL', 'LB', 'DB'].includes(pos))) return { key: 'tkl', ...STAT_COLUMN_MAP.tkl };
  return { key: 'pass_yd', ...STAT_COLUMN_MAP.pass_yd };
}

export function getNflStatsStoreConfig({ env = process.env } = {}) {
  const production = String(env.NODE_ENV ?? '').trim().toLowerCase() === 'production';
  const configuredDataDir = String(env.GRIDSHIFT_STATS_DATA_DIR ?? '').trim()
    || String(env.GRIDSHIFT_LIVE_DATA_DIR ?? '').trim();
  return Object.freeze({
    enabled: String(env.GRIDSHIFT_STATS_STORE_ENABLED ?? 'true').trim().toLowerCase() !== 'false',
    dataDir: configuredDataDir || (production ? DEFAULT_DATA_DIR : DEFAULT_LOCAL_DATA_DIR),
    maxSnapshotBytes: parsePositiveInteger(env.GRIDSHIFT_STATS_SNAPSHOT_MAX_BYTES, DEFAULT_MAX_SNAPSHOT_BYTES),
  });
}

export function createNflStatsStore({
  config = getNflStatsStoreConfig(),
  now = () => Date.now(),
  Database = DatabaseSync,
  databasePath = null,
} = {}) {
  let resolvedPath = databasePath;
  if (!resolvedPath) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    resolvedPath = path.join(config.dataDir, DATABASE_FILENAME);
  }
  const maxSnapshotBytes = config?.maxSnapshotBytes ?? DEFAULT_MAX_SNAPSHOT_BYTES;

  const db = new Database(resolvedPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS nfl_seasons (
      season INTEGER NOT NULL,
      phase TEXT NOT NULL,
      status TEXT NOT NULL,
      current_week INTEGER,
      version TEXT,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (season, phase)
    );

    CREATE TABLE IF NOT EXISTS nfl_weeks (
      season INTEGER NOT NULL,
      phase TEXT NOT NULL,
      week INTEGER NOT NULL,
      status TEXT NOT NULL,
      game_count INTEGER NOT NULL DEFAULT 0,
      final_count INTEGER NOT NULL DEFAULT 0,
      game_ended_at INTEGER NOT NULL DEFAULT 0,
      fetched_at INTEGER NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0,
      etag TEXT,
      payload_gz BLOB NOT NULL,
      PRIMARY KEY (season, phase, week)
    );

    CREATE TABLE IF NOT EXISTS nfl_games (
      game_id INTEGER PRIMARY KEY,
      season INTEGER NOT NULL,
      phase TEXT NOT NULL,
      week INTEGER NOT NULL,
      postseason INTEGER NOT NULL DEFAULT 0,
      kickoff_at TEXT,
      home_team TEXT NOT NULL,
      away_team TEXT NOT NULL,
      home_score INTEGER,
      away_score INTEGER,
      status TEXT,
      status_state TEXT,
      raw_gz BLOB NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS nfl_games_season_phase_week_idx ON nfl_games (season, phase, week);
    CREATE INDEX IF NOT EXISTS nfl_games_home_season_idx ON nfl_games (home_team, season);
    CREATE INDEX IF NOT EXISTS nfl_games_away_season_idx ON nfl_games (away_team, season);

    CREATE TABLE IF NOT EXISTS nfl_week_team_stats (
      season INTEGER NOT NULL,
      week INTEGER NOT NULL,
      game_count INTEGER NOT NULL DEFAULT 0,
      game_ended_at INTEGER NOT NULL DEFAULT 0,
      fetched_at INTEGER NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0,
      payload_gz BLOB NOT NULL,
      PRIMARY KEY (season, week)
    );

    CREATE TABLE IF NOT EXISTS nfl_team_season_stats (
      season INTEGER NOT NULL,
      postseason INTEGER NOT NULL DEFAULT 0,
      team TEXT NOT NULL,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      ties INTEGER NOT NULL DEFAULT 0,
      division_wins INTEGER NOT NULL DEFAULT 0,
      division_losses INTEGER NOT NULL DEFAULT 0,
      division_ties INTEGER NOT NULL DEFAULT 0,
      conference_wins INTEGER NOT NULL DEFAULT 0,
      conference_losses INTEGER NOT NULL DEFAULT 0,
      conference_ties INTEGER NOT NULL DEFAULT 0,
      points_for INTEGER NOT NULL DEFAULT 0,
      points_against INTEGER NOT NULL DEFAULT 0,
      conference TEXT,
      division TEXT,
      team_name TEXT,
      stats_json TEXT,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (season, postseason, team)
    );
    CREATE INDEX IF NOT EXISTS nfl_team_season_stats_season_idx ON nfl_team_season_stats (season, postseason);

    CREATE TABLE IF NOT EXISTS nfl_player_season_stats (
      season INTEGER NOT NULL,
      postseason INTEGER NOT NULL DEFAULT 0,
      bdl_player_id INTEGER NOT NULL,
      player_name TEXT NOT NULL,
      name_norm TEXT NOT NULL,
      team TEXT,
      position TEXT,
      position_group TEXT,
      college TEXT,
      height TEXT,
      weight TEXT,
      jersey_number TEXT,
      games_played INTEGER NOT NULL DEFAULT 0,
      pass_cmp INTEGER NOT NULL DEFAULT 0,
      pass_att INTEGER NOT NULL DEFAULT 0,
      pass_yd INTEGER NOT NULL DEFAULT 0,
      pass_td INTEGER NOT NULL DEFAULT 0,
      pass_int INTEGER NOT NULL DEFAULT 0,
      rush_att INTEGER NOT NULL DEFAULT 0,
      rush_yd INTEGER NOT NULL DEFAULT 0,
      rush_td INTEGER NOT NULL DEFAULT 0,
      rec INTEGER NOT NULL DEFAULT 0,
      rec_tgt INTEGER NOT NULL DEFAULT 0,
      rec_yd INTEGER NOT NULL DEFAULT 0,
      rec_td INTEGER NOT NULL DEFAULT 0,
      tackles REAL NOT NULL DEFAULT 0,
      sacks REAL NOT NULL DEFAULT 0,
      def_int INTEGER NOT NULL DEFAULT 0,
      fgm INTEGER NOT NULL DEFAULT 0,
      fga INTEGER NOT NULL DEFAULT 0,
      total_points REAL NOT NULL DEFAULT 0,
      raw_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (season, postseason, bdl_player_id)
    );
    CREATE INDEX IF NOT EXISTS nfl_player_season_name_idx ON nfl_player_season_stats (name_norm, season);
    CREATE INDEX IF NOT EXISTS nfl_player_season_team_idx ON nfl_player_season_stats (season, postseason, team);
    CREATE INDEX IF NOT EXISTS nfl_player_season_pos_idx ON nfl_player_season_stats (season, postseason, position_group);
    CREATE INDEX IF NOT EXISTS nfl_player_season_pass_idx ON nfl_player_season_stats (season, postseason, pass_yd);
    CREATE INDEX IF NOT EXISTS nfl_player_season_rush_idx ON nfl_player_season_stats (season, postseason, rush_yd);
    CREATE INDEX IF NOT EXISTS nfl_player_season_rec_idx ON nfl_player_season_stats (season, postseason, rec_yd);
    CREATE INDEX IF NOT EXISTS nfl_player_season_sack_idx ON nfl_player_season_stats (season, postseason, sacks);
    CREATE INDEX IF NOT EXISTS nfl_player_season_tkl_idx ON nfl_player_season_stats (season, postseason, tackles);
    CREATE INDEX IF NOT EXISTS nfl_player_season_int_idx ON nfl_player_season_stats (season, postseason, def_int);

    CREATE TABLE IF NOT EXISTS nfl_snapshots (
      kind TEXT NOT NULL,
      scope_key TEXT NOT NULL,
      season INTEGER,
      version TEXT NOT NULL,
      etag TEXT NOT NULL,
      body_gz BLOB NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      last_read_at INTEGER NOT NULL,
      size INTEGER NOT NULL,
      PRIMARY KEY (kind, scope_key)
    );
    CREATE INDEX IF NOT EXISTS nfl_snapshots_last_read_idx ON nfl_snapshots (last_read_at);

    CREATE TABLE IF NOT EXISTS sleeper_week_stats (
      season INTEGER NOT NULL,
      week INTEGER NOT NULL,
      final INTEGER NOT NULL DEFAULT 0,
      fetched_at INTEGER NOT NULL,
      payload_gz BLOB NOT NULL,
      PRIMARY KEY (season, week)
    );

    CREATE TABLE IF NOT EXISTS nfl_backfill_progress (
      job_key TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      cursor TEXT,
      updated_at INTEGER NOT NULL,
      meta_json TEXT
    );
  `);

  function decodeJsonGz(blob) {
    return JSON.parse(gunzipSync(Buffer.from(blob)).toString('utf8'));
  }

  function encodeJsonGz(value) {
    return gzipSync(Buffer.from(JSON.stringify(value), 'utf8'));
  }

  const selectSeasonMeta = db.prepare('SELECT season, phase, status, current_week, version, updated_at FROM nfl_seasons WHERE season = ? AND phase = ?');
  const upsertSeasonMeta = db.prepare(`
    INSERT INTO nfl_seasons (season, phase, status, current_week, version, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(season, phase) DO UPDATE SET
      status = excluded.status,
      current_week = excluded.current_week,
      version = excluded.version,
      updated_at = excluded.updated_at
  `);

  const selectWeek = db.prepare('SELECT season, phase, week, status, game_count, final_count, game_ended_at, fetched_at, verified, etag, payload_gz FROM nfl_weeks WHERE season = ? AND phase = ? AND week = ?');
  const selectSeasonWeeks = db.prepare('SELECT season, phase, week, status, game_count, final_count, game_ended_at, fetched_at, verified, etag, payload_gz FROM nfl_weeks WHERE season = ? AND phase = ? ORDER BY week ASC');
  const upsertWeek = db.prepare(`
    INSERT INTO nfl_weeks (season, phase, week, status, game_count, final_count, game_ended_at, fetched_at, verified, etag, payload_gz)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(season, phase, week) DO UPDATE SET
      status = excluded.status,
      game_count = excluded.game_count,
      final_count = excluded.final_count,
      game_ended_at = excluded.game_ended_at,
      fetched_at = excluded.fetched_at,
      verified = excluded.verified,
      etag = excluded.etag,
      payload_gz = excluded.payload_gz
  `);

  const upsertGame = db.prepare(`
    INSERT INTO nfl_games (game_id, season, phase, week, postseason, kickoff_at, home_team, away_team, home_score, away_score, status, status_state, raw_gz, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(game_id) DO UPDATE SET
      season = excluded.season,
      phase = excluded.phase,
      week = excluded.week,
      postseason = excluded.postseason,
      kickoff_at = excluded.kickoff_at,
      home_team = excluded.home_team,
      away_team = excluded.away_team,
      home_score = excluded.home_score,
      away_score = excluded.away_score,
      status = excluded.status,
      status_state = excluded.status_state,
      raw_gz = excluded.raw_gz,
      updated_at = excluded.updated_at
  `);
  const selectSeasonGamesAll = db.prepare("SELECT raw_gz FROM nfl_games WHERE season = ? AND phase IN ('regular', 'postseason') ORDER BY postseason ASC, week ASC, kickoff_at ASC, game_id ASC");
  const selectSeasonGamesPhase = db.prepare('SELECT raw_gz FROM nfl_games WHERE season = ? AND phase = ? ORDER BY postseason ASC, week ASC, kickoff_at ASC, game_id ASC');

  const selectWeekTeamStats = db.prepare('SELECT season, week, game_count, game_ended_at, fetched_at, verified, payload_gz FROM nfl_week_team_stats WHERE season = ? AND week = ?');
  const selectSeasonWeekTeamStats = db.prepare('SELECT season, week, game_count, game_ended_at, fetched_at, verified, payload_gz FROM nfl_week_team_stats WHERE season = ? ORDER BY week ASC');
  const upsertWeekTeamStats = db.prepare(`
    INSERT INTO nfl_week_team_stats (season, week, game_count, game_ended_at, fetched_at, verified, payload_gz)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(season, week) DO UPDATE SET
      game_count = excluded.game_count,
      game_ended_at = excluded.game_ended_at,
      fetched_at = excluded.fetched_at,
      verified = excluded.verified,
      payload_gz = excluded.payload_gz
  `);

  const upsertTeamSeasonStats = db.prepare(`
    INSERT INTO nfl_team_season_stats (
      season, postseason, team, wins, losses, ties,
      division_wins, division_losses, division_ties,
      conference_wins, conference_losses, conference_ties,
      points_for, points_against, conference, division, team_name, stats_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(season, postseason, team) DO UPDATE SET
      wins = excluded.wins,
      losses = excluded.losses,
      ties = excluded.ties,
      division_wins = excluded.division_wins,
      division_losses = excluded.division_losses,
      division_ties = excluded.division_ties,
      conference_wins = excluded.conference_wins,
      conference_losses = excluded.conference_losses,
      conference_ties = excluded.conference_ties,
      points_for = excluded.points_for,
      points_against = excluded.points_against,
      conference = excluded.conference,
      division = excluded.division,
      team_name = excluded.team_name,
      stats_json = excluded.stats_json,
      updated_at = excluded.updated_at
  `);
  const selectTeamSeasonStats = db.prepare('SELECT * FROM nfl_team_season_stats WHERE season = ? AND postseason = ? ORDER BY wins DESC, losses ASC, team ASC');

  const upsertPlayerSeasonStats = db.prepare(`
    INSERT INTO nfl_player_season_stats (
      season, postseason, bdl_player_id, player_name, name_norm, team, position, position_group,
      college, height, weight, jersey_number, games_played,
      pass_cmp, pass_att, pass_yd, pass_td, pass_int,
      rush_att, rush_yd, rush_td,
      rec, rec_tgt, rec_yd, rec_td,
      tackles, sacks, def_int, fgm, fga, total_points,
      raw_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(season, postseason, bdl_player_id) DO UPDATE SET
      player_name = excluded.player_name,
      name_norm = excluded.name_norm,
      team = excluded.team,
      position = excluded.position,
      position_group = excluded.position_group,
      college = excluded.college,
      height = excluded.height,
      weight = excluded.weight,
      jersey_number = excluded.jersey_number,
      games_played = excluded.games_played,
      pass_cmp = excluded.pass_cmp,
      pass_att = excluded.pass_att,
      pass_yd = excluded.pass_yd,
      pass_td = excluded.pass_td,
      pass_int = excluded.pass_int,
      rush_att = excluded.rush_att,
      rush_yd = excluded.rush_yd,
      rush_td = excluded.rush_td,
      rec = excluded.rec,
      rec_tgt = excluded.rec_tgt,
      rec_yd = excluded.rec_yd,
      rec_td = excluded.rec_td,
      tackles = excluded.tackles,
      sacks = excluded.sacks,
      def_int = excluded.def_int,
      fgm = excluded.fgm,
      fga = excluded.fga,
      total_points = excluded.total_points,
      raw_json = excluded.raw_json,
      updated_at = excluded.updated_at
  `);

  const selectSnapshot = db.prepare('SELECT kind, scope_key, season, version, etag, body_gz, verified, created_at, last_read_at, size FROM nfl_snapshots WHERE kind = ? AND scope_key = ?');
  const touchSnapshot = db.prepare('UPDATE nfl_snapshots SET last_read_at = ? WHERE kind = ? AND scope_key = ?');
  const upsertSnapshot = db.prepare(`
    INSERT INTO nfl_snapshots (kind, scope_key, season, version, etag, body_gz, verified, created_at, last_read_at, size)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(kind, scope_key) DO UPDATE SET
      season = excluded.season,
      version = excluded.version,
      etag = excluded.etag,
      body_gz = excluded.body_gz,
      verified = excluded.verified,
      created_at = excluded.created_at,
      last_read_at = excluded.last_read_at,
      size = excluded.size
  `);
  const deleteSnapshotsBySeasonStmt = db.prepare('DELETE FROM nfl_snapshots WHERE kind = ? AND season = ?');
  const selectSnapshotTotals = db.prepare('SELECT COUNT(*) AS rows, COALESCE(SUM(size), 0) AS bytes FROM nfl_snapshots');
  const selectSnapshotsForEviction = db.prepare('SELECT kind, scope_key, size FROM nfl_snapshots WHERE NOT (kind = ? AND scope_key = ?) ORDER BY verified ASC, last_read_at ASC');
  const deleteSnapshotStmt = db.prepare('DELETE FROM nfl_snapshots WHERE kind = ? AND scope_key = ?');

  const selectSleeperWeek = db.prepare('SELECT season, week, final, fetched_at, payload_gz FROM sleeper_week_stats WHERE season = ? AND week = ?');
  const upsertSleeperWeek = db.prepare(`
    INSERT INTO sleeper_week_stats (season, week, final, fetched_at, payload_gz)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(season, week) DO UPDATE SET
      final = excluded.final,
      fetched_at = excluded.fetched_at,
      payload_gz = excluded.payload_gz
  `);

  const selectBackfillProgress = db.prepare('SELECT * FROM nfl_backfill_progress WHERE job_key = ?');
  const upsertBackfillProgress = db.prepare(`
    INSERT INTO nfl_backfill_progress (job_key, status, cursor, updated_at, meta_json)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(job_key) DO UPDATE SET
      status = excluded.status,
      cursor = excluded.cursor,
      updated_at = excluded.updated_at,
      meta_json = excluded.meta_json
  `);

  function snapshotTotals() {
    const row = selectSnapshotTotals.get();
    return { rows: Number(row.rows), bytes: Number(row.bytes) };
  }

  function enforceSnapshotCap(protectedKind, protectedScope) {
    let { bytes } = snapshotTotals();
    if (bytes <= maxSnapshotBytes) return 0;
    const target = Math.floor(maxSnapshotBytes * EVICTION_TARGET_RATIO);
    let evicted = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      ({ bytes } = snapshotTotals());
      if (bytes > maxSnapshotBytes) {
        for (const row of selectSnapshotsForEviction.all(protectedKind, protectedScope)) {
          if (bytes <= target) break;
          deleteSnapshotStmt.run(row.kind, row.scope_key);
          bytes -= Number(row.size);
          evicted += 1;
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw error;
    }
    return evicted;
  }

  function runTransaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const res = fn();
      db.exec('COMMIT');
      return res;
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw error;
    }
  }

  return {
    getSeasonMeta(season, phase = 'regular') {
      const row = selectSeasonMeta.get(Number(season), String(phase));
      if (!row) return null;
      return {
        season: Number(row.season),
        phase: row.phase,
        status: row.status,
        currentWeek: row.current_week == null ? null : Number(row.current_week),
        version: row.version,
        updatedAt: Number(row.updated_at),
      };
    },

    putSeasonMeta({ season, phase = 'regular', status = 'active', currentWeek = null, version = null } = {}) {
      const t = now();
      upsertSeasonMeta.run(Number(season), String(phase), String(status), currentWeek == null ? null : Number(currentWeek), version, t);
    },

    getWeek(season, phase = 'regular', week) {
      const row = selectWeek.get(Number(season), String(phase), Number(week));
      if (!row) return null;
      let games;
      try {
        games = decodeJsonGz(row.payload_gz);
      } catch {
        return null;
      }
      return {
        season: Number(row.season),
        phase: row.phase,
        week: Number(row.week),
        status: row.status,
        gameCount: Number(row.game_count),
        finalCount: Number(row.final_count),
        gameEndedAt: Number(row.game_ended_at),
        fetchedAt: Number(row.fetched_at),
        verified: Number(row.verified) === 1,
        etag: row.etag,
        games,
      };
    },

    getSeasonWeeks(season, phase = 'regular') {
      const rows = selectSeasonWeeks.all(Number(season), String(phase));
      const out = [];
      for (const row of rows) {
        try {
          out.push({
            season: Number(row.season),
            phase: row.phase,
            week: Number(row.week),
            status: row.status,
            gameCount: Number(row.game_count),
            finalCount: Number(row.final_count),
            gameEndedAt: Number(row.game_ended_at),
            fetchedAt: Number(row.fetched_at),
            verified: Number(row.verified) === 1,
            etag: row.etag,
            games: decodeJsonGz(row.payload_gz),
          });
        } catch {
          // Skip corrupt week rows gracefully.
        }
      }
      return out;
    },

    putWeek({ season, phase = 'regular', week, games = [], status = 'active', finalCount = null, gameEndedAt = 0, verified = false } = {}) {
      const t = now();
      const list = Array.isArray(games) ? games : [];
      const gz = encodeJsonGz(list);
      const etag = computeEtag(gz);
      const computedFinalCount = finalCount ?? list.filter((g) => isFinalGame(g)).length;
      runTransaction(() => {
        upsertWeek.run(
          Number(season),
          String(phase),
          Number(week),
          String(status),
          list.length,
          computedFinalCount,
          Number(gameEndedAt) || 0,
          t,
          verified ? 1 : 0,
          etag,
          gz,
        );
        for (const game of list) {
          if (!game?.id) continue;
          const gameId = Number(game.id);
          if (!Number.isSafeInteger(gameId)) continue;
          const isPost = game.postseason === true ? 1 : 0;
          const rawGz = encodeJsonGz(game);
          upsertGame.run(
            gameId,
            Number(game.season ?? season),
            String(phase),
            Number(game.week ?? week),
            isPost,
            game.date ? String(game.date) : null,
            normalizeGameTeamCode(game.home_team),
            normalizeGameTeamCode(game.visitor_team),
            game.home_team_score == null ? null : Number(game.home_team_score),
            game.visitor_team_score == null ? null : Number(game.visitor_team_score),
            game.status ? String(game.status) : null,
            game.status_state ? String(game.status_state) : null,
            rawGz,
            t,
          );
        }
      });
      return { etag, fetchedAt: t };
    },

    getSeasonGames(season, phase = 'regular') {
      const stmt = phase === 'regular' ? selectSeasonGamesAll : selectSeasonGamesPhase;
      const rows = phase === 'regular'
        ? stmt.all(Number(season))
        : stmt.all(Number(season), String(phase));
      const out = [];
      for (const row of rows) {
        try {
          out.push(decodeJsonGz(row.raw_gz));
        } catch {
          // Skip corrupt game row.
        }
      }
      return out;
    },

    getWeekTeamStats(season, week) {
      const row = selectWeekTeamStats.get(Number(season), Number(week));
      if (!row) return null;
      let rows;
      try {
        rows = decodeJsonGz(row.payload_gz);
      } catch {
        return null;
      }
      return {
        season: Number(row.season),
        week: Number(row.week),
        gameCount: Number(row.game_count),
        gameEndedAt: Number(row.game_ended_at),
        fetchedAt: Number(row.fetched_at),
        verified: Number(row.verified) === 1,
        rows,
      };
    },

    getSeasonWeekTeamStats(season) {
      const rows = selectSeasonWeekTeamStats.all(Number(season));
      const out = [];
      for (const row of rows) {
        try {
          out.push({
            season: Number(row.season),
            week: Number(row.week),
            gameCount: Number(row.game_count),
            gameEndedAt: Number(row.game_ended_at),
            fetchedAt: Number(row.fetched_at),
            verified: Number(row.verified) === 1,
            rows: decodeJsonGz(row.payload_gz),
          });
        } catch {
          // Skip corrupt row.
        }
      }
      return out;
    },

    putWeekTeamStats({ season, week, rows = [], gameCount = 0, gameEndedAt = 0, verified = false } = {}) {
      const t = now();
      const gz = encodeJsonGz(Array.isArray(rows) ? rows : []);
      upsertWeekTeamStats.run(
        Number(season),
        Number(week),
        Number(gameCount) || 0,
        Number(gameEndedAt) || 0,
        t,
        verified ? 1 : 0,
        gz,
      );
    },

    putTeamSeasonStats(season, rows = [], { postseason = false } = {}) {
      const t = now();
      const postFlag = postseason ? 1 : 0;
      const list = Array.isArray(rows) ? rows : [];
      runTransaction(() => {
        for (const row of list) {
          const team = normalizeGameTeamCode(row?.team ?? row?.abbreviation ?? row);
          if (!team) continue;
          const divRec = parseRecordTriplet(row?.division_record);
          const confRec = parseRecordTriplet(row?.conference_record);
          const conf = String(row?.team?.conference ?? row?.conference ?? '').trim().toUpperCase();
          const div = normalizeDivisionName(conf, row?.team?.division ?? row?.division);
          const teamName = row?.team?.full_name ?? row?.team?.name ?? row?.team_name ?? team;
          upsertTeamSeasonStats.run(
            Number(season),
            postFlag,
            team,
            asInt(row?.wins),
            asInt(row?.losses),
            asInt(row?.ties),
            asInt(row?.division_wins, divRec.w),
            asInt(row?.division_losses, divRec.l),
            asInt(row?.division_ties, divRec.t),
            asInt(row?.conference_wins, confRec.w),
            asInt(row?.conference_losses, confRec.l),
            asInt(row?.conference_ties, confRec.t),
            asInt(row?.points_for),
            asInt(row?.points_against),
            conf,
            div,
            String(teamName),
            JSON.stringify(row),
            t,
          );
        }
      });
    },

    getTeamSeasonStats(season, { postseason = false } = {}) {
      const rows = selectTeamSeasonStats.all(Number(season), postseason ? 1 : 0);
      return rows.map((row) => {
        let extra = null;
        if (row.stats_json) {
          try { extra = JSON.parse(row.stats_json); } catch { extra = null; }
        }
        return {
          season: Number(row.season),
          postseason: Number(row.postseason) === 1,
          team: row.team,
          wins: Number(row.wins),
          losses: Number(row.losses),
          ties: Number(row.ties),
          divisionWins: Number(row.division_wins),
          divisionLosses: Number(row.division_losses),
          divisionTies: Number(row.division_ties),
          conferenceWins: Number(row.conference_wins),
          conferenceLosses: Number(row.conference_losses),
          conferenceTies: Number(row.conference_ties),
          pointsFor: Number(row.points_for),
          pointsAgainst: Number(row.points_against),
          conference: row.conference ?? '',
          division: row.division ?? '',
          teamName: row.team_name ?? row.team,
          extra,
        };
      });
    },

    putPlayerSeasonStats(season, rows = [], { postseason = false } = {}) {
      const t = now();
      const postFlag = postseason ? 1 : 0;
      const list = Array.isArray(rows) ? rows : [];
      runTransaction(() => {
        for (const row of list) {
          const player = row?.player;
          const bdlId = Number(player?.id ?? row?.player_id);
          if (!Number.isSafeInteger(bdlId) || bdlId <= 0) continue;
          const fullName = [player?.first_name, player?.last_name].filter(Boolean).join(' ').trim()
            || String(player?.full_name ?? '').trim();
          if (!fullName) continue;
          const pos = String(player?.position_abbreviation ?? player?.position ?? '').trim().toUpperCase();
          const team = normalizeGameTeamCode(row?.team ?? player?.team);
          const tackles = asNum(row?.total_tackles) || (asNum(row?.solo_tackles) + asNum(row?.assist_tackles));
          upsertPlayerSeasonStats.run(
            Number(season),
            postFlag,
            bdlId,
            fullName,
            normalizePlayerLookupName(fullName),
            team || null,
            pos || null,
            pos ? positionGroup(pos) : null,
            player?.college ? String(player.college) : null,
            player?.height ? String(player.height) : null,
            player?.weight ? String(player.weight) : null,
            player?.jersey_number == null ? null : String(player.jersey_number),
            asInt(row?.games_played),
            asInt(row?.passing_completions),
            asInt(row?.passing_attempts),
            asInt(row?.passing_yards),
            asInt(row?.passing_touchdowns),
            asInt(row?.passing_interceptions),
            asInt(row?.rushing_attempts),
            asInt(row?.rushing_yards),
            asInt(row?.rushing_touchdowns),
            asInt(row?.receptions),
            asInt(row?.receiving_targets),
            asInt(row?.receiving_yards),
            asInt(row?.receiving_touchdowns),
            tackles,
            asNum(row?.defensive_sacks),
            asInt(row?.defensive_interceptions),
            asInt(row?.field_goals_made),
            asInt(row?.field_goal_attempts),
            asNum(row?.total_points),
            JSON.stringify(row),
            t,
          );
        }
      });
    },

    searchHistoricalPlayers({ query = '', season = null, team = null, position = null, limit = 8 } = {}) {
      const norm = normalizePlayerLookupName(query);
      const terms = norm.split(' ').filter(Boolean);
      const where = ['postseason = 0'];
      const args = [];
      if (season != null) {
        where.push('season = ?');
        args.push(Number(season));
      }
      if (team) {
        where.push('team = ?');
        args.push(getTeamAbbr(team));
      }
      if (position) {
        where.push('(position = ? OR position_group = ?)');
        const pos = String(position).trim().toUpperCase();
        args.push(pos, positionGroup(pos));
      }
      for (const term of terms) {
        where.push('name_norm LIKE ?');
        args.push(`%${term}%`);
      }
      if (!terms.length && !team && !position && season == null) return [];

      const sql = `
        SELECT
          bdl_player_id,
          MAX(player_name) AS player_name,
          MAX(name_norm) AS name_norm,
          MIN(season) AS first_season,
          MAX(season) AS last_season,
          COUNT(DISTINCT season) AS season_count,
          GROUP_CONCAT(DISTINCT team) AS teams_csv,
          MAX(position) AS position,
          MAX(position_group) AS position_group,
          MAX(jersey_number) AS jersey_number,
          MAX(height) AS height,
          MAX(weight) AS weight,
          MAX(college) AS college,
          SUM(pass_yd) AS total_pass_yd,
          SUM(rush_yd) AS total_rush_yd,
          SUM(rec_yd) AS total_rec_yd,
          SUM(tackles) AS total_tackles,
          SUM(sacks) AS total_sacks,
          SUM(games_played) AS total_games
        FROM nfl_player_season_stats
        WHERE ${where.join(' AND ')}
        GROUP BY bdl_player_id
        ORDER BY
          CASE WHEN ? != '' AND name_norm = ? THEN 0 WHEN ? != '' AND name_norm LIKE ? THEN 1 ELSE 2 END ASC,
          total_games DESC,
          last_season DESC
        LIMIT ?
      `;
      const exactNorm = norm;
      const prefixNorm = norm ? `${norm}%` : '';
      const rows = db.prepare(sql).all(...args, exactNorm, exactNorm, exactNorm, prefixNorm, Number(limit) || 8);
      return rows.map((row) => ({
        bdlPlayerId: Number(row.bdl_player_id),
        name: row.player_name,
        firstSeason: Number(row.first_season),
        lastSeason: Number(row.last_season),
        seasonCount: Number(row.season_count),
        teams: String(row.teams_csv ?? '').split(',').filter(Boolean),
        position: row.position ?? '',
        positionGroup: row.position_group ?? '',
        jerseyNumber: row.jersey_number ?? '',
        height: row.height ?? null,
        weight: row.weight ?? null,
        college: row.college ?? null,
        careerPassYd: Number(row.total_pass_yd),
        careerRushYd: Number(row.total_rush_yd),
        careerRecYd: Number(row.total_rec_yd),
        careerTackles: Number(row.total_tackles),
        careerSacks: Number(row.total_sacks),
        gamesPlayed: Number(row.total_games),
      }));
    },

    queryHistoricalLeaders({
      season,
      stat = 'pass_yd',
      positions = [],
      teamIds = [],
      direction = 'desc',
      limit = 5,
    } = {}) {
      const parsedSeason = Number(season);
      const spec = resolveLeaderStatSpec(stat, positions);
      const col = spec.col;
      const allowedGroups = STAT_ALLOWED_GROUPS[spec.key] ?? null;
      const orderDir = direction === 'asc' ? 'ASC' : 'DESC';

      // Always rank across the full NFL field for the season BEFORE applying
      // position or team filters so carried ranks reflect the true league rank.
      const allRows = db.prepare(`
        SELECT bdl_player_id, player_name, team, position, position_group, games_played, ${col} AS stat_value
        FROM nfl_player_season_stats
        WHERE season = ? AND postseason = 0 AND ${col} > 0
        ORDER BY ${col} ${orderDir}, games_played DESC, player_name ASC
      `).all(parsedSeason);

      const eligible = allowedGroups
        ? allRows.filter((row) => allowedGroups.has(String(row.position_group ?? '')))
        : allRows;
      if (!eligible.length) return { spec, rows: [], totalRanked: 0 };

      let lastValue = null;
      let lastRank = 0;
      const ranked = eligible.map((row, index) => {
        const value = Number(row.stat_value);
        const rank = index > 0 && value === lastValue ? lastRank : index + 1;
        lastValue = value;
        lastRank = rank;
        return {
          rank,
          bdlPlayerId: Number(row.bdl_player_id),
          name: row.player_name,
          team: row.team ?? '',
          position: row.position ?? '',
          positionGroup: row.position_group ?? '',
          gamesPlayed: Number(row.games_played),
          value,
        };
      });

      const normalizedPositions = (positions ?? []).map((p) => String(p).trim().toUpperCase()).filter(Boolean);
      const normalizedTeams = new Set((teamIds ?? []).map((t) => getTeamAbbr(t)).filter(Boolean));
      let filtered = ranked;
      if (normalizedPositions.length > 0) {
        filtered = filtered.filter((row) => (
          normalizedPositions.includes(row.position) || normalizedPositions.includes(row.positionGroup)
        ));
      }
      if (normalizedTeams.size > 0) {
        filtered = filtered.filter((row) => normalizedTeams.has(getTeamAbbr(row.team)));
      }
      return {
        spec,
        totalRanked: ranked.length,
        rows: filtered.slice(0, Number(limit) || 5),
      };
    },

    getHistoricalPlayer(bdlPlayerId) {
      const id = Number(bdlPlayerId);
      if (!Number.isSafeInteger(id) || id <= 0) return null;
      const rows = db.prepare(`
        SELECT *
        FROM nfl_player_season_stats
        WHERE bdl_player_id = ?
        ORDER BY season DESC, postseason ASC
      `).all(id);
      if (!rows.length) return null;

      const latest = rows[0];
      const regularSeasons = [];
      const postseasonSeasons = [];
      const teams = [];
      const seenTeams = new Set();

      const career = {
        gamesPlayed: 0,
        passCmp: 0,
        passAtt: 0,
        passYd: 0,
        passTd: 0,
        passInt: 0,
        rushAtt: 0,
        rushYd: 0,
        rushTd: 0,
        rec: 0,
        recTgt: 0,
        recYd: 0,
        recTd: 0,
        tackles: 0,
        sacks: 0,
        defInt: 0,
        fgm: 0,
        fga: 0,
        totalPoints: 0,
      };

      for (const row of rows) {
        let raw = null;
        try { raw = JSON.parse(row.raw_json); } catch { raw = null; }
        const seasonEntry = {
          season: Number(row.season),
          postseason: Number(row.postseason) === 1,
          team: row.team ?? '',
          position: row.position ?? '',
          gamesPlayed: Number(row.games_played),
          passCmp: Number(row.pass_cmp),
          passAtt: Number(row.pass_att),
          passYd: Number(row.pass_yd),
          passTd: Number(row.pass_td),
          passInt: Number(row.pass_int),
          rushAtt: Number(row.rush_att),
          rushYd: Number(row.rush_yd),
          rushTd: Number(row.rush_td),
          rec: Number(row.rec),
          recTgt: Number(row.rec_tgt),
          recYd: Number(row.rec_yd),
          recTd: Number(row.rec_td),
          tackles: Number(row.tackles),
          sacks: Number(row.sacks),
          defInt: Number(row.def_int),
          fgm: Number(row.fgm),
          fga: Number(row.fga),
          totalPoints: Number(row.total_points),
          raw,
        };
        if (seasonEntry.team && !seenTeams.has(seasonEntry.team)) {
          seenTeams.add(seasonEntry.team);
          teams.push(seasonEntry.team);
        }
        if (seasonEntry.postseason) {
          postseasonSeasons.push(seasonEntry);
        } else {
          regularSeasons.push(seasonEntry);
          career.gamesPlayed += seasonEntry.gamesPlayed;
          career.passCmp += seasonEntry.passCmp;
          career.passAtt += seasonEntry.passAtt;
          career.passYd += seasonEntry.passYd;
          career.passTd += seasonEntry.passTd;
          career.passInt += seasonEntry.passInt;
          career.rushAtt += seasonEntry.rushAtt;
          career.rushYd += seasonEntry.rushYd;
          career.rushTd += seasonEntry.rushTd;
          career.rec += seasonEntry.rec;
          career.recTgt += seasonEntry.recTgt;
          career.recYd += seasonEntry.recYd;
          career.recTd += seasonEntry.recTd;
          career.tackles += seasonEntry.tackles;
          career.sacks += seasonEntry.sacks;
          career.defInt += seasonEntry.defInt;
          career.fgm += seasonEntry.fgm;
          career.fga += seasonEntry.fga;
          career.totalPoints += seasonEntry.totalPoints;
        }
      }

      const regularYears = regularSeasons.map((s) => s.season);
      const firstSeason = regularYears.length ? Math.min(...regularYears) : Number(latest.season);
      const lastSeason = regularYears.length ? Math.max(...regularYears) : Number(latest.season);

      return {
        bdlPlayerId: id,
        name: latest.player_name,
        position: latest.position ?? '',
        positionGroup: latest.position_group ?? '',
        team: latest.team ?? '',
        teams,
        jerseyNumber: latest.jersey_number ?? '',
        height: latest.height ?? null,
        weight: latest.weight ?? null,
        college: latest.college ?? null,
        firstSeason,
        lastSeason,
        career,
        seasons: regularSeasons,
        postseasonSeasons,
      };
    },

    listAvailableSeasons() {
      const seasonRows = db.prepare(`
        SELECT season, status, version FROM nfl_seasons WHERE phase = 'regular'
      `).all();
      const weekRows = db.prepare(`
        SELECT season, COUNT(*) AS weeks FROM nfl_weeks WHERE phase = 'regular' GROUP BY season
      `).all();
      const standingRows = db.prepare(`
        SELECT season, COUNT(*) AS teams FROM nfl_team_season_stats WHERE postseason = 0 GROUP BY season
      `).all();
      const playerRows = db.prepare(`
        SELECT season, COUNT(*) AS players FROM nfl_player_season_stats WHERE postseason = 0 GROUP BY season
      `).all();
      const teamStatRows = db.prepare(`
        SELECT season, COUNT(*) AS weeks FROM nfl_week_team_stats GROUP BY season
      `).all();
      const progressRows = db.prepare(`
        SELECT job_key, status FROM nfl_backfill_progress
      `).all();

      const bySeason = new Map();
      const ensure = (s) => {
        const year = Number(s);
        if (!bySeason.has(year)) {
          bySeason.set(year, {
            season: year,
            hasGames: false,
            hasStandings: false,
            hasPlayerStats: false,
            hasTeamStats: false,
            hasPbp: year >= 2022,
            sealed: false,
          });
        }
        return bySeason.get(year);
      };

      for (const r of seasonRows) {
        const entry = ensure(r.season);
        entry.sealed = r.status === 'sealed';
      }
      for (const r of weekRows) {
        if (Number(r.weeks) > 0) ensure(r.season).hasGames = true;
      }
      for (const r of standingRows) {
        if (Number(r.teams) > 0) ensure(r.season).hasStandings = true;
      }
      for (const r of playerRows) {
        if (Number(r.players) > 0) ensure(r.season).hasPlayerStats = true;
      }
      for (const r of teamStatRows) {
        if (Number(r.weeks) > 0) ensure(r.season).hasTeamStats = true;
      }
      for (const r of progressRows) {
        const pbpMatch = /^season-pbp:(\d{4})$/.exec(String(r.job_key));
        if (pbpMatch && r.status === 'done') {
          ensure(Number(pbpMatch[1])).hasPbp = true;
        }
      }

      return [...bySeason.values()].sort((a, b) => b.season - a.season);
    },

    getSnapshot(kind, scopeKey) {
      const row = selectSnapshot.get(String(kind), String(scopeKey));
      if (!row) return null;
      const t = now();
      if (t - Number(row.last_read_at) > READ_TOUCH_INTERVAL_MS) {
        touchSnapshot.run(t, row.kind, row.scope_key);
      }
      return {
        kind: row.kind,
        scopeKey: row.scope_key,
        season: row.season == null ? null : Number(row.season),
        version: row.version,
        etag: row.etag,
        bodyGz: Buffer.from(row.body_gz),
        verified: Number(row.verified) === 1,
        createdAt: Number(row.created_at),
        size: Number(row.size),
      };
    },

    putSnapshot(kind, scopeKey, { season = null, version = '1', etag = null, payload = null, gzipBody = null, verified = false } = {}) {
      const bodyGz = gzipBody ?? encodeJsonGz(payload);
      const resolvedEtag = etag ?? computeEtag(bodyGz);
      const t = now();
      upsertSnapshot.run(
        String(kind),
        String(scopeKey),
        season == null ? null : Number(season),
        String(version),
        String(resolvedEtag),
        bodyGz,
        verified ? 1 : 0,
        t,
        t,
        bodyGz.length,
      );
      const evicted = enforceSnapshotCap(String(kind), String(scopeKey));
      return { etag: resolvedEtag, bodyGz, size: bodyGz.length, evicted };
    },

    deleteSnapshotsBySeason(kind, season) {
      deleteSnapshotsBySeasonStmt.run(String(kind), Number(season));
    },

    getSleeperWeek(season, week) {
      const row = selectSleeperWeek.get(Number(season), Number(week));
      if (!row) return null;
      let rows;
      try {
        rows = decodeJsonGz(row.payload_gz);
      } catch {
        return null;
      }
      return {
        season: Number(row.season),
        week: Number(row.week),
        final: Number(row.final) === 1,
        fetchedAt: Number(row.fetched_at),
        rows,
      };
    },

    putSleeperWeek(season, week, rows = [], { final = false } = {}) {
      const t = now();
      const gz = encodeJsonGz(Array.isArray(rows) ? rows : []);
      upsertSleeperWeek.run(Number(season), Number(week), final ? 1 : 0, t, gz);
    },

    getBackfillProgress(jobKey) {
      const row = selectBackfillProgress.get(String(jobKey));
      if (!row) return null;
      let meta = null;
      if (row.meta_json) {
        try { meta = JSON.parse(row.meta_json); } catch { meta = null; }
      }
      return {
        jobKey: row.job_key,
        status: row.status,
        cursor: row.cursor ?? null,
        updatedAt: Number(row.updated_at),
        meta,
      };
    },

    setBackfillProgress(jobKey, { status = 'pending', cursor = null, meta = null } = {}) {
      const t = now();
      upsertBackfillProgress.run(
        String(jobKey),
        String(status),
        cursor == null ? null : String(cursor),
        t,
        meta == null ? null : JSON.stringify(meta),
      );
    },

    getStats() {
      const totals = snapshotTotals();
      const games = db.prepare('SELECT COUNT(*) AS count FROM nfl_games').get();
      const players = db.prepare('SELECT COUNT(*) AS count FROM nfl_player_season_stats').get();
      const weeks = db.prepare('SELECT COUNT(*) AS count FROM nfl_weeks').get();
      return {
        snapshots: { ...totals, maxBytes: maxSnapshotBytes },
        games: Number(games.count),
        weeks: Number(weeks.count),
        playerSeasonRows: Number(players.count),
      };
    },

    close() {
      db.close();
    },
  };
}
