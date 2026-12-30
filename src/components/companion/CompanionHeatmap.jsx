import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FunnelSimpleIcon } from '@phosphor-icons/react/FunnelSimple';
import { useSleeperBase, useSleeperStatsEnhancing } from '../../context/SleeperContext';
import { useTheme } from '../../context/ThemeContext';
import { getStatisticsScoresEspnWeek } from '../../api/statisticsScoresApi.js';
import { calcPoints, DEFAULT_SCORING } from '../../utils/scoringEngine';
import { buildFantasyScoringBreakdown } from '../../utils/fantasyBreakdownRows.js';
import { buildFilteredHeatmapMatchupTables, buildHeatmapMatchupRatings, getCachedOffenseAllowedTable, getHeatmapCompletedGameWeeks, getHeatmapLatestCompletedWeek, getHeatmapOffenseStatValue, getHeatmapPlayerActivity, getHeatmapPlayerActivityColumns, getHeatmapPlayerGameTeam, getHeatmapPastByeWeeks, isHeatmapInactiveWeek, resolveHeatmapOffenseStatMode, sortHeatmapRowsByMatchupRank } from '../../utils/fantasyHeatmapData.js';
import { usePlayInsights } from '../../hooks/usePlayInsights.js';
import { RECEIVER_ROLE_LABELS, playersInReceiverRole } from '../../utils/playTypes/receiverRole.js';
import { adjustedDefenseFor, describeDefenseRank, formatAdjusted } from '../../utils/playTypes/playProfile.js';
import { getFantasyLeagueMaxWeek } from '../../utils/fantasySeasonWeeks.js';
import { normalizeEspnScoreboardEvent, NFL_SEASON_PHASES } from '../../utils/espnNflScoreboard.js';
import { resolveFantasyLiveAvailability } from '../../utils/fantasyLiveAvailability.js';
import { isFinalScheduleGame } from '../../utils/statisticsSchedule.js';
import { buildPlayerFormRows } from '../../utils/playerDefensePerformance.js';
import { resolveStatisticsPlayerMetaFromSleeperId } from '../../utils/playerDrilldown.js';
import { getPlayerAvailabilityStatus, isPlayerRuledOut } from '../../utils/playerAvailabilityStatus.js';
import { isWaiverEligiblePlayerRecord } from '../../utils/playerEligibility.js';
import { STADIUMS } from '../../data/stadiums';
import { getBundledNflTeamLogoUrl } from '../../utils/companionAssetVisuals.js';
import { TEAM_COLORS, TEAM_NAMES, getTeamPalette } from '../../data/teamColors';
import { NFL_ODDS } from '../../data/odds';
import useMediaQuery from '../../hooks/useMediaQuery';
import { getLeaguePositionFilters, getPositionFilterLabel, normalizeLeaguePlayerPosition } from '../../utils/leaguePositions';
import CompanionPlayerPreviewSheet from './CompanionPlayerPreviewSheet';
import { CompanionSelectorButton } from './CompanionSelectorControls.jsx';
import CompanionPlayerRow from './CompanionPlayerRow.jsx';
import HeatmapPlayerResults from './HeatmapPlayerResults.jsx';
import { HeatmapBlockingGame, HeatmapLineDetails } from './HeatmapBlocking.jsx';
import { useOffensiveLineWeeks } from '../../hooks/useOffensiveLine.js';
import { LINE_HEATMAP_STATS, lineGameRate } from '../../utils/teamSeason/offensiveLineModel.js';
import Modal from '../Modal.jsx';
import SeasonHintBanner from '../ui/SeasonHintBanner';
import LoadingSwap, { SkeletonRows } from '../ui/LoadingSwap.jsx';

// ── Constants ─────────────────────────────────────────────────────────────────

const OFF_POSITIONS = ['ALL', 'QB', 'RB', 'WR', 'TE', 'K'];
const DEF_POSITIONS = ['ALL', 'DEF', 'DL', 'LB', 'DB'];
const ALL_TEAMS = Object.keys(STADIUMS).sort();
const TEAM_CELL_PAD_X = 10;
const TEAM_CELL_PAD_Y = 5;
const TEAM_LOGO_SIZE = 18;
const TEAM_CELL_GAP = 6;
const TEAM_PRIMARY_LINE_HEIGHT = 13;
const TEAM_META_LINE_HEIGHT = 11;
const HEATMAP_METRIC_PAD_X = 2;
const HEATMAP_CELL_HEIGHT = 40; // fixed row height: accommodates 2-line content + 10px vertical padding
const HEATMAP_METRIC_PRIMARY_SAMPLES = ['99-99', '999.9', '+10.5', '-10.5', 'PU'];
const HEATMAP_METRIC_SECONDARY_SAMPLES = ['O/U 70.5', 'WAS', 'JAX'];
const HEATMAP_METRIC_HEADER_SAMPLES = ['Wk 18', 'AVG'];
const MOBILE_SHEET_QUERY = '(max-width: 1023px)';
const HEATMAP_LIVE_POLL_MS = 60_000;
const EMPTY_HEATMAP_LIVE_TEAMS = new Set();
const UNAVAILABLE_ROSTER_STATUSES = new Set([
  'Injured Reserve', 'PUP', 'Suspended', 'NFI', 'Out', 'Doubtful', 'Inactive', 'Exempt', 'Reserve',
]);
const MATCHUP_STAT_WINDOWS = [
  { id: 'season', label: 'Season', description: 'Use completed games this season.' },
  { id: 'recent', label: 'Last 4', description: 'Use the last four completed games, or fewer early in the season.' },
];

function getHeatmapMetricColWidth() {
  if (typeof document === 'undefined') return 44;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return 44;

  let max = 0;

  context.font = '600 10px Figtree, sans-serif';
  for (const sample of HEATMAP_METRIC_HEADER_SAMPLES) {
    max = Math.max(max, context.measureText(sample).width);
  }

  context.font = '700 11px Figtree, sans-serif';
  for (const sample of HEATMAP_METRIC_PRIMARY_SAMPLES) {
    max = Math.max(max, context.measureText(sample).width);
  }

  context.font = '400 8px Figtree, sans-serif';
  for (const sample of HEATMAP_METRIC_SECONDARY_SAMPLES) {
    max = Math.max(max, context.measureText(sample).width);
  }

  return Math.max(HEATMAP_CELL_HEIGHT, Math.ceil(max + HEATMAP_METRIC_PAD_X * 2));
}

const normDefPos = (pos) => {
  const normalized = normalizeLeaguePlayerPosition(pos);
  if (normalized === 'DEF') return 'DEF';
  return ['DL', 'LB', 'DB'].includes(normalized) ? normalized : null;
};

function filterHeatmapPositions(positionOrder, leaguePositions) {
  const availableSet = new Set(leaguePositions);
  const concretePositions = positionOrder.filter(position => position !== 'ALL' && availableSet.has(position));
  if (concretePositions.length <= 1) return concretePositions;
  return ['ALL', ...concretePositions];
}

const HEATMAP_DEFENSE_TABLE_CACHE = new WeakMap();
const SHARED_GAME_STAT_MODES = new Set(['game_score', 'vegas_odds']);
const POSITIONLESS_GAME_STAT_MODES = new Set(['game_score', 'vegas_odds']);
const BLOCKING_MIN_SEASON = 2022; // see server/offensiveLineHandlers.js
const HEATMAP_FILTER_LABEL_WIDTH = 62;
const MOBILE_FILTER_LABEL_WIDTH = HEATMAP_FILTER_LABEL_WIDTH;

const STAT_MODES = [
  { id: 'pts',        label: 'Fantasy Pts Scored' },
  { id: 'pts_allowed', label: 'Fantasy Pts Allowed' },
  { id: 'pass_sack',  label: 'Sacks Taken', statKey: 'pass_sack', positions: ['QB'], valueLabel: 'sacks', lowerIsBetter: true },
  { id: 'pass_int',   label: 'INTs Thrown', statKey: 'pass_int', positions: ['QB'], valueLabel: 'INTs', lowerIsBetter: true },
  { id: 'rec_yd',     label: 'Rec Yds', statKey: 'rec_yd', scoringKeys: ['rec_yd'], valueLabel: 'yds' },
  { id: 'rush_yd',    label: 'Rush Yds', statKey: 'rush_yd', scoringKeys: ['rush_yd'], valueLabel: 'yds' },
  { id: 'pass_td',    label: 'Pass TD', statKey: 'pass_td', positions: ['QB'], scoringKeys: ['pass_td'], valueLabel: 'TDs' },
  { id: 'rec_td',     label: 'Rec TD', statKey: 'rec_td', positions: ['RB', 'WR', 'TE'], includeAll: true, scoringKeys: ['rec_td'], valueLabel: 'TDs' },
  { id: 'rush_td',    label: 'Rush TD', statKey: 'rush_td', positions: ['QB', 'RB', 'WR', 'TE'], includeAll: true, scoringKeys: ['rush_td'], valueLabel: 'TDs' },
  // A QB's total includes their passing TDs; the ALL view leaves passing out so each
  // TD pass is counted once, as the receiver's Rec TD (see resolveHeatmapOffenseStatMode).
  { id: 'total_td',   label: 'Total TD', statKey: 'total_td', positions: ['QB', 'RB', 'WR', 'TE'], includeAll: true, scoringKeys: ['pass_td', 'rush_td', 'rec_td'], valueLabel: 'TDs' },
  // Offensive line stats for the whole team, from /api/statistics/teams/offensive-line/weeks.
  { id: 'ol_qb_hit',  label: 'QB Hit %', lowerIsBetter: true, minSeason: BLOCKING_MIN_SEASON },
  { id: 'ol_before_contact', label: 'Yds Before Contact', minSeason: BLOCKING_MIN_SEASON },
  { id: 'game_score', label: 'Score' },
  { id: 'vegas_odds', label: 'Spread' },
];

// Use the most recent season available in the bundled odds data.
// Re-run scripts/extract_odds.py after each season to add new data.
const ODDS_SEASON = Object.keys(NFL_ODDS).length
  ? Math.max(...Object.keys(NFL_ODDS).map(Number))
  : null;

const DEF_STAT_MODES = [
  { id: 'pts',          label: 'Fantasy Pts Scored', statKey: null },
  { id: 'pts_allowed',  label: 'Fantasy Pts Allowed', statKey: null },
  { id: 'sack',         label: 'DST Sacks',   statKey: 'sack', positions: ['DEF'], scoringKeys: ['sack'] },
  { id: 'int',          label: 'DST INT',     statKey: 'int', positions: ['DEF'], scoringKeys: ['int'] },
  { id: 'def_td',       label: 'DST TD',      statKey: 'def_td', positions: ['DEF'], scoringKeys: ['def_td'] },
  { id: 'safe',         label: 'DST Safety',  statKey: 'safe', positions: ['DEF'], scoringKeys: ['safe'] },
  { id: 'tkl_loss',     label: 'DST TFL',     statKey: 'tkl_loss', positions: ['DEF'], scoringKeys: ['tkl_loss'] },
  { id: 'qb_hit',       label: 'DST QB Hit',  statKey: 'qb_hit', positions: ['DEF'], scoringKeys: ['qb_hit'] },
  { id: 'idp_sack',     label: 'Sacks',       statKey: 'idp_sack', positions: ['DL', 'LB', 'DB'], scoringKeys: ['idp_sack'] },
  { id: 'idp_int',      label: 'INT',         statKey: 'idp_int', positions: ['DL', 'LB', 'DB'], scoringKeys: ['idp_int'] },
  { id: 'idp_ff',       label: 'FF',          statKey: 'idp_ff', positions: ['DL', 'LB', 'DB'], scoringKeys: ['idp_ff'] },
  { id: 'idp_tkl_loss', label: 'TFL',         statKey: 'idp_tkl_loss', positions: ['DL', 'LB', 'DB'], scoringKeys: ['idp_tkl_loss'] },
  { id: 'idp_pd',       label: 'Pass Def',    statKey: 'idp_pd', aliases: ['idp_pass_def'], positions: ['DL', 'LB', 'DB'], scoringKeys: ['idp_pd'] },
  { id: 'idp_qbhit',    label: 'QB Hit',      statKey: 'idp_qbhit', aliases: ['idp_qb_hit'], positions: ['DL', 'LB', 'DB'], scoringKeys: ['idp_qbhit'] },
  { id: 'idp_def_td',   label: 'TD',          statKey: 'idp_def_td', positions: ['DL', 'LB', 'DB'], scoringKeys: ['idp_def_td'] },
];

const FUTURE_STAT_AVERAGE_LABELS = {
  pass_sack: 'Sacks/G',
  pass_int: 'INT/G',
  rec_yd: 'Yds/G',
  rush_yd: 'Yds/G',
  pass_td: 'TD/G',
  rec_td: 'TD/G',
  rush_td: 'TD/G',
  total_td: 'TD/G',
  sack: 'Sacks/G',
  int: 'INT/G',
  def_td: 'TD/G',
  safe: 'Safeties/G',
  tkl_loss: 'TFL/G',
  qb_hit: 'QB Hit/G',
  idp_sack: 'Sacks/G',
  idp_int: 'INT/G',
  idp_ff: 'FF/G',
  idp_tkl_loss: 'TFL/G',
  idp_pd: 'Pass Def/G',
  idp_qbhit: 'QB Hit/G',
  idp_def_td: 'TD/G',
};

const DEF_STAT_FILTERS = [
  DEF_STAT_MODES[0],
  DEF_STAT_MODES[1],
  STAT_MODES.find(mode => mode.id === 'game_score'),
  STAT_MODES.find(mode => mode.id === 'vegas_odds'),
  ...DEF_STAT_MODES.slice(2),
].filter(Boolean);

function modeHasScoringValue(mode, scoringSettings) {
  if (!mode?.scoringKeys) return true;
  const settings = { ...DEFAULT_SCORING, ...scoringSettings };
  return mode.scoringKeys.some(key => Number(settings[key] ?? 0) !== 0);
}

function modeMatchesPositions(mode, positions) {
  if (!mode?.positions) return true;
  const positionSet = new Set(positions);
  return mode.positions.some(position => positionSet.has(position));
}

function modeMatchesOffensePosition(mode, position) {
  if (!mode?.positions) return true;
  if (position === 'ALL') return mode.includeAll === true;
  return mode.positions.includes(position);
}

function getAvailableOffenseStatModes(scoringSettings, position, season) {
  return STAT_MODES.filter(mode => (
    !(Number(season) < mode.minSeason)
    && modeHasScoringValue(mode, scoringSettings)
    && modeMatchesOffensePosition(mode, position)
  ));
}

function getAvailableDefenseStatModes(scoringSettings, defensePositions) {
  return DEF_STAT_FILTERS.filter(mode => (
    modeHasScoringValue(mode, scoringSettings)
    && modeMatchesPositions(mode, defensePositions)
  ));
}

function getModeStatValue(wEntry, mode) {
  if (!mode?.statKey) return null;
  const direct = wEntry[mode.statKey];
  if (direct != null) return direct;
  for (const alias of (mode.aliases ?? [])) {
    const aliased = wEntry[alias];
    if (aliased != null) return aliased;
  }
  return 0;
}

function getCachedDefenseScoredTable(weeklyStats, players, scheduleMap, activeScoringSettings, defStatMode, includeNonPositiveWeek = null) {
  let byPlayers = HEATMAP_DEFENSE_TABLE_CACHE.get(weeklyStats);
  if (!byPlayers) {
    byPlayers = new WeakMap();
    HEATMAP_DEFENSE_TABLE_CACHE.set(weeklyStats, byPlayers);
  }

  let bySchedule = byPlayers.get(players);
  if (!bySchedule) {
    bySchedule = new WeakMap();
    byPlayers.set(players, bySchedule);
  }

  let byScoring = bySchedule.get(scheduleMap);
  if (!byScoring) {
    byScoring = new WeakMap();
    bySchedule.set(scheduleMap, byScoring);
  }

  let byMode = byScoring.get(activeScoringSettings);
  if (!byMode) {
    byMode = new Map();
    byScoring.set(activeScoringSettings, byMode);
  }

  const cacheKey = JSON.stringify([defStatMode, includeNonPositiveWeek]);
  if (byMode.has(cacheKey)) return byMode.get(cacheKey);

  const defMode = DEF_STAT_MODES.find(m => m.id === defStatMode);
  const getValue = defMode?.statKey
    ? (wEntry) => getModeStatValue(wEntry, defMode)
    : (wEntry, pos) => calcPoints(wEntry, activeScoringSettings, pos);
  const table = {};
  for (const [playerId, playerWeeks] of Object.entries(weeklyStats)) {
    const player = players[playerId];
    if (!player) continue;
    const normalizedPosition = normDefPos(player.position);
    if (!normalizedPosition) continue;
    if (defMode?.positions && !defMode.positions.includes(normalizedPosition)) continue;
    for (const wEntry of playerWeeks) {
      const val = getValue(wEntry, player.position);
      const team = (wEntry.team || player.team)?.toUpperCase();
      if (!team) continue;
      const scheduleEntry = scheduleMap?.[wEntry.week]?.[team];
      if (scheduleMap && !scheduleEntry) continue;
      const isCompletedGame = isFinalScheduleGame(scheduleEntry);
      const isIncludedLiveWeek = includeNonPositiveWeek != null
        && Number(wEntry.week) === Number(includeNonPositiveWeek);
      if (
        !Number.isFinite(val)
        || (val < 0 && !isCompletedGame && !isIncludedLiveWeek)
        || (val === 0 && !isIncludedLiveWeek)
      ) continue;
      if (!table[team]) table[team] = {};
      if (!table[team][normalizedPosition]) table[team][normalizedPosition] = {};
      table[team][normalizedPosition][wEntry.week] = (table[team][normalizedPosition][wEntry.week] ?? 0) + val;
    }
  }

  byMode.set(cacheKey, table);
  return table;
}

const HEATMAP_SCOPES = [
  { id: 'overall', label: 'Overall' },
  { id: 'week',    label: 'By Week' },
  { id: 'team',    label: 'By Team' },
];

const TEAM_META = {
  BUF: { conf: 'AFC', div: 'AFC East'  }, MIA: { conf: 'AFC', div: 'AFC East'  },
  NE:  { conf: 'AFC', div: 'AFC East'  }, NYJ: { conf: 'AFC', div: 'AFC East'  },
  BAL: { conf: 'AFC', div: 'AFC North' }, CIN: { conf: 'AFC', div: 'AFC North' },
  CLE: { conf: 'AFC', div: 'AFC North' }, PIT: { conf: 'AFC', div: 'AFC North' },
  HOU: { conf: 'AFC', div: 'AFC South' }, IND: { conf: 'AFC', div: 'AFC South' },
  JAX: { conf: 'AFC', div: 'AFC South' }, TEN: { conf: 'AFC', div: 'AFC South' },
  DEN: { conf: 'AFC', div: 'AFC West'  }, KC:  { conf: 'AFC', div: 'AFC West'  },
  LAC: { conf: 'AFC', div: 'AFC West'  }, LV:  { conf: 'AFC', div: 'AFC West'  },
  DAL: { conf: 'NFC', div: 'NFC East'  }, NYG: { conf: 'NFC', div: 'NFC East'  },
  PHI: { conf: 'NFC', div: 'NFC East'  }, WAS: { conf: 'NFC', div: 'NFC East'  },
  CHI: { conf: 'NFC', div: 'NFC North' }, DET: { conf: 'NFC', div: 'NFC North' },
  GB:  { conf: 'NFC', div: 'NFC North' }, MIN: { conf: 'NFC', div: 'NFC North' },
  ATL: { conf: 'NFC', div: 'NFC South' }, CAR: { conf: 'NFC', div: 'NFC South' },
  NO:  { conf: 'NFC', div: 'NFC South' }, TB:  { conf: 'NFC', div: 'NFC South' },
  ARI: { conf: 'NFC', div: 'NFC West'  }, LAR: { conf: 'NFC', div: 'NFC West'  },
  SEA: { conf: 'NFC', div: 'NFC West'  }, SF:  { conf: 'NFC', div: 'NFC West'  },
};

const TEAM_SORT_OPTIONS = [
  { id: 'alpha',    label: 'A–Z' },
  { id: 'conf',     label: 'Conf' },
  { id: 'division', label: 'Div' },
];

// Shared scoring breakdown, reconciled to the same total the drilldown header shows.
function getScoreBreakdown(wEntry, activeScoringSettings, position, total) {
  return buildFantasyScoringBreakdown(wEntry, activeScoringSettings, position, { authoritativeTotal: total }).rows;
}

// Multi-stop heatmap: dark red → orange → yellow → green
function heatColor(t) {
  const stops = [
    { t: 0.00, r: 176, g: 20,  b: 20  },
    { t: 0.30, r: 220, g: 95,  b: 15  },
    { t: 0.58, r: 235, g: 205, b: 25  },
    { t: 1.00, r: 30,  g: 155, b: 55  },
  ];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i].t) {
      const prev = stops[i - 1], curr = stops[i];
      const f = (t - prev.t) / (curr.t - prev.t);
      return `rgba(${Math.round(prev.r + f*(curr.r-prev.r))}, ${Math.round(prev.g + f*(curr.g-prev.g))}, ${Math.round(prev.b + f*(curr.b-prev.b))}, 0.78)`;
    }
  }
  return 'rgba(30, 155, 55, 0.78)';
}

// STADIUMS / Sleeper use WAS and LAR; TEAM_COLORS uses wsh and la
const TEAM_COLOR_KEY = { WAS: 'wsh', LAR: 'la' };

function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// Blend a hex color with the app background to produce a fully opaque color.
// Used for sticky cells so scrolled content doesn't bleed through.
function blendColor(hex, alpha, isDark) {
  const [bgR, bgG, bgB] = isDark ? [12, 15, 20] : [242, 241, 236];
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgb(${Math.round(bgR + (r - bgR) * alpha)}, ${Math.round(bgG + (g - bgG) * alpha)}, ${Math.round(bgB + (b - bgB) * alpha)})`;
}

// Returns '#fff' or '#111' based on the WCAG relative luminance of the blended color,
// so team name text is always readable against the team-tinted row background.
function getContrastColor(hex, alpha, isDark) {
  const [bgR, bgG, bgB] = isDark ? [12, 15, 20] : [242, 241, 236];
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const toLinear = (c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  const bR = Math.round(bgR + (r - bgR) * alpha);
  const bG = Math.round(bgG + (g - bgG) * alpha);
  const bB = Math.round(bgB + (b - bgB) * alpha);
  const L = 0.2126 * toLinear(bR) + 0.7152 * toLinear(bG) + 0.0722 * toLinear(bB);
  return L > 0.35 ? '#111111' : '#ffffff';
}

// Interpolate between two hex colors at position t (0→1)
function heatColorTeam(t, hexLow, hexHigh) {
  const parse = (hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
  const [r1, g1, b1] = parse(hexLow);
  const [r2, g2, b2] = parse(hexHigh);
  return `rgba(${Math.round(r1 + t * (r2 - r1))}, ${Math.round(g1 + t * (g2 - g1))}, ${Math.round(b1 + t * (b2 - b1))}, 0.85)`;
}

// ── Filter UI helpers ─────────────────────────────────────────────────────────

function Btn({ active, disabled = false, onClick, title, children }) {
  return (
    <CompanionSelectorButton
      onClick={disabled ? undefined : onClick}
      active={active}
      disabled={disabled}
      size="xs"
      title={title}
    >
      {children}
    </CompanionSelectorButton>
  );
}

function MatchupWindowButtons({ window, onChange }) {
  return MATCHUP_STAT_WINDOWS.map(({ id, label, description }) => (
    <Btn key={id} active={window === id} onClick={() => onChange(id)} title={description}>{label}</Btn>
  ));
}

function FilterGroup({ label, labelWidth = null, className = '', children }) {
  return (
    <div
      className={['companion-heatmap-filter-group', 'companion-selector-rail-row', className].filter(Boolean).join(' ')}
    >
      <span
        className="companion-selector-rail-label"
        style={labelWidth ? { width: `${labelWidth}px` } : null}
      >
        {label}
      </span>
      <div
        className="companion-selector-rail companion-heatmap-filter-group__rail"
        role="group"
        aria-label={`${label} filter`}
      >
        {children}
      </div>
    </div>
  );
}

const HEATMAP_TEAM_GRID_STYLE = {
  display: 'grid',
  gridTemplateColumns: `${TEAM_LOGO_SIZE}px minmax(0, 1fr)`,
  columnGap: TEAM_CELL_GAP,
  alignItems: 'center',
};

const HEATMAP_TEAM_LOGO_STYLE = {
  objectFit: 'contain',
  flexShrink: 0,
  alignSelf: 'center',
};

const HEATMAP_TEAM_TEXT_STACK_STYLE = {
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  minHeight: `${HEATMAP_CELL_HEIGHT - TEAM_CELL_PAD_Y * 2}px`,
  minWidth: 0,
};

const HEATMAP_TEAM_CODE_STYLE = {
  lineHeight: `${TEAM_PRIMARY_LINE_HEIGHT}px`,
};

const HEATMAP_CELL_SECONDARY_STYLE = {
  fontSize: 'var(--type-micro)',
  opacity: 0.6,
  marginTop: '1px',
};

const HEATMAP_BYE_STYLE = {
  fontSize: 'var(--type-micro)',
  fontWeight: 700,
  letterSpacing: '0.04em',
  opacity: 0.55,
};

const HEATMAP_FILTERED_STYLE = {
  fontSize: 'var(--type-micro)',
  opacity: 0.35,
};

function fmtHeatmapNumber(value, fractionDigits = 1) {
  return Number.isInteger(value) ? String(value) : value.toFixed(fractionDigits);
}

function fmtSignedMargin(value) {
  const abs = Math.abs(value);
  const n = Number.isInteger(abs) ? String(Math.round(abs)) : abs.toFixed(1);
  if (value > 0) return `+${n}`;
  if (value < 0) return `-${n}`;
  return 'PU';
}

function fmtSpreadLine(value) {
  if (value == null) return '—';
  const n = Number.isInteger(value) ? String(Math.round(value)) : value.toFixed(1);
  return value > 0 ? `+${n}` : n;
}

function formatOrdinalRank(rank) {
  const remainder = rank % 100;
  const suffix = remainder >= 11 && remainder <= 13
    ? 'th'
    : rank % 10 === 1
      ? 'st'
      : rank % 10 === 2
        ? 'nd'
        : rank % 10 === 3
          ? 'rd'
          : 'th';
  return `${rank}${suffix}`;
}

// Say which end of the table a rank sits at ("3rd most", "8th fewest") so a
// reader never has to know whether 1st is good or bad.
function formatDirectionalRank(rank, count, topWord, bottomWord) {
  if (rank == null) return null;
  if (!count || rank <= Math.ceil(count / 2)) return `${formatOrdinalRank(rank)} ${topWord}`;
  return `${formatOrdinalRank(Math.max(1, count - rank + 1))} ${bottomWord}`;
}

function HeatmapSortIndicator({ active, dir }) {
  if (!active) return null;
  return <span style={{ marginLeft: '3px', opacity: 0.7 }}>{dir === 'desc' ? '↓' : '↑'}</span>;
}

const HeatmapCell = memo(function HeatmapCell({ cell }) {
  return (
    <td
      data-heatmap-week={cell.clickable ? cell.week : undefined}
      data-heatmap-column-week={cell.week}
      data-heatmap-empty={cell.kind === 'empty' ? cell.week : undefined}
      data-heatmap-future-opponent={cell.kind === 'opponent' ? 'true' : undefined}
      data-heatmap-live={cell.liveGame ? 'true' : undefined}
      title={cell.title}
      style={cell.style}
    >
      {cell.liveGame && (
        <span
          className="companion-heatmap-live-indicator"
          role="img"
          aria-label="Live game"
          title="Live game"
          style={{
            position: 'absolute',
            top: '2px',
            right: '3px',
            width: '6px',
            height: '6px',
            border: '1px solid var(--color-bg)',
            borderRadius: '50%',
            background: 'var(--color-accent-red)',
            boxSizing: 'content-box',
          }}
        />
      )}
      {cell.kind === 'value' ? (
        <>
          <div>{cell.primary}</div>
          {cell.secondary && (
            <div style={HEATMAP_CELL_SECONDARY_STYLE}>{cell.secondary}</div>
          )}
        </>
      ) : cell.kind === 'bye' ? (
        <span style={HEATMAP_BYE_STYLE}>BYE</span>
      ) : cell.kind === 'filtered' ? (
        <span style={HEATMAP_FILTERED_STYLE}>—</span>
      ) : cell.kind === 'dash' ? (
        '—'
      ) : cell.kind === 'opponent' ? (
        <>
          <div>{cell.primary}</div>
          {cell.secondary && (
            <div style={HEATMAP_CELL_SECONDARY_STYLE}>{cell.secondary}</div>
          )}
        </>
      ) : cell.kind === 'empty' ? (
        '—'
      ) : null}
    </td>
  );
});

const HeatmapRow = memo(function HeatmapRow({ row, showAvg, onCellDrilldown }) {
  const handleClick = useCallback((event) => {
    const target = event.target instanceof Element ? event.target : event.target?.parentElement;
    if (!target) return;
    const cell = target.closest('td[data-heatmap-week]');
    if (!cell || !event.currentTarget.contains(cell)) return;
    onCellDrilldown(
      row.team,
      Number(cell.dataset.heatmapWeek),
      cell.dataset.heatmapFutureOpponent === 'true',
    );
  }, [onCellDrilldown, row.team]);

  return (
    <tr onClick={handleClick}>
      <td style={row.teamCellStyle}>
        <div style={HEATMAP_TEAM_GRID_STYLE}>
          <img
            src={row.logoUrl}
            alt={row.team}
            width={TEAM_LOGO_SIZE}
            height={TEAM_LOGO_SIZE}
            style={HEATMAP_TEAM_LOGO_STYLE}
          />
          <div style={HEATMAP_TEAM_TEXT_STACK_STYLE}>
            <span style={HEATMAP_TEAM_CODE_STYLE}>{row.team}</span>
            {row.teamMeta && (
              <span style={row.teamMetaStyle}>{row.teamMeta}</span>
            )}
          </div>
        </div>
      </td>
      {row.cells.map(cell => (
        <HeatmapCell key={cell.week} cell={cell} />
      ))}
      {showAvg ? (
        <td style={row.avgCell.style}>{row.avgCell.value}</td>
      ) : (
        <td style={row.avgCell.style} />
      )}
    </tr>
  );
});

const HeatmapTable = memo(function HeatmapTable({
  rows,
  weekHeaders,
  showAvg,
  styles,
  teamSort,
  sortKey,
  sortDir,
  onSort,
  onTeamSortChange,
  onCellDrilldown,
}) {
  return (
    <table style={styles.table}>
      <colgroup>
        <col style={styles.teamCol} />
      </colgroup>
      <thead>
        <tr>
          <th style={styles.stickyHead}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span>Team</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
                {TEAM_SORT_OPTIONS.map(opt => (
                  <button
                    key={opt.id}
                    onClick={() => onTeamSortChange(opt.id)}
                    style={{
                      fontSize: 'var(--type-micro)', padding: '1px 4px', borderRadius: '3px',
                      border: 'none', cursor: 'pointer', fontWeight: 600,
                      background: sortKey === 'team' && teamSort === opt.id
                        ? 'var(--color-signature)' : 'var(--color-fill)',
                      color: sortKey === 'team' && teamSort === opt.id
                        ? '#000' : 'var(--color-label-secondary)',
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </th>
          {weekHeaders.map(({ week, avg }) => (
            <th
              key={week}
              data-heatmap-header-week={week}
              style={styles.sortableHead}
              onClick={() => onSort(week)}
            >
              <div>
                Wk {week}
                <HeatmapSortIndicator active={sortKey === week} dir={sortDir} />
              </div>
              {avg != null && (
                <div style={styles.headerAvg}>{avg}</div>
              )}
            </th>
          ))}
          {showAvg ? (
            <th style={styles.sortableHead} onClick={() => onSort('avg')}>
              <div>
                AVG
                <HeatmapSortIndicator active={sortKey === 'avg'} dir={sortDir} />
              </div>
            </th>
          ) : (
            <th style={styles.head} />
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map(row => (
          <HeatmapRow
            key={row.team}
            row={row}
            showAvg={showAvg}
            onCellDrilldown={onCellDrilldown}
          />
        ))}
      </tbody>
    </table>
  );
});

// ── Component ─────────────────────────────────────────────────────────────────

export default function CompanionHeatmap({ onViewPlayer, routeState = null, onRouteStateChange = null }) {
  const {
    weeklyStats,
    players: providerPlayers,
    rosters,
    scheduleMap,
    activeScoringSettings,
    espnIdOverrides,
    loadPlayers,
    loadSeasonStats,
    statsLoading,
    refreshLiveWeeklyStats,
    league,
    season,
    nflState,
    selectedLeagueId,
  } = useSleeperBase();
  const statsEnhancing = useSleeperStatsEnhancing();
  const allPlayers = useMemo(() => {
    if (!providerPlayers) return null;
    const defenses = {};
    for (const team of ALL_TEAMS) {
      if (providerPlayers[team]) continue;
      // League rosters and weekly stat feeds can contain D/ST without player metadata.
      const name = TEAM_NAMES[TEAM_COLOR_KEY[team] ?? team.toLowerCase()] ?? team;
      defenses[team] = { team, position: 'DEF', full_name: name };
    }
    return Object.keys(defenses).length ? { ...providerPlayers, ...defenses } : providerPlayers;
  }, [providerPlayers]);
  const rosteredPlayerIds = useMemo(() => {
    const ids = new Set();
    for (const roster of rosters ?? []) {
      for (const field of ['players', 'reserve', 'taxi']) {
        for (const playerId of roster?.[field] ?? []) ids.add(String(playerId));
      }
    }
    return ids;
  }, [rosters]);
  useEffect(() => { loadPlayers(); }, [loadPlayers]);
  useEffect(() => {
    if ((weeklyStats && scheduleMap) || statsLoading) return;
    loadSeasonStats();
  }, [weeklyStats, scheduleMap, statsLoading, loadSeasonStats]);
  const liveWeekAvailability = useMemo(() => resolveFantasyLiveAvailability({
    nflState,
    leagueSeason: league?.season ?? season,
  }), [league?.season, nflState, season]);
  const activeLiveWeek = liveWeekAvailability.active ? liveWeekAvailability.week : null;
  const activeLiveSeason = liveWeekAvailability.active ? Number(nflState?.season) : null;
  const [liveGameState, setLiveGameState] = useState(null);
  const liveGameTeams = liveGameState?.season === activeLiveSeason && liveGameState?.week === activeLiveWeek
    ? liveGameState.teams
    : EMPTY_HEATMAP_LIVE_TEAMS;
  const liveStatsScopeKey = activeLiveSeason && activeLiveWeek && selectedLeagueId
    ? `${selectedLeagueId}:${activeLiveSeason}:${activeLiveWeek}`
    : null;
  const [liveStatsRefreshKey, setLiveStatsRefreshKey] = useState(null);
  const liveStatsReadyWeek = liveStatsScopeKey && liveStatsRefreshKey === liveStatsScopeKey
    ? activeLiveWeek
    : null;
  const hasWeeklyStatsPackage = weeklyStats != null;

  useEffect(() => {
    if (!activeLiveSeason || !activeLiveWeek) return undefined;

    const controller = new AbortController();
    let cancelled = false;
    let timer = null;

    const scheduleRefresh = (delay) => {
      if (cancelled) return;
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(loadScoreboard, Math.max(1_000, delay));
    };

    const loadScoreboard = async () => {
      try {
        const payload = await getStatisticsScoresEspnWeek({
          season: activeLiveSeason,
          phase: NFL_SEASON_PHASES.REGULAR,
          week: activeLiveWeek,
          signal: controller.signal,
        });
        if (cancelled) return;

        const games = (payload?.scoreboard?.events ?? [])
          .map((event) => normalizeEspnScoreboardEvent(event, { phase: NFL_SEASON_PHASES.REGULAR }))
          .filter(Boolean);
        const liveTeams = new Set();
        for (const game of games) {
          if (game.status === 'live' || game.status === 'halftime') {
            liveTeams.add(game.awayTeam);
            liveTeams.add(game.homeTeam);
          }
        }
        setLiveGameState({ season: activeLiveSeason, week: activeLiveWeek, teams: liveTeams });

        const now = Date.now();
        const unsettledStartedGame = games.some((game) => {
          if (game.status === 'final' || game.status === 'postponed') return false;
          const kickoffTime = Date.parse(game.kickoff);
          return Number.isFinite(kickoffTime) && kickoffTime <= now;
        });
        if (liveTeams.size > 0 || unsettledStartedGame) {
          void refreshLiveWeeklyStats(activeLiveSeason, activeLiveWeek)
            .then((refreshedStats) => {
              if (
                !cancelled
                && refreshedStats != null
                && hasWeeklyStatsPackage
                && !statsLoading
                && liveStatsScopeKey
              ) setLiveStatsRefreshKey(liveStatsScopeKey);
            })
            .catch(() => {});
        }
        if (unsettledStartedGame) {
          scheduleRefresh(HEATMAP_LIVE_POLL_MS);
          return;
        }

        const nextKickoff = games
          .filter((game) => game.status === 'scheduled' || game.status === 'delayed')
          .map((game) => Date.parse(game.kickoff))
          .filter((kickoffTime) => Number.isFinite(kickoffTime) && kickoffTime > now)
          .sort((left, right) => left - right)[0];
        if (nextKickoff != null) scheduleRefresh(nextKickoff - now);
      } catch (error) {
        if (!cancelled && error?.name !== 'AbortError') scheduleRefresh(HEATMAP_LIVE_POLL_MS);
      }
    };

    void loadScoreboard();
    return () => {
      cancelled = true;
      controller.abort();
      if (timer != null) window.clearTimeout(timer);
    };
  }, [activeLiveSeason, activeLiveWeek, hasWeeklyStatsPackage, liveStatsScopeKey, refreshLiveWeeklyStats, statsLoading]);
  const { favoriteTeam, darkMode } = useTheme();
  const useMobilePreviewSheet = useMediaQuery(MOBILE_SHEET_QUERY);

  const [viewMode, setViewMode] = useState('offense');  // 'offense' | 'defense'
  const [pos, setPos]       = useState('ALL');           // offense position
  const [defPos, setDefPos] = useState('ALL');           // defense position
  const [statMode, setStatMode]         = useState('pts');
  const [defStatMode, setDefStatMode]   = useState('pts');
  const [heatmapScope, setHeatmapScope] = useState('overall');
  const [locationFilter, setLocationFilter] = useState('all'); // 'all' | 'home' | 'away'
  const [showFutureOpponents, setShowFutureOpponents] = useState(true);
  const [matchupWindow, setMatchupWindow] = useState('season');
  const [capMatchupOutliers, setCapMatchupOutliers] = useState(false);
  const [unrosteredMatchupOnly, setUnrosteredMatchupOnly] = useState(false);
  // Off by default: players ruled out now do not count toward matchup scoring.
  const [includeOutMatchupPlayers, setIncludeOutMatchupPlayers] = useState(false);
  const [sortKey, setSortKey] = useState('avg');
  const [sortDir, setSortDir] = useState('desc');
  const [teamSort, setTeamSort] = useState('alpha');
  const [drilldown, setDrilldown] = useState(null); // { team, week }
  const [futurePlayerNavigationId, setFuturePlayerNavigationId] = useState(null);
  const [futurePlayerNavigationError, setFuturePlayerNavigationError] = useState(null);
  const futurePlayerNavigationTokenRef = useRef(0);
  useEffect(() => () => {
    futurePlayerNavigationTokenRef.current += 1;
  }, []);
  const [receiverRole, setReceiverRole] = useState('all');
  // Blocking stats belong to the whole offense, so they use no position or player rows.
  const blockingStat = viewMode === 'offense' && LINE_HEATMAP_STATS[statMode] ? statMode : null;
  const blockingWeeks = useOffensiveLineWeeks({ season, enabled: Boolean(blockingStat) });
  const blockingTable = blockingWeeks.data?.teams ?? null;
  // Slot or Outside narrows every table, cell, and player list on the page to
  // receivers in that role; the grid itself keeps its shape.
  const receiverRoleApplies = viewMode === 'offense' && pos === 'WR' && !SHARED_GAME_STAT_MODES.has(statMode) && !blockingStat;
  const players = receiverRoleApplies && receiverRole !== 'all' ? playersInReceiverRole(allPlayers, receiverRole) : allPlayers;
  const [previewPlayerId, setPreviewPlayerId] = useState(null);
  const [useTeamColors, setUseTeamColors] = useState(false);
  const [vegasOddsView, setVegasOddsView] = useState('spread'); // 'spread' | 'ou'
  const [vegasInfoOpen, setVegasInfoOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [gridMaxHeight, setGridMaxHeight] = useState('60vh');
  const filterBarRef = useRef(null);
  const tableContainerRef = useRef(null);
  const routeHydratingRef = useRef(false);
  const previousIncomingRouteRef = useRef(null);
  const skipNextRouteEmitRef = useRef(false);
  const lastScoredLeg = Number(league?.settings?.last_scored_leg);
  const maxFantasyWeek = useMemo(() => getFantasyLeagueMaxWeek(league), [league]);
  const leaguePositionFilters = useMemo(
    () => getLeaguePositionFilters(league?.roster_positions),
    [league?.roster_positions],
  );
  const offensePositions = useMemo(
    () => filterHeatmapPositions(OFF_POSITIONS, leaguePositionFilters),
    [leaguePositionFilters],
  );
  const defensePositions = useMemo(
    () => filterHeatmapPositions(DEF_POSITIONS, leaguePositionFilters),
    [leaguePositionFilters],
  );
  const offenseStatModes = useMemo(
    () => getAvailableOffenseStatModes(activeScoringSettings, pos, season),
    [activeScoringSettings, pos, season],
  );
  const defenseStatModes = useMemo(
    () => getAvailableDefenseStatModes(activeScoringSettings, defensePositions),
    [activeScoringSettings, defensePositions],
  );
  const fantasySeasonWeeks = useMemo(() => {
    // Desktop uses the league's complete matchup span so the grid preserves
    // the season's shape. Keep the same full span on mobile so upcoming
    // opponents and bye weeks are visible by default.
    const leagueWeeks = Array.from({ length: maxFantasyWeek }, (_, i) => i + 1);
    const latestCompletedWeek = getHeatmapLatestCompletedWeek(scheduleMap, leagueWeeks);
    const fallbackWeek = Number.isFinite(lastScoredLeg) && lastScoredLeg > 0
      ? Math.min(lastScoredLeg, maxFantasyWeek)
      : Math.min(17, maxFantasyWeek);
    const maxWeek = useMobilePreviewSheet && !showFutureOpponents
      ? (latestCompletedWeek ?? fallbackWeek)
      : maxFantasyWeek;
    return Array.from({ length: maxWeek }, (_, i) => i + 1);
  }, [lastScoredLeg, maxFantasyWeek, scheduleMap, showFutureOpponents, useMobilePreviewSheet]);

  const localRouteState = useMemo(() => ({
    viewMode,
    position: pos,
    defensePosition: defPos,
    statMode,
    defenseStatMode: defStatMode,
    scope: heatmapScope,
    location: locationFilter,
    showFutureOpponents,
    sortKey,
    sortDir,
    teamSort,
    useTeamColors,
    vegasView: vegasOddsView,
    receiverRole,
  }), [
    viewMode,
    pos,
    defPos,
    statMode,
    defStatMode,
    heatmapScope,
    locationFilter,
    showFutureOpponents,
    sortKey,
    sortDir,
    teamSort,
    useTeamColors,
    vegasOddsView,
    receiverRole,
  ]);

  const normalizedIncomingRouteState = useMemo(() => {
    if (!routeState) return null;
    return {
      viewMode: routeState.viewMode ?? 'offense',
      position: routeState.position ?? 'ALL',
      defensePosition: routeState.defensePosition ?? 'ALL',
      statMode: routeState.statMode ?? 'pts',
      defenseStatMode: routeState.defenseStatMode ?? 'pts',
      scope: routeState.scope ?? 'overall',
      location: routeState.location ?? 'all',
      showFutureOpponents: Boolean(routeState.showFutureOpponents ?? true),
      sortKey: routeState.sortKey ?? 'avg',
      sortDir: routeState.sortDir ?? 'desc',
      teamSort: routeState.teamSort ?? 'alpha',
      useTeamColors: Boolean(routeState.useTeamColors),
      vegasView: routeState.vegasView ?? 'spread',
      receiverRole: routeState.receiverRole ?? 'all',
    };
  }, [routeState]);

  useEffect(() => {
    if (!normalizedIncomingRouteState) return;
    const incomingSerialized = JSON.stringify(normalizedIncomingRouteState);
    if (previousIncomingRouteRef.current === incomingSerialized) return;
    previousIncomingRouteRef.current = incomingSerialized;
    skipNextRouteEmitRef.current = true;
    if (incomingSerialized === JSON.stringify(localRouteState)) return;

    routeHydratingRef.current = true;
    setViewMode(normalizedIncomingRouteState.viewMode);
    setPos(normalizedIncomingRouteState.position);
    setDefPos(normalizedIncomingRouteState.defensePosition);
    setStatMode(normalizedIncomingRouteState.statMode);
    setDefStatMode(normalizedIncomingRouteState.defenseStatMode);
    setHeatmapScope(normalizedIncomingRouteState.scope);
    setLocationFilter(normalizedIncomingRouteState.location);
    setShowFutureOpponents(normalizedIncomingRouteState.showFutureOpponents);
    setSortKey(normalizedIncomingRouteState.sortKey);
    setSortDir(normalizedIncomingRouteState.sortDir);
    setTeamSort(normalizedIncomingRouteState.teamSort);
    setUseTeamColors(normalizedIncomingRouteState.useTeamColors);
    setVegasOddsView(normalizedIncomingRouteState.vegasView);
    setReceiverRole(normalizedIncomingRouteState.receiverRole);
  }, [normalizedIncomingRouteState, localRouteState]);

  useEffect(() => {
    if (skipNextRouteEmitRef.current) {
      skipNextRouteEmitRef.current = false;
      return;
    }
    if (routeHydratingRef.current) {
      routeHydratingRef.current = false;
      return;
    }
    if (normalizedIncomingRouteState && JSON.stringify(normalizedIncomingRouteState) === JSON.stringify(localRouteState)) {
      return;
    }
    onRouteStateChange?.(localRouteState);
  }, [onRouteStateChange, normalizedIncomingRouteState, localRouteState]);

  useEffect(() => {
    if (!offensePositions.includes(pos)) setPos(offensePositions[0] ?? 'ALL');
  }, [offensePositions, pos]);

  useEffect(() => {
    if (!defensePositions.includes(defPos)) setDefPos(defensePositions[0] ?? 'ALL');
  }, [defensePositions, defPos]);

  useEffect(() => {
    if (offenseStatModes.some(mode => mode.id === statMode)) return;
    setStatMode('pts');
  }, [offenseStatModes, statMode]);

  useEffect(() => {
    if (defenseStatModes.some(mode => mode.id === defStatMode)) return;
    setDefStatMode('pts');
  }, [defenseStatModes, defStatMode]);

  // Dynamically compute the table container's max-height based on its actual
  // top position in the viewport. This correctly handles variable filter bar
  // heights (wrapping on narrow screens) and device safe-area insets (PWA).
  const computeGridMaxHeight = useCallback(() => {
    requestAnimationFrame(() => {
      if (!tableContainerRef.current) return;
      const top = tableContainerRef.current.getBoundingClientRect().top;
      const isDesktop = window.innerWidth >= 1024;
      const bottomPad = isDesktop
        ? 4
        : (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-height-tab')) || 0)
          + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-bottom')) || 0)
          + 8;
      const available = window.innerHeight - top - bottomPad;
      setGridMaxHeight(`${Math.max(200, available)}px`);
    });
  }, []);

  useEffect(() => {
    computeGridMaxHeight();
    const ro = new ResizeObserver(computeGridMaxHeight);
    if (filterBarRef.current) ro.observe(filterBarRef.current);
    window.addEventListener('resize', computeGridMaxHeight);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', computeGridMaxHeight);
    };
  }, [computeGridMaxHeight]);

  useEffect(() => {
    computeGridMaxHeight();
  }, [computeGridMaxHeight, filtersOpen]);

  // The scroller mounts only after loading finishes, so measure it on attach;
  // a mount-time measurement alone would leave the 60vh fallback in place.
  const setTableContainerRef = useCallback((node) => {
    tableContainerRef.current = node;
    if (node) computeGridMaxHeight();
  }, [computeGridMaxHeight]);

  // Lock page scroll so only the grid scrolls (applies on all viewport sizes)
  useEffect(() => {
    const prev = document.body.style.overflowY;
    document.body.style.overflowY = 'hidden';
    return () => { document.body.style.overflowY = prev; };
  }, []);

  // ── Tables ─────────────────────────────────────────────────────────────────

  // Offense-allowed table: keyed by opponent team
  const offenseAllowedTable = useMemo(() => {
    if (statsEnhancing) return null;
    if (!weeklyStats || !players || !scheduleMap) return null;
    if (statMode === 'game_score' || statMode === 'vegas_odds' || blockingStat) return {};
    const offenseStatMode = statMode === 'pts_allowed' ? 'pts' : statMode;
    return getCachedOffenseAllowedTable(weeklyStats, players, scheduleMap, activeScoringSettings, resolveHeatmapOffenseStatMode(offenseStatMode, pos), liveStatsReadyWeek);
  }, [statsEnhancing, weeklyStats, players, scheduleMap, activeScoringSettings, statMode, blockingStat, pos, liveStatsReadyWeek]);

  // Defense-scored table: keyed by the defensive player's own team
  const defenseScoredTable = useMemo(() => {
    if (statsEnhancing) return null;
    if (!weeklyStats || !players || !scheduleMap) return null;
    const defenseStatMode = defStatMode === 'pts_allowed' ? 'pts' : defStatMode;
    return getCachedDefenseScoredTable(weeklyStats, players, scheduleMap, activeScoringSettings, defenseStatMode, liveStatsReadyWeek);
  }, [statsEnhancing, weeklyStats, players, scheduleMap, activeScoringSettings, defStatMode, liveStatsReadyWeek]);

  const activeTable = viewMode === 'offense' ? offenseAllowedTable : defenseScoredTable;
  const activePositions = viewMode === 'offense' ? offensePositions : defensePositions;
  const activePos = viewMode === 'offense' ? pos : defPos;
  // The position as its short code, or the receiver role when one is filtered.
  const activePosCode = players !== allPlayers ? `${RECEIVER_ROLE_LABELS[receiverRole]} WR` : activePos;
  const activePosLabel = players !== allPlayers ? activePosCode : getPositionFilterLabel(activePos);
  const setActivePos = viewMode === 'offense' ? setPos : setDefPos;
  const activePositionSet = useMemo(
    () => new Set(activePositions.filter(position => position !== 'ALL')),
    [activePositions],
  );
  // Whole-team views: no positions, player lists, or matchup ranks.
  const isGameStatMode = Boolean(blockingStat) || SHARED_GAME_STAT_MODES.has(viewMode === 'offense' ? statMode : defStatMode);
  const matchupPointsMode = viewMode === 'offense'
    ? statMode === 'pts' || statMode === 'pts_allowed'
    : defStatMode === 'pts' || defStatMode === 'pts_allowed';
  const rosterDataReady = Boolean(selectedLeagueId && league && rosters?.length);
  const matchupFiltersApply = !isGameStatMode && matchupPointsMode && activePos !== 'ALL';
  const isFantasyPointsAllowed = viewMode === 'offense'
    ? statMode === 'pts_allowed'
    : !isGameStatMode && defStatMode === 'pts_allowed';

  const matchupOffenseTable = useMemo(() => {
    if (statsEnhancing || !weeklyStats || !players || !scheduleMap) return null;
    const offenseStatMode = statMode === 'pts_allowed' ? 'pts' : statMode;
    const resolvedStatMode = resolveHeatmapOffenseStatMode(offenseStatMode, pos);
    return getCachedOffenseAllowedTable(weeklyStats, players, scheduleMap, activeScoringSettings, resolvedStatMode);
  }, [statsEnhancing, weeklyStats, players, scheduleMap, activeScoringSettings, statMode, pos]);

  const matchupDefenseTable = useMemo(() => {
    if (statsEnhancing || !weeklyStats || !players || !scheduleMap) return null;
    const defenseStatMode = defStatMode === 'pts_allowed' ? 'pts' : defStatMode;
    return getCachedDefenseScoredTable(weeklyStats, players, scheduleMap, activeScoringSettings, defenseStatMode);
  }, [statsEnhancing, weeklyStats, players, scheduleMap, activeScoringSettings, defStatMode]);

  // ── Rows ───────────────────────────────────────────────────────────────────

  // Returns true if a given team/week passes the current location filter.
  const weekMatchesLocation = useCallback((team, w) => {
    if (locationFilter === 'all') return true;
    const entry = scheduleMap?.[w]?.[team];
    if (!entry) return false;
    return locationFilter === 'home' ? entry.home === true : entry.home === false;
  }, [locationFilter, scheduleMap]);

  const ruledOutPlayerIds = useMemo(() => {
    const ids = new Set();
    for (const [playerId, player] of Object.entries(players ?? {})) {
      if (isPlayerRuledOut(player)) ids.add(String(playerId));
    }
    return ids;
  }, [players]);

  const playInsights = usePlayInsights({ season, enabled: viewMode === 'offense' && Boolean(drilldown?.isFutureOpponent) });
  const matchupRatings = useMemo(() => {
    if (isGameStatMode) return {};
    const scoringTable = viewMode === 'offense' ? matchupOffenseTable : matchupDefenseTable;
    const positions = viewMode === 'offense' ? offensePositions : defensePositions;
    if (!scoringTable || (matchupFiltersApply && unrosteredMatchupOnly && !rosterDataReady)) return {};
    const filteredTables = matchupFiltersApply && (capMatchupOutliers || unrosteredMatchupOnly || !includeOutMatchupPlayers)
      ? buildFilteredHeatmapMatchupTables({
          weeklyStats,
          players,
          scheduleMap,
          getPosition: player => viewMode === 'offense'
            ? (OFF_POSITIONS.includes(player.position) ? player.position : null)
            : normDefPos(player.position),
          getValue: (entry, player) => calcPoints(entry, activeScoringSettings, player.position),
          getTeam: viewMode === 'defense' ? (entry, player) => (entry.team || player.team)?.toUpperCase() : undefined,
          capOutliers: capMatchupOutliers,
          rosteredPlayerIds: unrosteredMatchupOnly ? rosteredPlayerIds : null,
          excludedPlayerIds: includeOutMatchupPlayers ? null : ruledOutPlayerIds,
        })
      : null;
    return buildHeatmapMatchupRatings({
      positionTable: filteredTables?.scoringTable ?? scoringTable,
      allowedTable: filteredTables?.allowedTable,
      scheduleMap,
      teams: ALL_TEAMS,
      positions: positions.filter(position => position !== 'ALL'),
      weeks: fantasySeasonWeeks,
      window: matchupWindow,
    });
  }, [activeScoringSettings, capMatchupOutliers, defensePositions, fantasySeasonWeeks, includeOutMatchupPlayers, isGameStatMode, matchupDefenseTable, matchupFiltersApply, matchupOffenseTable, matchupWindow, offensePositions, players, rosterDataReady, rosteredPlayerIds, ruledOutPlayerIds, scheduleMap, unrosteredMatchupOnly, viewMode, weeklyStats]);

  const isFutureMatchupWeek = useCallback((week) => {
    const weekSchedule = scheduleMap?.[week] ?? scheduleMap?.[String(week)] ?? null;
    const games = Object.values(weekSchedule ?? {});
    // A week is rank-sortable while any game is still to play; finished games sort to the bottom.
    return games.some(game => Boolean(game?.opp) && !isFinalScheduleGame(game));
  }, [scheduleMap]);

  const baseRows = useMemo(() => {
    // Vegas Odds mode:
    //   spread view — cover margin = (teamScore - oppScore) + spread; positive = covered
    //   O/U view    — total margin = (teamScore + oppScore) - total;   positive = over hit
    if (statMode === 'vegas_odds') {
      const seasonOdds = ODDS_SEASON ? NFL_ODDS[ODDS_SEASON] : null;
      const isOU = vegasOddsView === 'ou';
      return ALL_TEAMS.map(team => {
        const weekPts = {};
        if (scheduleMap && seasonOdds) {
          for (const w of fantasySeasonWeeks) {
            const sched = scheduleMap[w]?.[team];
            if (!sched || !weekMatchesLocation(team, w)) continue;
            const opp = sched.opp?.toUpperCase();
            if (!opp) continue;
            const oddsEntry = seasonOdds[w]?.[team];
            if (!oddsEntry) continue;
            const teamScore = scheduleMap[w]?.[opp]?.ptsAgainst ?? null;
            const oppScore  = sched.ptsAgainst ?? null;
            if (teamScore == null || oppScore == null) continue;
            weekPts[w] = isOU
              ? (teamScore + oppScore) - oddsEntry.total
              : (teamScore - oppScore) + oddsEntry.spread;
          }
        }
        const vals = Object.values(weekPts);
        const avg = vals.length > 0 ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
        return { team, weekPts, avg };
      });
    }

    // Blocking modes: a rate per finished game, and the season rate (not a mean of games).
    if (blockingStat) {
      return ALL_TEAMS.map(team => {
        const weekPts = {};
        const games = [];
        for (const week of getHeatmapCompletedGameWeeks(scheduleMap, team, fantasySeasonWeeks, weekMatchesLocation)) {
          const game = blockingTable?.[team]?.[week];
          const value = game ? lineGameRate([game], blockingStat) : null;
          if (value == null) continue;
          weekPts[week] = value;
          games.push(game);
        }
        return { team, weekPts, avg: lineGameRate(games, blockingStat) };
      });
    }

    // Game Score mode: pull actual points-allowed directly from scheduleMap
    if (statMode === 'game_score') {
      return ALL_TEAMS.map(team => {
        const weekPts = {};
        if (scheduleMap) {
          for (const w of fantasySeasonWeeks) {
            const entry = scheduleMap[w]?.[team];
            if (entry?.ptsAgainst != null && weekMatchesLocation(team, w)) weekPts[w] = entry.ptsAgainst;
          }
        }
        const completedWeeks = scheduleMap
          ? getHeatmapCompletedGameWeeks(scheduleMap, team, fantasySeasonWeeks, weekMatchesLocation)
          : Object.keys(weekPts);
        const total = completedWeeks.reduce((sum, week) => sum + (weekPts[week] ?? 0), 0);
        const avg = completedWeeks.length > 0 ? total / completedWeeks.length : null;
        return { team, weekPts, avg };
      });
    }

    const posList = activePositions.filter(position => position !== 'ALL');
    return ALL_TEAMS.map(team => {
      let weekData = {};
      if (activeTable) {
        // Allowed modes credit the opponent's same-position fantasy points to
        // the team defending against them.
        for (const week of fantasySeasonWeeks) {
          if (!weekMatchesLocation(team, week)) continue;
          const scoringTeam = isFantasyPointsAllowed
            ? scheduleMap?.[week]?.[team]?.opp?.toUpperCase()
            : team;
          if (!scoringTeam) continue;
          const teamData = activeTable[scoringTeam] ?? {};
          const positions = activePos === 'ALL' ? posList : [activePos];
          const value = positions.reduce(
            (sum, position) => sum + (teamData[position]?.[week] ?? 0),
            0,
          );
          const isCompletedGame = isFinalScheduleGame(scheduleMap?.[week]?.[team]);
          const isRefreshedLiveGame = Number(week) === Number(liveStatsReadyWeek)
            && liveGameTeams.has(team);
          if (value > 0 || (value < 0 && (isCompletedGame || isRefreshedLiveGame)) || isRefreshedLiveGame) {
            weekData[week] = value;
          }
        }
      }
      const completedWeeks = scheduleMap
        ? getHeatmapCompletedGameWeeks(scheduleMap, team, fantasySeasonWeeks, weekMatchesLocation)
        : Object.keys(weekData);
      const total = completedWeeks.reduce((sum, week) => sum + (weekData[week] ?? 0), 0);
      const avg = completedWeeks.length > 0 ? total / completedWeeks.length : null;
      return { team, weekPts: weekData, avg };
    });
  }, [activeTable, activePos, activePositions, viewMode, statMode, blockingStat, blockingTable, defStatMode, isFantasyPointsAllowed, scheduleMap, weekMatchesLocation, vegasOddsView, fantasySeasonWeeks, liveStatsReadyWeek, liveGameTeams]);

  const rows = useMemo(() => {
    if (sortKey === 'team') {
      return [...baseRows].sort((a, b) => {
        const am = TEAM_META[a.team] ?? { conf: 'ZZZ', div: 'ZZZ' };
        const bm = TEAM_META[b.team] ?? { conf: 'ZZZ', div: 'ZZZ' };
        if (teamSort === 'division') {
          const d = am.div.localeCompare(bm.div); if (d) return d;
        } else if (teamSort === 'conf') {
          const c = am.conf.localeCompare(bm.conf); if (c) return c;
        }
        return a.team.localeCompare(b.team);
      });
    }
    const sortByMatchupRank = !isGameStatMode
      && activePos !== 'ALL'
      && showFutureOpponents
      && isFutureMatchupWeek(sortKey);
    if (sortByMatchupRank) {
      return sortHeatmapRowsByMatchupRank(baseRows, matchupRatings, sortKey, activePos, sortDir);
    }
    return [...baseRows].sort((a, b) => {
      const aVal = sortKey === 'avg' ? a.avg : a.weekPts[sortKey];
      const bVal = sortKey === 'avg' ? b.avg : b.weekPts[sortKey];
      if (aVal == null && bVal == null) return 0;
      if (aVal == null) return 1;
      if (bVal == null) return -1;
      return sortDir === 'desc' ? bVal - aVal : aVal - bVal;
    });
  }, [activePos, baseRows, isFutureMatchupWeek, isGameStatMode, matchupRatings, showFutureOpponents, sortKey, sortDir, teamSort]);

  // Computed from ALL_TEAMS (module constant) with empty deps so it never
  // recomputes when sort/filter state changes — keeps column width stable.
  // Always measures conf + div meta widths so the column never grows when
  // the user toggles team sort between alpha / conf / division.
  const teamColumnWidth = useMemo(() => {
    if (typeof document === 'undefined') return 132;

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return 132;

    context.font = '700 11px Figtree, sans-serif';
    const mainLineWidth = ALL_TEAMS.reduce((max, team) => {
      const textWidth = context.measureText(team).width;
      return Math.max(max, TEAM_LOGO_SIZE + TEAM_CELL_GAP + textWidth);
    }, 0);

    // Always measure both conf and div labels so width covers all sort states.
    context.font = '500 9px Figtree, sans-serif';
    const metaLineWidth = ALL_TEAMS.reduce((max, team) => {
      const conf = TEAM_META[team]?.conf ?? '';
      const div  = TEAM_META[team]?.div  ?? '';
      return Math.max(max, context.measureText(conf).width, context.measureText(div).width);
    }, 0);

    // Measure the sort-chips row inside the header cell.
    // Each chip: text + 4px padding each side (8px). Gaps between chips: 3px each.
    context.font = '600 9px Figtree, sans-serif';
    const chipTextTotal = TEAM_SORT_OPTIONS.reduce((sum, opt) => sum + context.measureText(opt.label).width, 0);
    const chipsRowContentWidth = chipTextTotal
      + TEAM_SORT_OPTIONS.length * 8          // 4px padding × 2 per chip
      + (TEAM_SORT_OPTIONS.length - 1) * 3;   // 3px gap between chips

    const contentWidth = Math.max(mainLineWidth, metaLineWidth, chipsRowContentWidth);
    return Math.ceil(contentWidth + TEAM_CELL_PAD_X * 2);
  }, []);

  const metricColumnWidth = useMemo(() => getHeatmapMetricColWidth(), []);

  const handleSort = useCallback((key) => {
    if (sortKey === key) setSortDir(d => d === 'desc' ? 'asc' : 'desc');
    else {
      setSortKey(key);
      const shouldSortByMatchupRank = !isGameStatMode
        && activePos !== 'ALL'
        && showFutureOpponents
        && isFutureMatchupWeek(key);
      setSortDir(shouldSortByMatchupRank ? 'asc' : 'desc');
    }
  }, [activePos, isFutureMatchupWeek, isGameStatMode, showFutureOpponents, sortKey]);

  const resetSort = useCallback(() => {
    setSortKey('avg');
    setSortDir('desc');
    setTeamSort('alpha');
  }, []);

  const handleTeamSortChange = useCallback((key) => {
    setTeamSort(key);
    setSortKey('team');
  }, []);

  const handleCellDrilldown = useCallback((team, week, isFutureOpponent = false) => {
    futurePlayerNavigationTokenRef.current += 1;
    setFuturePlayerNavigationId(null);
    setFuturePlayerNavigationError(null);
    setDrilldown({ team, week, isFutureOpponent });
  }, []);

  const handleDrilldownClose = useCallback(() => {
    futurePlayerNavigationTokenRef.current += 1;
    setFuturePlayerNavigationId(null);
    setFuturePlayerNavigationError(null);
    setDrilldown(null);
  }, []);

  // ── Column averages ────────────────────────────────────────────────────────

  const colAvgs = useMemo(() => {
    const avgs = {};
    for (const w of fantasySeasonWeeks) {
      const vals = baseRows.map(r => r.weekPts[w]).filter(v => v != null);
      if (vals.length) avgs[w] = vals.reduce((s, v) => s + v, 0) / vals.length;
    }
    return avgs;
  }, [baseRows, fantasySeasonWeeks]);

  // ── Heatmap ────────────────────────────────────────────────────────────────

  const heatRanges = useMemo(() => {
    const allVals = baseRows.flatMap(r => Object.values(r.weekPts));
    const overallMin = allVals.length ? Math.min(...allVals) : 0;
    const overallMax = allVals.length ? Math.max(...allVals) : 1;
    const weekMin = {}, weekMax = {};
    for (const w of fantasySeasonWeeks) {
      const vals = baseRows.map(r => r.weekPts[w]).filter(v => v != null);
      if (vals.length) { weekMin[w] = Math.min(...vals); weekMax[w] = Math.max(...vals); }
    }
    const teamMin = {}, teamMax = {};
    for (const { team, weekPts } of baseRows) {
      const vals = Object.values(weekPts);
      if (vals.length) { teamMin[team] = Math.min(...vals); teamMax[team] = Math.max(...vals); }
    }
    const avgVals = baseRows.map(r => r.avg).filter(v => v != null);
    const avgMin = avgVals.length ? Math.min(...avgVals) : 0;
    const avgMax = avgVals.length ? Math.max(...avgVals) : 1;
    return { overallMin, overallMax, weekMin, weekMax, teamMin, teamMax, avgMin, avgMax };
  }, [baseRows, viewMode, fantasySeasonWeeks]);

  const lowerIsBetterStat = viewMode === 'offense'
    && Boolean(STAT_MODES.find(mode => mode.id === statMode)?.lowerIsBetter);

  const cellBg = useCallback((pts, team, week) => {
    if (pts == null) return undefined;

    // Spread: binary covered/missed — no gradient, just green or red.
    // O/U falls through to the standard heatmap gradient below.
    if (statMode === 'vegas_odds' && vegasOddsView === 'spread') {
      if (pts === 0) return 'rgba(130, 130, 130, 0.55)'; // push
      if (pts > 0 && useTeamColors && favoriteTeam && TEAM_COLORS[favoriteTeam]) {
        const tc = TEAM_COLORS[favoriteTeam];
        return hexToRgba(darkMode ? (tc.darkPrimary ?? tc.primary) : tc.primary, 0.82);
      }
      if (pts > 0) return 'rgba(30, 155, 55, 0.82)';   // covered
      return 'rgba(200, 35, 35, 0.82)';                 // missed
    }

    let min, max;
    if (week === null) {
      min = heatRanges.avgMin; max = heatRanges.avgMax;
    } else if (heatmapScope === 'week') {
      min = heatRanges.weekMin[week]; max = heatRanges.weekMax[week];
    } else if (heatmapScope === 'team') {
      min = heatRanges.teamMin[team]; max = heatRanges.teamMax[team];
    } else {
      min = heatRanges.overallMin; max = heatRanges.overallMax;
    }
    if (min == null || max == null) return undefined;
    // Negative plays (sacks taken, INTs thrown): a higher count is worse, so it runs red.
    const flip = (t) => (lowerIsBetterStat ? 1 - t : t);
    if (max === min) {
      if (pts === 0) return undefined;
      const t = flip(pts > 0 ? 1 : 0);
      if (useTeamColors && favoriteTeam && TEAM_COLORS[favoriteTeam]) {
        const tc = TEAM_COLORS[favoriteTeam];
        const hexLow  = darkMode ? (tc.darkSecondary ?? tc.secondary) : tc.secondary;
        const hexHigh = darkMode ? (tc.darkPrimary   ?? tc.primary)   : tc.primary;
        return heatColorTeam(t, hexLow, hexHigh);
      }
      return heatColor(t);
    }
    const t = flip((pts - min) / (max - min));
    if (useTeamColors && favoriteTeam && TEAM_COLORS[favoriteTeam]) {
      const tc = TEAM_COLORS[favoriteTeam];
      const hexLow  = darkMode ? (tc.darkSecondary ?? tc.secondary) : tc.secondary;
      const hexHigh = darkMode ? (tc.darkPrimary   ?? tc.primary)   : tc.primary;
      return heatColorTeam(t, hexLow, hexHigh);
    }
    return heatColor(t);
  }, [darkMode, favoriteTeam, heatRanges, heatmapScope, lowerIsBetterStat, statMode, useTeamColors, vegasOddsView]);

  // ── Drilldown players ──────────────────────────────────────────────────────

  const drilldownPlayers = useMemo(() => {
    if (!drilldown || !weeklyStats || !players) return [];
    if (isGameStatMode) return []; // box score mode
    const { team, week } = drilldown;
    const allowNegativePlayerValues = isFinalScheduleGame(scheduleMap?.[week]?.[team])
      || (Number(week) === Number(liveStatsReadyWeek) && liveGameTeams.has(team));
    const pointsAllowed = viewMode === 'offense'
      ? statMode === 'pts_allowed'
      : defStatMode === 'pts_allowed';
    const scoringTeam = pointsAllowed
      ? scheduleMap?.[week]?.[team]?.opp?.toUpperCase()
      : team;
    if (!scoringTeam) return [];
    const results = [];

    if (viewMode === 'offense') {
      const matchPos = activePos === 'ALL' ? null : activePos;
      const offenseStatMode = statMode === 'pts_allowed' ? 'pts' : statMode;
      for (const [playerId, playerWeeks] of Object.entries(weeklyStats)) {
        const player = players[playerId];
        if (!player) continue;
        if (matchPos && player.position !== matchPos) continue;
        if (!matchPos && !activePositionSet.has(player.position)) continue;
        const wEntry = playerWeeks.find(w => w.week === week);
        if (!wEntry) continue;

        if (!scheduleMap?.[week]?.[team]) continue; // team had no game this week

        // Determine this player's game-time team.
        const gameTeam = wEntry.team?.toUpperCase();
        const currentTeam = player.team?.toUpperCase();
        let playerTeam = gameTeam;
        if (!playerTeam) {
          const enhancedEntry = playerWeeks.find(w => w._teamSource === 'espn' && w.team);
          playerTeam = enhancedEntry?.team?.toUpperCase() ?? currentTeam;
        }
        if (!playerTeam) continue;

        // Show the selected team's own scorers, or its opponent's scorers for Allowed.
        if (playerTeam !== scoringTeam) continue;

        const val = getHeatmapOffenseStatValue(wEntry, activeScoringSettings, player.position, resolveHeatmapOffenseStatMode(offenseStatMode, activePos));
        if (val <= 0 && !(val < 0 && allowNegativePlayerValues)) continue;
        const breakdown = getScoreBreakdown(wEntry, activeScoringSettings, player.position,
          offenseStatMode === 'pts' ? val : undefined);
        const name = player.full_name || `${player.first_name ?? ''} ${player.last_name ?? ''}`.trim() || playerId;
        const teamSource = wEntry._teamSource ?? 'fallback';
        results.push({
          playerId, name, position: player.position, val, breakdown, teamSource,
          game: { week, team: playerTeam }, entry: wEntry,
        });
      }
    } else {
      // Defense positions use the same own-team versus opponent attribution.
      const matchNorm = activePos === 'ALL' ? null : activePos;
      const effectiveDefStatMode = defStatMode === 'pts_allowed' ? 'pts' : defStatMode;
      const defMode = DEF_STAT_MODES.find(m => m.id === effectiveDefStatMode);
      const getDefVal = defMode?.statKey
        ? (wEntry) => getModeStatValue(wEntry, defMode)
        : (wEntry, pos) => calcPoints(wEntry, activeScoringSettings, pos);
      for (const [playerId, playerWeeks] of Object.entries(weeklyStats)) {
        const player = players[playerId];
        if (!player) continue;
        const normPos = normDefPos(player.position);
        if (!normPos) continue;
        if (!activePositionSet.has(normPos)) continue;
        if (matchNorm && normPos !== matchNorm) continue;
        const wEntry = playerWeeks.find(w => w.week === week);
        if (!wEntry) continue;

        // Same inferred-team logic as the Allowed side: prefer ESPN-confirmed game-time
        // team, fall back to other enhanced weeks, then player.team.
        const gameTeam = wEntry.team?.toUpperCase();
        let playerTeam = gameTeam;
        if (!playerTeam) {
          const enhancedEntry = playerWeeks.find(w => w._teamSource === 'espn' && w.team);
          playerTeam = enhancedEntry?.team?.toUpperCase() ?? player.team?.toUpperCase();
        }
        if (playerTeam !== scoringTeam) continue;

        const val = getDefVal(wEntry, player.position);
        if (val <= 0 && !(val < 0 && allowNegativePlayerValues) && !(val === 0 && activePos === 'DEF')) continue;
        const breakdown = getScoreBreakdown(wEntry, activeScoringSettings, player.position,
          effectiveDefStatMode === 'pts' ? val : undefined);
        const name = player.full_name || `${player.first_name ?? ''} ${player.last_name ?? ''}`.trim() || playerId;
        const teamSource = wEntry._teamSource ?? 'fallback';
        results.push({
          playerId, name, position: player.position, val, breakdown, teamSource,
          game: { week, team: playerTeam }, entry: wEntry,
        });
      }
    }

    return results.sort((a, b) => b.val - a.val);
  }, [drilldown, weeklyStats, players, viewMode, activePos, activePositionSet, statMode, defStatMode, activeScoringSettings, scheduleMap, isGameStatMode, liveStatsReadyWeek, liveGameTeams]);

  // Rank league-wide by season fantasy points before applying team, roster, or window filters.
  const seasonPlayerForm = useMemo(() => {
    if (!drilldown || isGameStatMode || !allPlayers) return {};
    const seasonWeeks = Array.from({ length: maxFantasyWeek }, (_, index) => index + 1);
    const completedByTeam = new Map();
    const form = {};
    const byPosition = new Map();
    for (const [playerId, player] of Object.entries(allPlayers)) {
      const position = viewMode === 'offense' ? player?.position : normDefPos(player?.position);
      if (!activePositionSet.has(position)) continue;
      if (!player.team || (position !== 'DEF' && !isWaiverEligiblePlayerRecord(player)
        && !UNAVAILABLE_ROSTER_STATUSES.has(getPlayerAvailabilityStatus(player)))) continue;
      const team = player.team.toUpperCase();
      if (!completedByTeam.has(team)) {
        completedByTeam.set(team, getHeatmapCompletedGameWeeks(scheduleMap, team, seasonWeeks));
      }
      const completed = completedByTeam.get(team);
      const entries = new Map((weeklyStats?.[playerId] ?? []).map(entry => [Number(entry.week), entry]));
      const games = buildPlayerFormRows({
        playerId, player, weeklyStats, scheduleMap, scoringSettings: activeScoringSettings, throughWeek: maxFantasyWeek,
      }).filter(game => isFinalScheduleGame(scheduleMap?.[game.week]?.[game.team])
        && !isHeatmapInactiveWeek(entries.get(game.week))).map(game => ({
        ...game,
        entry: entries.get(game.week),
      }));
      const seasonPoints = games.length ? games.reduce((sum, game) => sum + game.points, 0) : null;
      const row = { position, team, games, completed, seasonPoints, rank: null };
      form[playerId] = row;
      if (games.length) {
        const list = byPosition.get(position) ?? [];
        list.push({ row, points: seasonPoints });
        byPosition.set(position, list);
      }
    }
    for (const list of byPosition.values()) {
      list.sort((left, right) => right.points - left.points);
      list.forEach(({ row, points }, index) => {
        row.rank = index > 0 && points === list[index - 1].points ? list[index - 1].row.rank : index + 1;
      });
    }
    return form;
  }, [activePositionSet, activeScoringSettings, drilldown, isGameStatMode, maxFantasyWeek, allPlayers, scheduleMap, viewMode, weeklyStats]);

  const futureOpponentPlayers = useMemo(() => {
    if (!drilldown?.isFutureOpponent || isGameStatMode || !players) return [];
    const { team, week } = drilldown;
    const offenseMode = statMode === 'pts_allowed' ? 'pts' : statMode;
    const defenseMode = defStatMode === 'pts_allowed' ? 'pts' : defStatMode;
    const pointsAllowed = (viewMode === 'offense' ? statMode : defStatMode) === 'pts_allowed';
    const scoringTeam = pointsAllowed ? scheduleMap?.[week]?.[team]?.opp?.toUpperCase() : team;
    if (!scoringTeam) return [];
    const effectiveOffense = resolveHeatmapOffenseStatMode(offenseMode, activePos);
    const defenseMetric = DEF_STAT_MODES.find(mode => mode.id === defenseMode);
    const fantasyPoints = (viewMode === 'offense' ? offenseMode : defenseMode) === 'pts';
    const results = [];
    for (const [playerId, { position, team: playerTeam, games, completed }] of Object.entries(seasonPlayerForm)) {
      if (playerTeam !== scoringTeam || (activePos !== 'ALL' && position !== activePos)) continue;
      // Keep the defense card visible when the Unrostered scoring filter excludes the unit.
      if (position !== 'DEF' && matchupFiltersApply && unrosteredMatchupOnly
        && (!rosterDataReady || rosteredPlayerIds.has(playerId))) continue;
      const player = players[playerId];
      if (!player) continue;
      const weeks = matchupWindow === 'recent' ? completed.slice(-4) : completed;
      const played = matchupWindow === 'recent' ? games.filter(game => weeks.includes(game.week)) : games;
      const values = played.map(({ entry, points }) => {
        if (fantasyPoints) return points;
        if (viewMode === 'offense') {
          return getHeatmapOffenseStatValue(entry, activeScoringSettings, player.position, effectiveOffense);
        }
        return defenseMetric?.statKey ? getModeStatValue(entry, defenseMetric) : calcPoints(entry, activeScoringSettings, player.position);
      }).filter(value => value != null && Number.isFinite(Number(value))).map(Number);
      const total = values.length ? values.reduce((sum, value) => sum + value, 0) : null;
      const value = total == null ? null : total / values.length;
      const name = player.full_name || [player.first_name, player.last_name].filter(Boolean).join(' ') || playerId;
      results.push({
        playerId, name, position: player.position, team: scoringTeam, value,
        games: played, weeks,
      });
    }
    return results.sort((left, right) => left.name.localeCompare(right.name));
  }, [activePos, activeScoringSettings, defStatMode, drilldown, isGameStatMode, matchupFiltersApply,
    matchupWindow, players, rosterDataReady, rosteredPlayerIds, scheduleMap, seasonPlayerForm, statMode,
    unrosteredMatchupOnly, viewMode]);

  const drilldownGame = drilldown ? scheduleMap?.[drilldown.week]?.[drilldown.team] : null;
  const drilldownOpponent = drilldownGame?.opp?.toUpperCase() ?? null;
  // Away team first, like the dialog title.
  const drilldownTeams = drilldownGame?.home
    ? [drilldownOpponent, drilldown.team]
    : [drilldown?.team, drilldownOpponent];
  const upcomingPlayers = drilldown?.isFutureOpponent && !isGameStatMode;
  const statId = viewMode === 'offense' ? statMode : defStatMode;
  const selectedStat = (viewMode === 'offense' ? offenseStatModes : defenseStatModes).find(mode => mode.id === statId);
  const pointsDisplay = statId === 'pts' || statId === 'pts_allowed';
  const resultValueLabel = upcomingPlayers
    ? (pointsDisplay ? 'PPG' : FUTURE_STAT_AVERAGE_LABELS[statId] ?? 'Per game')
    : (selectedStat?.valueLabel ?? (pointsDisplay ? 'Pts' : selectedStat?.label ?? 'Pts'));
  const drilldownRows = (upcomingPlayers ? futureOpponentPlayers : drilldownPlayers).map(row => {
    const rawPlayer = players?.[row.playerId];
    const team = row.team ?? row.game?.team;
    const isTeamDefense = normDefPos(row.position) === 'DEF';
    const position = isTeamDefense ? 'DEF' : row.position;
    const seasonForm = seasonPlayerForm[row.playerId];
    const activityColumns = getHeatmapPlayerActivityColumns(row.position);
    const games = row.games ?? [{ ...row.game, entry: row.entry }];
    const averages = activityColumns.map(column => {
      const values = games.map(game => getHeatmapPlayerActivity(column, game.entry)).filter(value => value != null);
      return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    });
    const throughWeek = maxFantasyWeek;
    const firstWeek = matchupWindow === 'recent' ? row.weeks?.[0] ?? throughWeek : 1;
    const logGames = [];
    if (upcomingPlayers) {
      const inWindow = week => week >= firstWeek && week <= throughWeek;
      logGames.push(...seasonForm.games.filter(game => inWindow(game.week)));
      const playerWeeks = weeklyStats?.[row.playerId] ?? [];
      for (const entry of playerWeeks) {
        const week = Number(entry.week);
        if (!inWindow(week) || !isHeatmapInactiveWeek(entry)) continue;
        const gameTeam = getHeatmapPlayerGameTeam(entry, rawPlayer, playerWeeks);
        const scheduled = scheduleMap?.[week]?.[gameTeam];
        if (!isFinalScheduleGame(scheduled)) continue;
        logGames.push({
          week, team: gameTeam, opponent: scheduled.opp, isHome: scheduled.home, inactive: true,
        });
      }
      // Show the team's past bye in place so the gap does not read as missing stats.
      const playedWeeks = new Set(logGames.map(game => Number(game.week)));
      const windowWeeks = Array.from({ length: Math.max(0, throughWeek - firstWeek + 1) }, (_, index) => firstWeek + index);
      for (const week of getHeatmapPastByeWeeks(scheduleMap, team, windowWeeks)) {
        if (!playedWeeks.has(week)) logGames.push({ week, team, bye: true });
      }
    }
    return {
      ...row,
      team,
      position,
      isTeamDefense,
      rostered: rosterDataReady ? rosteredPlayerIds.has(row.playerId) : null,
      player: {
        ...rawPlayer, id: row.playerId, name: row.name, team, position,
        ...(isTeamDefense ? { teamLogoUrl: getBundledNflTeamLogoUrl(team) } : {}),
      },
      espnId: isTeamDefense ? null : rawPlayer?.espn_id ?? espnIdOverrides?.[row.playerId] ?? rawPlayer?.sourceIds?.espn,
      games, activityColumns, activity: averages[0] ?? null, tackles: averages[1] ?? null,
      seasonPoints: seasonForm?.seasonPoints ?? null,
      logGames, firstWeek, throughWeek,
      rank: seasonForm?.rank != null
        ? getPositionFilterLabel(seasonForm.position) + ' #' + seasonForm.rank + ' overall'
        : null,
      value: upcomingPlayers ? row.value : row.val,
      estimated: !isTeamDefense && row.teamSource === 'fallback',
    };
  });

  const openTeamDefenseStats = row => {
    handleDrilldownClose();
    onViewPlayer(row.team, {
      displayName: row.name,
      position: row.position,
      teamId: row.team,
      sleeperId: row.playerId,
    });
  };

  const handleFuturePlayerStatsClick = useCallback(async (playerId) => {
    if (!onViewPlayer) return;
    if (futurePlayerNavigationId) return;
    const token = futurePlayerNavigationTokenRef.current + 1;
    futurePlayerNavigationTokenRef.current = token;
    setFuturePlayerNavigationId(playerId);
    setFuturePlayerNavigationError(null);
    try {
      const playerMeta = await resolveStatisticsPlayerMetaFromSleeperId(playerId, players, espnIdOverrides);
      if (futurePlayerNavigationTokenRef.current !== token) return;
      if (!playerMeta) {
        const playerName = players?.[playerId]?.full_name || 'This player';
        setFuturePlayerNavigationError(`Couldn't open ${playerName}. No statistics profile is available yet.`);
        setFuturePlayerNavigationId(null);
        return;
      }
      onViewPlayer(playerMeta.id, playerMeta);
    } catch {
      if (futurePlayerNavigationTokenRef.current === token) {
        const playerName = players?.[playerId]?.full_name || 'This player';
        setFuturePlayerNavigationError(`Couldn't open ${playerName}. Try again in a moment.`);
      }
    } finally {
      if (futurePlayerNavigationTokenRef.current === token) setFuturePlayerNavigationId(null);
    }
  }, [espnIdOverrides, futurePlayerNavigationId, onViewPlayer, players]);

  // ── Game box score (Game Score stat mode) ─────────────────────────────────

  const gameBoxScore = useMemo(() => {
    if (!drilldown || !isGameStatMode) return null;
    if (!scheduleMap || !weeklyStats || !players) return null;
    const { team, week } = drilldown;
    const sched = scheduleMap?.[week]?.[team];
    if (!sched) return null;
    const opp = sched.opp?.toUpperCase();
    if (!opp) return null;

    const homeKnown = sched.home != null;
    // Broadcast convention: AWAY on left, HOME on right
    const leftTeam  = homeKnown ? (sched.home ? opp  : team) : team;
    const rightTeam = homeKnown ? (sched.home ? team : opp)  : opp;
    // Each team's score = how many points the other side allowed (ptsAgainst)
    const leftScore  = scheduleMap?.[week]?.[rightTeam]?.ptsAgainst ?? null;
    const rightScore = scheduleMap?.[week]?.[leftTeam]?.ptsAgainst  ?? null;

    const buildTeamData = (teamCode) => {
      const totals = { passYds: 0, rushYds: 0, tds: 0, int: 0, fum: 0, sacks: 0 };
      const performers = [];
      for (const [playerId, playerWeeks] of Object.entries(weeklyStats)) {
        const player = players[playerId];
        if (!player || !['QB','RB','WR','TE','K'].includes(player.position)) continue;
        const wEntry = playerWeeks.find(e => e.week === week);
        if (!wEntry) continue;
        if (!scheduleMap?.[week]?.[teamCode]) continue;
        const gameTeam = wEntry.team?.toUpperCase();
        let playerTeam = gameTeam;
        if (!playerTeam) {
          const enhanced = playerWeeks.find(e => e._teamSource === 'espn' && e.team);
          playerTeam = enhanced?.team?.toUpperCase() ?? player.team?.toUpperCase();
        }
        if (!playerTeam || playerTeam !== teamCode) continue;
        const tds = (wEntry.pass_td ?? 0) + (wEntry.rush_td ?? 0) + (wEntry.rec_td ?? 0) + (wEntry.ret_td ?? 0) + (wEntry.st_td ?? 0);
        totals.passYds += wEntry.pass_yd ?? 0;
        totals.rushYds += wEntry.rush_yd ?? 0;
        // Team TDs skip pass_td: each passing TD is already the receiver's rec_td.
        totals.tds += (wEntry.rush_td ?? 0) + (wEntry.rec_td ?? 0) + (wEntry.ret_td ?? 0) + (wEntry.st_td ?? 0);
        totals.int += wEntry.pass_int ?? 0;
        totals.fum += wEntry.fum_lost ?? 0;
        totals.sacks += wEntry.pass_sack ?? 0;
        const name = player.full_name || `${player.first_name ?? ''} ${player.last_name ?? ''}`.trim();
        const espnId = player.espn_id ?? espnIdOverrides?.[playerId];
        const passYds = wEntry.pass_yd ?? 0;
        const rushYds = wEntry.rush_yd ?? 0;
        const recYds  = wEntry.rec_yd  ?? 0;
        performers.push({
          name, position: player.position, playerId, espnId,
          passYds, rushYds, recYds, tds,
          passCmp: wEntry.pass_cmp ?? 0,
          passAtt: (wEntry.pass_cmp ?? 0) + (wEntry.pass_inc ?? 0),
          passInt: wEntry.pass_int ?? 0,
          rec:     wEntry.rec     ?? 0,
          // Sort key: dominant yardage for the position
          sortYds: passYds || (rushYds + recYds),
        });
      }
      performers.sort((a, b) => b.sortYds - a.sortYds);
      return { totals, performers: performers.slice(0, 4) };
    };

    return {
      leftTeam, rightTeam, leftScore, rightScore,
      separator: homeKnown ? '@' : 'vs',
      left: buildTeamData(leftTeam),
      right: buildTeamData(rightTeam),
    };
  }, [drilldown, isGameStatMode, scheduleMap, weeklyStats, players, espnIdOverrides]);

  // ── Render ─────────────────────────────────────────────────────────────────

  const loaded = blockingStat ? !!scheduleMap && blockingWeeks.status !== 'loading' : isGameStatMode ? !!scheduleMap : (viewMode === 'offense' ? !!offenseAllowedTable : !!defenseScoredTable);
  // The blocking views load on their own, so the filters must stay up while they do.
  const hasHeatmapData = Boolean(blockingStat) || baseRows.some((row) => Object.keys(row.weekPts).length > 0);
  const showAvg = statMode !== 'vegas_odds';
  const heatmapFilterLabelWidth = useMobilePreviewSheet ? MOBILE_FILTER_LABEL_WIDTH : HEATMAP_FILTER_LABEL_WIDTH;

  const heatmapStyles = useMemo(() => {
    const head = headStyle();
    const cell = cellStyle(false);
    const avgCell = cellStyle(true);
    return {
      table: {
        borderCollapse: 'separate',
        borderSpacing: 0,
        tableLayout: 'fixed',
        width: '100%',
        minWidth: `${teamColumnWidth + (fantasySeasonWeeks.length + 1) * metricColumnWidth}px`,
        fontSize: '11px',
      },
      teamCol: { width: `${teamColumnWidth}px` },
      stickyHead: stickyHeadStyleFor(teamColumnWidth),
      stickyBody: stickyBodyStyleFor(teamColumnWidth),
      head,
      sortableHead: { ...head, cursor: 'pointer', userSelect: 'none' },
      headerAvg: {
        color: 'var(--color-label-secondary)',
        fontWeight: 400,
        fontSize: 'var(--type-label)',
      },
      cell,
      avgCell,
    };
  }, [fantasySeasonWeeks.length, metricColumnWidth, teamColumnWidth]);

  const weekHeaders = useMemo(() => (
    fantasySeasonWeeks.map(week => ({
      week,
      avg: colAvgs[week] != null ? colAvgs[week].toFixed(1) : null,
    }))
  ), [colAvgs, fantasySeasonWeeks]);

  const weekGameCounts = useMemo(() => {
    const counts = {};
    for (const week of fantasySeasonWeeks) {
      counts[week] = scheduleMap ? Object.keys(scheduleMap[week] ?? {}).length : 0;
    }
    return counts;
  }, [fantasySeasonWeeks, scheduleMap]);

  const defStatModeHasStatKey = useMemo(
    () => Boolean(DEF_STAT_MODES.find(mode => mode.id === defStatMode)?.statKey),
    [defStatMode],
  );
  const activeStatModes = viewMode === 'offense' ? offenseStatModes : defenseStatModes;

  const heatmapRows = useMemo(() => rows.map(({ team, weekPts, avg }, idx) => {
    const rowBg = idx % 2 === 0 ? 'var(--color-bg)' : 'var(--color-fill)';
    const tc = TEAM_COLORS[TEAM_COLOR_KEY[team] ?? team.toLowerCase()];
    const teamHex = tc ? (darkMode ? (tc.darkPrimary ?? tc.primary) : tc.primary) : null;
    const colorAlpha = darkMode ? 0.55 : 0.90;
    const teamMeta = sortKey === 'team'
      ? (teamSort === 'conf'
        ? (TEAM_META[team]?.conf ?? '')
        : (teamSort === 'division' ? (TEAM_META[team]?.div ?? '') : ''))
      : '';
    const teamBg = teamHex ? blendColor(teamHex, colorAlpha, darkMode) : rowBg;
    const teamTextColor = teamHex ? getContrastColor(teamHex, colorAlpha, darkMode) : 'var(--color-label)';
    const teamCellStyle = {
      ...heatmapStyles.stickyBody,
      background: teamBg,
      color: teamTextColor,
    };
    const teamMetaStyle = {
      fontSize: 'var(--type-micro)',
      lineHeight: `${TEAM_META_LINE_HEIGHT}px`,
      height: `${TEAM_META_LINE_HEIGHT}px`,
      fontWeight: 500,
      color: teamTextColor === '#ffffff' ? 'rgba(255,255,255,0.72)' : 'var(--color-label-secondary)',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    };

    const cells = fantasySeasonWeeks.map((week) => {
      const pts = weekPts[week];
      const scheduleGame = scheduleMap?.[week]?.[team] ?? null;
      const played = scheduleGame != null;
      const matchesLoc = weekMatchesLocation(team, week);
      const isBye = weekGameCounts[week] > 0 && !played;
      const isFiltered = played && !matchesLoc;
      const isLiveGame = Number(week) === activeLiveWeek && liveGameTeams.has(team) && !isFiltered;
      const hasFutureOpponent = showFutureOpponents
        && scheduleGame?.opp
        && !isFinalScheduleGame(scheduleGame)
        && pts == null
        && !isFiltered;
      const clickable = (pts != null || hasFutureOpponent) && !isFiltered;
      const style = {
        ...heatmapStyles.cell,
        ...(isLiveGame ? {
          position: 'relative',
          // Reserve a small top corner for the marker while keeping the same
          // total vertical padding and fixed cell height.
          padding: `10px ${HEATMAP_METRIC_PAD_X}px 0px`,
        } : {}),
        background: pts != null && !isFiltered ? cellBg(pts, team, week) : rowBg,
        color: pts != null && !isFiltered ? '#000' : 'var(--color-label-secondary)',
        cursor: clickable ? 'pointer' : 'default',
      };

      if (pts != null && !isFiltered) {
        if (statMode === 'game_score') {
          const opp = scheduleMap?.[week]?.[team]?.opp?.toUpperCase();
          const ownScore = opp ? (scheduleMap?.[week]?.[opp]?.ptsAgainst ?? null) : null;
          const oppScore = Math.round(pts);
          return {
            week,
            clickable,
            style,
            kind: 'value',
            liveGame: isLiveGame,
            primary: ownScore != null ? `${Math.round(ownScore)}-${oppScore}` : fmtHeatmapNumber(pts),
            secondary: ownScore != null ? `${team}·${scheduleMap[week][team].opp}` : null,
          };
        }

        if (statMode === 'vegas_odds') {
          const oddsEntry = NFL_ODDS[ODDS_SEASON]?.[week]?.[team];
          return {
            week,
            clickable,
            style,
            kind: 'value',
            liveGame: isLiveGame,
            primary: vegasOddsView === 'ou' ? fmtSignedMargin(pts) : fmtSpreadLine(oddsEntry?.spread),
            secondary: vegasOddsView === 'ou'
              ? (oddsEntry?.total != null ? `O/U ${oddsEntry.total}` : null)
              : (scheduleMap?.[week]?.[team]?.opp ?? null),
          };
        }

        return {
          week,
          clickable,
          style,
          kind: 'value',
          liveGame: isLiveGame,
          primary: viewMode === 'defense' && defStatModeHasStatKey
            ? fmtHeatmapNumber(pts)
            : pts.toFixed(1),
          secondary: scheduleMap?.[week]?.[team]?.opp ?? null,
        };
      }

      if (hasFutureOpponent) {
        const opponent = String(scheduleGame.opp).toUpperCase();
        const location = scheduleGame.home === true ? 'vs' : scheduleGame.home === false ? '@' : opponent;
        const matchupRating = !isGameStatMode && activePos !== 'ALL'
          ? matchupRatings?.[week]?.[team]?.[activePos]
          : null;
        const matchupLabel = scheduleGame.home == null
          ? `${team} and ${opponent}`
          : `${team} ${scheduleGame.home === false ? 'at' : 'vs'} ${opponent}`;
        const sampleLabel = matchupWindow === 'recent' ? 'Last 4 completed games' : 'Season to date';
        const positionLabel = activePosLabel;
        const matchupPositionLabel = viewMode === 'defense'
          ? (activePos === 'DEF' ? 'D/ST' : `IDP ${positionLabel}`)
          : positionLabel;
        const pointsAllowedPositionLabel = activePos === 'DEF'
          ? 'opposing D/STs'
          : `opposing IDP ${positionLabel} players`;
        const title = matchupRating
          ? [
              `Week ${week} · ${matchupLabel}`,
              viewMode === 'offense'
                ? `${team} ${positionLabel} offense ranks ${formatOrdinalRank(matchupRating.teamRank)} by fantasy points scored (${matchupRating.teamAverage.toFixed(1)} PPG)`
                : `${team} ${matchupPositionLabel} ranks ${formatOrdinalRank(matchupRating.teamRank)} by fantasy points scored (${matchupRating.teamAverage.toFixed(1)} PPG)`,
              viewMode === 'offense'
                ? `${opponent} defense vs ${positionLabel}: ranks ${formatOrdinalRank(matchupRating.defenseRank)} by points allowed (${matchupRating.opponentPointsAllowedAverage.toFixed(1)} PPG)`
                : `${opponent} offense ranks ${formatOrdinalRank(matchupRating.opponentPointsAllowedRank)} by fantasy points allowed to ${pointsAllowedPositionLabel} (${matchupRating.opponentPointsAllowedAverage.toFixed(1)} PPG; 1st allows most)`,
              `${formatOrdinalRank(matchupRating.rank)} most favorable matchup for ${matchupPositionLabel} in Week ${week}`,
              `Sample: ${sampleLabel}`,
            ].join('\n')
          : `Week ${week} · ${matchupLabel}`;
        return {
          week,
          clickable,
          style,
          kind: 'opponent',
          liveGame: isLiveGame,
          primary: matchupRating ? `#${matchupRating.rank}` : location,
          secondary: scheduleGame.home == null
            ? null
            : matchupRating
              ? `${location} ${opponent}`
              : opponent,
          title,
        };
      }

      return {
        week,
        clickable: false,
        style,
        liveGame: isLiveGame,
        // A missing stat/schedule entry is still a real week column. Keep it
        // visible as an unknown value on every viewport; valued cells and
        // explicitly shown future matchups remain drilldown targets.
        kind: isBye ? 'bye' : isFiltered ? 'filtered' : played ? 'dash' : 'empty',
      };
    });

    const avgCell = showAvg
      ? {
          style: {
            ...heatmapStyles.avgCell,
            background: avg != null ? cellBg(avg, team, null) : rowBg,
            color: avg != null ? '#000' : 'var(--color-label)',
          },
          value: avg != null ? avg.toFixed(LINE_HEATMAP_STATS[blockingStat]?.dp ?? 2) : '—',
        }
      : {
          style: {
            ...heatmapStyles.cell,
            background: rowBg,
          },
          value: null,
        };

    return {
      team,
      logoUrl: getBundledNflTeamLogoUrl(team),
      teamMeta,
      teamCellStyle,
      teamMetaStyle,
      cells,
      avgCell,
    };
  }), [
    blockingStat,
    cellBg,
    darkMode,
    defStatModeHasStatKey,
    fantasySeasonWeeks,
    heatmapStyles,
    rows,
    scheduleMap,
    showFutureOpponents,
    matchupRatings,
    matchupWindow,
    activePos,
    activePosLabel,
    isGameStatMode,
    showAvg,
    sortKey,
    statMode,
    teamSort,
    vegasOddsView,
    viewMode,
    weekGameCounts,
    weekMatchesLocation,
    activeLiveWeek,
    liveGameTeams,
  ]);

  const activeStatLabel = useMemo(() => {
    if (viewMode === 'offense' || SHARED_GAME_STAT_MODES.has(statMode)) {
      return offenseStatModes.find(mode => mode.id === statMode)?.label ?? 'Fantasy Pts';
    }
    return defenseStatModes.find(mode => mode.id === defStatMode)?.label ?? 'Fantasy Pts';
  }, [defStatMode, defenseStatModes, offenseStatModes, statMode, viewMode]);

  const activeLocationLabel = useMemo(() => (
    [{ id: 'all', label: 'All' }, { id: 'home', label: 'Home' }, { id: 'away', label: 'Away' }]
      .find(option => option.id === locationFilter)?.label ?? 'All'
  ), [locationFilter]);

  const activeScopeLabel = useMemo(() => (
    HEATMAP_SCOPES.find(scope => scope.id === heatmapScope)?.label ?? 'Overall'
  ), [heatmapScope]);

  const mobileFilterSummary = useMemo(() => {
    const phaseLabel = viewMode === 'defense' ? 'Defense' : 'Offense';
    const positionLabel = activePos === 'ALL' ? 'All' : activePosCode;
    const summary = [
      { id: 'phase', label: phaseLabel },
      { id: 'position', label: positionLabel },
      { id: 'stat', label: activeStatLabel },
      { id: 'location', label: activeLocationLabel },
      { id: 'scope', label: activeScopeLabel },
    ];
    if (statMode === 'vegas_odds') {
      summary.push({ id: 'odds-result', label: vegasOddsView === 'ou' ? 'O/U' : 'Spread' });
    }
    if (showFutureOpponents) {
      summary.push({ id: 'future-opponents', label: 'Future Opponents' });
    }
    if (!isGameStatMode && activePos !== 'ALL') {
      summary.push({ id: 'matchup-window', label: matchupWindow === 'recent' ? 'Matchup L4' : 'Matchup YTD' });
    }
    if (matchupFiltersApply && capMatchupOutliers) summary.push({ id: 'cap-outliers', label: 'Cap Outliers' });
    if (matchupFiltersApply && unrosteredMatchupOnly) summary.push({ id: 'unrostered', label: 'Unrostered' });
    if (matchupFiltersApply && includeOutMatchupPlayers) summary.push({ id: 'include-out', label: 'Include Out' });
    return summary;
  }, [activePosCode, capMatchupOutliers, includeOutMatchupPlayers, matchupFiltersApply, unrosteredMatchupOnly, activeLocationLabel, activePos, activeScopeLabel, activeStatLabel, isGameStatMode, matchupWindow, showFutureOpponents, statMode, vegasOddsView, viewMode]);

  const showFilterPanel = filtersOpen;

  useEffect(() => {
    if (!loaded) return;
    computeGridMaxHeight();
  }, [loaded, computeGridMaxHeight]);

  return (
    <div className="page-frame-workbench lg:-mx-8">
      {hasHeatmapData && <div ref={filterBarRef} className="companion-heatmap-filter-bar px-4 sm:px-6 lg:px-8 pb-3">
        <div className="companion-heatmap-filter-summary">
          <CompanionSelectorButton
            active={filtersOpen}
            className="companion-filter-toggle companion-heatmap-filter-toggle"
            size="xs"
            data-tour="heatmap-future-opponents-filters"
            onClick={() => setFiltersOpen(open => !open)}
            aria-label={filtersOpen ? 'Hide Filters' : 'Show Filters'}
            title={filtersOpen ? 'Hide heatmap filters' : 'Show heatmap filters'}
            aria-expanded={filtersOpen}
            aria-controls="companion-heatmap-filter-panel"
          >
            <FunnelSimpleIcon size={20} weight={filtersOpen ? 'fill' : 'regular'} aria-hidden="true" />
            <span>Filters</span>
            <span className="companion-filter-toggle__summary" aria-hidden="true">
              <span className="sr-only">
                {mobileFilterSummary.map(item => (
                  <span key={item.id} className="companion-heatmap-filter-summary__chip">{item.label}</span>
                ))}
              </span>
              {mobileFilterSummary.map(item => item.label).join(' · ')}
            </span>
          </CompanionSelectorButton>
          {statMode === 'vegas_odds' && (
            <div className="relative shrink-0">
              <button
                className="companion-heatmap-odds-info w-5 h-5 rounded-full flex items-center justify-center text-[length:var(--type-label)] font-bold"
                style={{ background: 'var(--color-fill)', color: 'var(--color-label-tertiary)' }}
                onMouseEnter={() => setVegasInfoOpen(true)}
                onMouseLeave={() => setVegasInfoOpen(false)}
                onClick={() => setVegasInfoOpen(v => !v)}
                aria-label="Odds data info"
              >
                i
              </button>
              {vegasInfoOpen && (
                <div
                  className="absolute bottom-full right-0 mb-2 z-20 rounded-lg p-2.5 text-xs leading-relaxed"
                  style={{
                    background: 'var(--color-bg-secondary)',
                    border: '1px solid var(--color-separator)',
                    color: 'var(--color-label-secondary)',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.18)',
                    width: '280px',
                  }}
                >
                  {vegasOddsView === 'ou'
                    ? `Odds via nflverse · ${ODDS_SEASON} season · margin shown is actual total − O/U line (+ = over, − = under)`
                    : `Odds via nflverse · ${ODDS_SEASON} season · spread shown is from each team's perspective (− = favored)`}
                </div>
              )}
            </div>
          )}
        </div>

        {showFilterPanel && (
          <div id="companion-heatmap-filter-panel" className="companion-heatmap-filter-panel">
            <div className="companion-heatmap-filter-groups">
            <FilterGroup label="Phase" labelWidth={heatmapFilterLabelWidth}>
              {[{ id: 'offense', label: 'Offense' }, { id: 'defense', label: 'Defense' }].map(m => {
                return (
                  <Btn
                    key={m.id}
                    active={viewMode === m.id}
                    onClick={() => { setViewMode(m.id); resetSort(); }}
                  >
                    {m.label}
                  </Btn>
                );
              })}
            </FilterGroup>

            <FilterGroup label="Position" labelWidth={heatmapFilterLabelWidth}>
              {activePositions.map(p => {
                const disabled = POSITIONLESS_GAME_STAT_MODES.has(statMode) || Boolean(blockingStat);
                return (
                  <Btn
                    key={p}
                    active={!disabled && activePos === p}
                    disabled={disabled}
                    title={disabled ? 'Position filters are not used for blocking, score, or odds views.' : undefined}
                    onClick={() => { setActivePos(p); resetSort(); }}
                  >
                    {getPositionFilterLabel(p)}
                  </Btn>
                );
              })}
            </FilterGroup>

          {receiverRoleApplies && (
            <FilterGroup label="Receivers" labelWidth={heatmapFilterLabelWidth}>
              {[['all', 'All'], ...Object.entries(RECEIVER_ROLE_LABELS)].map(([id, label]) => (
                <Btn key={id} active={receiverRole === id} onClick={() => setReceiverRole(id)}>{label}</Btn>
              ))}
            </FilterGroup>
          )}

          <FilterGroup label="Stat" labelWidth={heatmapFilterLabelWidth}>
            {activeStatModes.map(m => {
              const sharedGameStat = SHARED_GAME_STAT_MODES.has(m.id);
              const active = sharedGameStat || viewMode === 'offense'
                ? statMode === m.id
                : !isGameStatMode && defStatMode === m.id;
              return (
                <Btn
                  key={m.id}
                  active={active}
                  onClick={() => {
                    if (viewMode === 'offense' || sharedGameStat) {
                      setStatMode(m.id);
                    } else {
                      setStatMode('pts');
                      setDefStatMode(m.id);
                    }
                    resetSort();
                  }}
                >
                  {m.label}
                </Btn>
              );
            })}
          </FilterGroup>

          <FilterGroup label="Location" labelWidth={heatmapFilterLabelWidth}>
            {[{ id: 'all', label: 'All' }, { id: 'home', label: 'Home' }, { id: 'away', label: 'Away' }].map(opt => (
              <Btn key={opt.id} active={locationFilter === opt.id} onClick={() => setLocationFilter(opt.id)}>
                {opt.label}
              </Btn>
            ))}
          </FilterGroup>

          <FilterGroup label="Schedule" labelWidth={heatmapFilterLabelWidth}>
            <Btn
              active={showFutureOpponents}
              onClick={() => setShowFutureOpponents(show => !show)}
              title="Show upcoming matchups in empty week cells"
            >
              Future Opponents
            </Btn>
          </FilterGroup>

          {!isGameStatMode && (
            <FilterGroup label="Matchup Stats" labelWidth={heatmapFilterLabelWidth}>
              <MatchupWindowButtons window={matchupWindow} onChange={setMatchupWindow} />
            </FilterGroup>
          )}

          {matchupFiltersApply && (
            <FilterGroup label="Matchup Filters" labelWidth={heatmapFilterLabelWidth}>
              <Btn
                active={capMatchupOutliers}
                onClick={() => setCapMatchupOutliers(enabled => !enabled)}
                title="Cap player-game scores at the position average plus two standard deviations for future matchup calculations. Historical game cells remain unchanged."
              >
                Cap Outliers
              </Btn>
              <Btn
                active={unrosteredMatchupOnly}
                disabled={!rosterDataReady && !unrosteredMatchupOnly}
                onClick={() => setUnrosteredMatchupOnly(enabled => !enabled)}
                title={rosterDataReady
                  ? 'Rank future matchups using players currently unrostered in this league; team scored and allowed totals still include all players.'
                  : 'League rosters must be available to filter unrostered players.'}
              >
                Unrostered
              </Btn>
              <Btn
                active={includeOutMatchupPlayers}
                onClick={() => setIncludeOutMatchupPlayers(enabled => !enabled)}
                title="Count players ruled out, on injured reserve, or suspended in future matchup calculations. Opponent allowed totals always include all players."
              >
                Include Out
              </Btn>
            </FilterGroup>
          )}

          <FilterGroup label="Color" labelWidth={heatmapFilterLabelWidth}>
            {HEATMAP_SCOPES.map(s => {
              const disabled = statMode === 'vegas_odds';
              return (
                <Btn
                  key={s.id}
                  active={!disabled && heatmapScope === s.id}
                  disabled={disabled}
                  title={disabled ? 'Odds use covered/missed colors instead of heatmap color scales.' : undefined}
                  onClick={() => setHeatmapScope(s.id)}
                >
                  {s.label}
                </Btn>
              );
            })}
          </FilterGroup>

          {favoriteTeam && (
            <FilterGroup label="Theme" labelWidth={heatmapFilterLabelWidth} className="companion-heatmap-filter-group--theme">
              <Btn active={useTeamColors} onClick={() => setUseTeamColors(v => !v)}>
                {favoriteTeam.toUpperCase()} Colors
              </Btn>
            </FilterGroup>
          )}

          <FilterGroup label="Result" labelWidth={heatmapFilterLabelWidth}>
            {[
              { id: 'spread', label: 'Spread' },
              { id: 'ou', label: 'O/U' },
            ].map(opt => {
              const disabled = statMode !== 'vegas_odds';
              return (
                <Btn
                  key={opt.id}
                  active={!disabled && vegasOddsView === opt.id}
                  disabled={disabled}
                  title={disabled ? 'Choose the Spread stat to use result filters.' : undefined}
                  onClick={() => setVegasOddsView(opt.id)}
                >
                  {opt.label}
                </Btn>
              );
              })}
            </FilterGroup>
            </div>
          </div>
        )}
      </div>}

      <SeasonHintBanner isEmpty={!statsLoading && !hasHeatmapData} className="mx-4 mb-3" />

      {/* Loading motion: shared skeleton -> reveal handoff, on the `fade`
          entrance. The heatmap grid scrolls under sticky week headers, and a
          transform-based entrance would make the animating wrapper their
          containing block for the length of the reveal. Opacity alone does not.
          Knobs and definitions: docs/Loading Motion.md. Sorting is not part of
          resetKey: a new resetKey remounts the content, which would reset the
          grid's sideways scroll and push later weeks off screen. */}
      <LoadingSwap
        loading={!loaded}
        navigationScope={`heatmap:${selectedLeagueId}:${season}`}
        entrance="fade"
        resetKey={league?.league_id ?? ''}
        skeleton={(
          <div className="px-4">
            <SkeletonRows count={1} height="18rem" />
          </div>
        )}
      >
        {blockingStat && blockingWeeks.status === 'error' ? (
          <div className="companion-heatmap-blocking-empty" role="status">{blockingWeeks.error}</div>
        ) : <div className="companion-heatmap-scroll-frame">
          <div
            ref={setTableContainerRef}
            className="companion-heatmap-table-scroller"
            data-tour="heatmap-weekly-grid"
            style={{
              overflowX: 'auto',
              overflowY: 'auto',
              maxHeight: gridMaxHeight,
              WebkitOverflowScrolling: 'touch',
              overscrollBehaviorX: 'contain',
              width: '100%',
            }}
          >
            <HeatmapTable
              rows={heatmapRows}
              weekHeaders={weekHeaders}
              showAvg={showAvg}
              styles={heatmapStyles}
              teamSort={teamSort}
              sortKey={sortKey}
              sortDir={sortDir}
              onSort={handleSort}
              onTeamSortChange={handleTeamSortChange}
              onCellDrilldown={handleCellDrilldown}
            />
          </div>
        </div>}
      </LoadingSwap>

      {/* Drilldown modal */}
      {drilldown && (
        <Modal
          onClose={handleDrilldownClose}
          mobileSheet={useMobilePreviewSheet}
          ariaLabel="Heatmap drilldown"
          containerClassName="companion-heatmap-drilldown-panel"
        >
          <div className="companion-heatmap-drilldown-heading">
            <button
              type="button"
              className="companion-heatmap-drilldown-close"
              onClick={handleDrilldownClose}
              aria-label="Close heatmap drilldown"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
            {/* Header */}
            {(() => {
              const sched = scheduleMap?.[drilldown.week]?.[drilldown.team];
              const opp = sched?.opp;
              const homeKnown = sched?.home != null;
              const homeTeam = homeKnown ? (sched.home ? drilldown.team : opp) : null;
              const awayTeam = homeKnown ? (sched.home ? opp : drilldown.team) : null;
              const firstTeam = awayTeam ?? drilldown.team;
              const secondTeam = homeTeam ?? opp;
              return (
                <>
                  <div className="companion-heatmap-drilldown-hero" style={{
                    '--heatmap-away': getTeamPalette(firstTeam)?.primary,
                    '--heatmap-home': getTeamPalette(secondTeam)?.primary,
                  }}>
                    <div className="companion-heatmap-drilldown-week">Week {drilldown.week}</div>
                    <div className="companion-heatmap-drilldown-matchup">
                      {firstTeam && <img src={getBundledNflTeamLogoUrl(firstTeam)} width="40" height="40" alt="" />}
                      <span className="companion-heatmap-drilldown-matchup-team">{firstTeam}</span>
                      <span className="companion-heatmap-drilldown-matchup-sep">{homeKnown ? '@' : 'v'}</span>
                      <span className="companion-heatmap-drilldown-matchup-team">{secondTeam ?? '—'}</span>
                      {secondTeam && <img src={getBundledNflTeamLogoUrl(secondTeam)} width="40" height="40" alt="" />}
                    </div>
                    {(!isGameStatMode || blockingStat) && (
                      <div className="companion-heatmap-drilldown-subtitle">
                        {blockingStat ? 'Offensive line' : <>{activePos === 'ALL' ? (viewMode === 'offense' ? 'All positions' : 'All defense') : activePosLabel}
                        {' · '}{selectedStat?.label}</>}
                      </div>
                    )}
                  </div>
                  {/* Vegas odds line — shown directly under the team row */}
                  {statMode === 'vegas_odds' && ODDS_SEASON && awayTeam && homeTeam && (() => {
                    const fmtSpread = (s) => {
                      if (s == null) return null;
                      const n = s % 1 === 0 ? String(Math.round(s)) : s.toFixed(1);
                      return s > 0 ? `+${n}` : n;
                    };
                    const awayEntry = NFL_ODDS[ODDS_SEASON]?.[drilldown.week]?.[awayTeam];
                    const homeEntry = NFL_ODDS[ODDS_SEASON]?.[drilldown.week]?.[homeTeam];
                    if (!awayEntry && !homeEntry) return null;
                    // scores: each team's points = the opponent's ptsAgainst
                    const awayScore = scheduleMap?.[drilldown.week]?.[homeTeam]?.ptsAgainst ?? null;
                    const homeScore = scheduleMap?.[drilldown.week]?.[awayTeam]?.ptsAgainst ?? null;
                    const coverResult = (spread, teamScore, oppScore) => {
                      if (spread == null || teamScore == null || oppScore == null) return null;
                      const margin = (teamScore - oppScore) + spread;
                      if (margin > 0) return { text: 'Covered',       color: 'rgb(30,155,55)' };
                      if (margin < 0) return { text: "Didn't cover",  color: 'rgb(200,35,35)' };
                      return               { text: 'Push',            color: 'var(--color-label-secondary)' };
                    };
                    const awayResult = coverResult(awayEntry?.spread, awayScore, homeScore);
                    const homeResult = coverResult(homeEntry?.spread, homeScore, awayScore);
                    const total    = awayEntry?.total ?? homeEntry?.total;
                    const totalPts = awayScore != null && homeScore != null ? awayScore + homeScore : null;
                    const ouResult = total != null && totalPts != null
                      ? (totalPts > total ? 'Over' : totalPts < total ? 'Under' : 'Push')
                      : null;
                    return (
                      <div style={{ marginTop: 8 }}>
                        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'baseline', gap: 5, fontSize: 'var(--type-label)', flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700, color: 'var(--color-label)' }}>
                            {awayTeam} {fmtSpread(awayEntry?.spread) ?? '—'}
                          </span>
                          <span style={{ color: 'var(--color-label-tertiary)' }}>·</span>
                          <span style={{ color: 'var(--color-label-secondary)' }}>O/U {total ?? '—'}</span>
                          <span style={{ color: 'var(--color-label-tertiary)' }}>·</span>
                          <span style={{ fontWeight: 700, color: 'var(--color-label)' }}>
                            {fmtSpread(homeEntry?.spread) ?? '—'} {homeTeam}
                          </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6, fontSize: 'var(--type-label)', marginTop: 3, flexWrap: 'wrap' }}>
                          {awayResult && <span style={{ fontWeight: 600, color: awayResult.color }}>{awayResult.text}</span>}
                          {ouResult && (
                            <>
                              <span style={{ color: 'var(--color-label-tertiary)' }}>·</span>
                              <span style={{ color: 'var(--color-label-secondary)' }}>
                                {ouResult}{totalPts != null ? ` (${totalPts} pts)` : ''}
                              </span>
                            </>
                          )}
                          {homeResult && (
                            <>
                              <span style={{ color: 'var(--color-label-tertiary)' }}>·</span>
                              <span style={{ fontWeight: 600, color: homeResult.color }}>{homeResult.text}</span>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </>
              );
            })()}
          </div>

          <div className="companion-heatmap-drilldown-content">
            {!isGameStatMode && (
              <FilterGroup label="Matchup stats" className="companion-heatmap-drilldown-filter">
                <MatchupWindowButtons window={matchupWindow} onChange={setMatchupWindow} />
                {upcomingPlayers && matchupFiltersApply && (
                  <Btn active={unrosteredMatchupOnly} disabled={!rosterDataReady}
                    onClick={() => setUnrosteredMatchupOnly(value => !value)}>
                    Unrostered
                  </Btn>
                )}
                {upcomingPlayers && matchupFiltersApply && (
                  <Btn active={includeOutMatchupPlayers}
                    onClick={() => setIncludeOutMatchupPlayers(value => !value)}>
                    Include Out
                  </Btn>
                )}
              </FilterGroup>
            )}
            {blockingStat ? (drilldown.isFutureOpponent
              ? <HeatmapLineDetails team={drilldown.team} season={season} emptyText="No offensive line grades yet." />
              : <HeatmapBlockingGame teams={drilldownTeams} week={drilldown.week} blocking={blockingTable} />
            ) : drilldown.isFutureOpponent && !isGameStatMode ? (
              <>
                {matchupPointsMode && activePos !== 'ALL' && (() => {
                  const opponent = scheduleMap?.[drilldown.week]?.[drilldown.team]?.opp?.toUpperCase();
                  const scoringTeam = isFantasyPointsAllowed ? opponent : drilldown.team;
                  const defendingTeam = isFantasyPointsAllowed ? drilldown.team : opponent;
                  const rating = matchupRatings?.[drilldown.week]?.[scoringTeam]?.[activePos];
                  if (!rating || !scoringTeam || !defendingTeam) return null;
                  const stats = [
                    {
                      key: 'scored',
                      label: `${scoringTeam} ${activePosCode} scored`,
                      value: rating.teamAverage,
                      rank: formatDirectionalRank(rating.teamRank, rating.rankedTeamCount, 'most', 'fewest'),
                    },
                    {
                      key: 'allowed',
                      label: `${defendingTeam} allowed to ${activePosCode}`,
                      value: rating.opponentPointsAllowedAverage,
                      rank: formatDirectionalRank(rating.opponentPointsAllowedRank, rating.rankedOpponentCount, 'most', 'fewest'),
                    },
                  ];
                  const upcoming = rating.upcomingMatchups ?? [];
                  const adjusted = adjustedDefenseFor(playInsights, defendingTeam, activePos);
                  const scheduleRank = formatDirectionalRank(rating.scheduleRank, rating.scheduleRankedTeamCount, 'easiest', 'hardest');
                  return (
                    <div className="companion-heatmap-drilldown-summary">
                      <dl className="companion-heatmap-drilldown-stats">
                        {stats.map(stat => (
                          <div key={stat.key} className="companion-heatmap-drilldown-stat">
                            <dt>{stat.label}</dt>
                            <dd>
                              <span className="companion-heatmap-drilldown-stat-value">{stat.value.toFixed(1)} <small>PPG</small></span>
                              {stat.rank && <span className="companion-heatmap-drilldown-stat-rank">{stat.rank} in NFL</span>}
                            </dd>
                          </div>
                        ))}
                        {adjusted && (
                          <div className="companion-heatmap-drilldown-stat is-adjusted">
                            <dt>{defendingTeam} {adjusted.label}, adjusted</dt>
                            <dd>
                              <span className="companion-heatmap-drilldown-stat-value">{formatAdjusted(adjusted.value)}</span>
                              <span className="companion-heatmap-drilldown-stat-rank">{describeDefenseRank(adjusted.rank, adjusted.count)} in NFL</span>
                            </dd>
                          </div>
                        )}
                        {upcoming.length > 0 && (
                          <div className="companion-heatmap-drilldown-schedule">
                            <dt>{scoringTeam} {activePosCode} upcoming schedule</dt>
                            {scheduleRank && <dd className="companion-heatmap-drilldown-schedule-rank">{scheduleRank}</dd>}
                            <dd className="companion-heatmap-drilldown-schedule-weeks">
                            <ol className="companion-heatmap-drilldown-schedule-strip" aria-label={`${scoringTeam} ${activePosCode} matchup rank by week`}>
                              {upcoming.map(game => {
                                if (game.bye) {
                                  return (
                                    <li key={game.week} className="companion-heatmap-drilldown-schedule-chip is-bye">
                                      <span>W{game.week}</span>
                                      <strong>BYE</strong>
                                    </li>
                                  );
                                }
                                const percentile = game.rank != null && game.rankCount > 1
                                  ? (game.rank - 1) / (game.rankCount - 1)
                                  : null;
                                const tone = percentile == null ? '' : percentile < 0.3 ? ' is-favorable'
                                  : percentile < 0.7 ? ' is-mixed' : ' is-unfavorable';
                                const location = game.home === false ? '@' : game.home === true ? 'vs' : '';
                                return (
                                  <li
                                    key={game.week}
                                    className={'companion-heatmap-drilldown-schedule-chip' + tone}
                                    title={game.rank != null
                                      ? `Week ${game.week} ${location} ${game.opponent}: ${formatOrdinalRank(game.rank)} most favorable ${activePosCode} matchup`
                                      : `Week ${game.week} ${location} ${game.opponent}`}
                                  >
                                    <span>W{game.week}</span>
                                    {game.opponent && <img src={getBundledNflTeamLogoUrl(game.opponent)} width="22" height="22" alt="" loading="lazy" />}
                                    <strong>{game.rank != null ? `#${game.rank}` : '—'}</strong>
                                    <span>{location ? `${location === 'vs' ? '' : '@'}${game.opponent}` : game.opponent}</span>
                                  </li>
                                );
                              })}
                            </ol>
                            </dd>
                          </div>
                        )}
                      </dl>
                      {isFantasyPointsAllowed && (
                        <div className="companion-heatmap-drilldown-summary-note">Grid rank reflects {drilldown.team}'s matchup.</div>
                      )}
                    </div>
                  );
                })()}
                {viewMode === 'offense' && activePos !== 'K' && (
                  <HeatmapLineDetails
                    team={isFantasyPointsAllowed ? drilldownOpponent : drilldown.team}
                    season={season}
                  />
                )}
                {futurePlayerNavigationId && (
                  <div aria-live="polite" style={{ fontSize: 'var(--type-label)', color: 'var(--color-label-secondary)', padding: '0 0 10px' }}>
                    Opening {players?.[futurePlayerNavigationId]?.full_name || 'player'} statistics…
                  </div>
                )}
                {futurePlayerNavigationError && (
                  <div role="alert" style={{ fontSize: 'var(--type-label)', color: 'var(--color-label-secondary)', padding: '0 0 10px' }}>
                    {futurePlayerNavigationError}
                  </div>
                )}
                {futureOpponentPlayers.length === 0 ? (
                  <div style={{ fontSize: 'var(--type-label)', color: 'var(--color-label-tertiary)', padding: '8px 0 16px' }}>
                    {matchupFiltersApply && unrosteredMatchupOnly && !rosterDataReady
                      ? 'League rosters are unavailable.'
                      : matchupFiltersApply && unrosteredMatchupOnly
                        ? 'No unrostered players at this position are listed for this team.'
                        : 'No players at this position are listed for this team.'}
                  </div>
                ) : (
                  <HeatmapPlayerResults
                    key={drilldown.team + ':' + drilldown.week}
                    rows={drilldownRows}
                    season={Number(league?.season ?? season)}
                    upcoming
                    valueLabel={resultValueLabel}
                    darkMode={darkMode}
                    canOpenStats={Boolean(onViewPlayer)}
                    openingId={futurePlayerNavigationId}
                    onOpenStats={row => {
                      if (row.isTeamDefense) openTeamDefenseStats(row);
                      else void handleFuturePlayerStatsClick(row.playerId);
                    }}
                  />
                )}
              </>
            ) : isGameStatMode ? (
              /* ── Box Score ── */
              gameBoxScore ? (
                <>
                  {/* Score */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16 }}>
                    <div style={{ textAlign: 'center', flex: 1 }}>
                      <div style={{ fontSize: 'clamp(26px, 8vw, 36px)', fontWeight: 900, color: 'var(--color-label)', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
                        {gameBoxScore.leftScore ?? '—'}
                      </div>
                      <div style={{ fontSize: 'var(--type-label)', fontWeight: 700, color: 'var(--color-label-secondary)', marginTop: 4 }}>{gameBoxScore.leftTeam}</div>
                    </div>
                    <div style={{ fontSize: 'var(--type-meta)', color: 'var(--color-label-tertiary)', flexShrink: 0 }}>
                      {gameBoxScore.separator}
                    </div>
                    <div style={{ textAlign: 'center', flex: 1 }}>
                      <div style={{ fontSize: 'clamp(26px, 8vw, 36px)', fontWeight: 900, color: 'var(--color-label)', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
                        {gameBoxScore.rightScore ?? '—'}
                      </div>
                      <div style={{ fontSize: 'var(--type-label)', fontWeight: 700, color: 'var(--color-label-secondary)', marginTop: 4 }}>{gameBoxScore.rightTeam}</div>
                    </div>
                  </div>

                  {/* Team stat comparison */}
                  <div style={{
                    display: 'grid', gridTemplateColumns: '1fr auto 1fr',
                    gap: '3px 8px', marginBottom: 16, fontSize: 'var(--type-label)',
                    padding: '10px 12px', borderRadius: 10, background: 'var(--color-fill)',
                  }}>
                    {[
                      { label: 'Pass Yds',  l: gameBoxScore.left.totals.passYds, r: gameBoxScore.right.totals.passYds },
                      { label: 'Rush Yds',  l: gameBoxScore.left.totals.rushYds, r: gameBoxScore.right.totals.rushYds },
                      { label: 'TDs',       l: gameBoxScore.left.totals.tds,     r: gameBoxScore.right.totals.tds     },
                      { label: 'INT',       l: gameBoxScore.left.totals.int,     r: gameBoxScore.right.totals.int     },
                      { label: 'Fum Lost',  l: gameBoxScore.left.totals.fum,     r: gameBoxScore.right.totals.fum     },
                      { label: 'Sacked',    l: gameBoxScore.left.totals.sacks,   r: gameBoxScore.right.totals.sacks   },
                    ].map(({ label, l, r }) => (
                      <Fragment key={label}>
                        <div style={{ textAlign: 'right', fontWeight: 700, color: 'var(--color-label)' }}>{l}</div>
                        <div style={{ textAlign: 'center', color: 'var(--color-label-tertiary)' }}>{label}</div>
                        <div style={{ textAlign: 'left', fontWeight: 700, color: 'var(--color-label)' }}>{r}</div>
                      </Fragment>
                    ))}
                  </div>

                  {/* Top performers per team */}
                  {[
                    { teamCode: gameBoxScore.leftTeam, data: gameBoxScore.left },
                    { teamCode: gameBoxScore.rightTeam, data: gameBoxScore.right },
                  ].map(({ teamCode, data }) => (
                    <div key={teamCode} style={{ marginBottom: 12, textAlign: 'left' }}>
                      <div style={{ fontSize: 'var(--type-label)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--color-label-tertiary)', marginBottom: 6 }}>
                        {teamCode} Leaders
                      </div>
                      {data.performers.length === 0 ? (
                        <div style={{ fontSize: 'var(--type-label)', color: 'var(--color-label-tertiary)', padding: '4px 0' }}>No data</div>
                      ) : data.performers.map(({ name, position, passYds, rushYds, recYds, tds, passCmp, passAtt, passInt, rec, playerId, espnId }, i) => {
                        const canNav = !!(onViewPlayer && espnId);
                        const teamId = players?.[playerId]?.team?.toUpperCase();
                        let statLine = '';
                        if (position === 'QB') {
                          const parts = [];
                          if (passAtt > 0) parts.push(`${passCmp}/${passAtt}, ${passYds} yds`);
                          if (tds > 0) parts.push(`${tds} TD`);
                          if (passInt > 0) parts.push(`${passInt} INT`);
                          if (rushYds > 0) parts.push(`${rushYds} rush yds`);
                          statLine = parts.join(', ');
                        } else if (position === 'RB') {
                          const parts = [];
                          if (rushYds > 0) parts.push(`${rushYds} rush yds`);
                          if (rec > 0) parts.push(`${rec} rec, ${recYds} yds`);
                          if (tds > 0) parts.push(`${tds} TD`);
                          statLine = parts.join(' · ');
                        } else {
                          const parts = [];
                          if (rec > 0) parts.push(`${rec} rec, ${recYds} yds`);
                          if (rushYds > 0) parts.push(`${rushYds} rush yds`);
                          if (tds > 0) parts.push(`${tds} TD`);
                          statLine = parts.join(' · ');
                        }
                        return (
                          <CompanionPlayerRow
                            key={i}
                            player={{ ...(players?.[playerId] ?? {}), id: playerId, name, position, team: teamId }}
                            darkMode={darkMode}
                            compact
                            showAccentRail={false}
                            showTeamLogo={false}
                            interactive={canNav}
                            onClick={canNav ? () => {
                              setDrilldown(null);
                              if (useMobilePreviewSheet) {
                                setPreviewPlayerId(playerId);
                                return;
                              }
                              const yearsExp = players?.[playerId]?.years_exp;
                              onViewPlayer(String(espnId), { displayName: name, teamId, position, experience: yearsExp != null ? yearsExp + 1 : undefined });
                            } : undefined}
                            metaSegments={statLine ? [statLine] : []}
                            gridTemplate="34px auto minmax(0, 1fr)"
                            style={{
                              minHeight: 52,
                              borderRadius: 0,
                              borderLeftWidth: 3,
                              marginBottom: i < data.performers.length - 1 ? 6 : 0,
                            }}
                          />
                        );
                      })}
                    </div>
                  ))}
                </>
              ) : (
                <div style={{ fontSize: 'var(--type-label)', color: 'var(--color-label-tertiary)', padding: '16px 0' }}>
                  {drilldown.isFutureOpponent ? 'No weekly scores yet.' : 'No score data available.'}
                </div>
              )
            ) : drilldownPlayers.length === 0 ? (
              <div style={{ fontSize: 'var(--type-label)', color: 'var(--color-label-tertiary)', padding: '16px 0' }}>
                {drilldown.isFutureOpponent ? 'No weekly scores yet.' : 'No data found for this matchup.'}
              </div>
            ) : (
              <HeatmapPlayerResults
                key={drilldown.team + ':' + drilldown.week}
                rows={drilldownRows}
                season={Number(league?.season ?? season)}
                valueLabel={resultValueLabel}
                darkMode={darkMode}
                canOpenStats={Boolean(onViewPlayer)}
                onOpenStats={row => {
                  if (row.isTeamDefense) {
                    openTeamDefenseStats(row);
                    return;
                  }
                  handleDrilldownClose();
                  if (useMobilePreviewSheet) {
                    setPreviewPlayerId(row.playerId);
                    return;
                  }
                  const yearsExp = players?.[row.playerId]?.years_exp;
                  onViewPlayer(String(row.espnId), {
                    displayName: row.name, teamId: row.team, position: row.position,
                    experience: yearsExp != null ? yearsExp + 1 : undefined,
                  });
                }}
              />
            )}

          </div>
        </Modal>
      )}
      {previewPlayerId && (
        <CompanionPlayerPreviewSheet
          playerId={previewPlayerId}
          onClose={() => setPreviewPlayerId(null)}
          onViewStats={(playerId) => {
            const player = players?.[playerId];
            const espnId = player?.espn_id ?? espnIdOverrides?.[playerId];
            if (!espnId) return;
            onViewPlayer?.(String(espnId), {
              displayName: player?.full_name,
              teamId: player?.team?.toUpperCase(),
              position: player?.position,
              experience: player?.years_exp != null ? player.years_exp + 1 : undefined,
            });
          }}
        />
      )}
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

// Corner cell: sticky both top + left, highest z-index
// Uses --color-bg (opaque) instead of --color-fill-secondary (semi-transparent)
const stickyHeadStyle = {
  position: 'sticky', left: 0, top: 0, zIndex: 4,
  background: 'var(--color-bg)',
  padding: '6px 10px',
  textAlign: 'left',
  color: 'var(--color-label-secondary)',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  fontSize: 'var(--type-label)',
  // box-shadow renders in the element's own stacking context, so it always
  // appears above scrolled content — unlike borders which can bleed through.
  boxShadow: '1px 0 0 0 var(--color-separator-opaque), 0 1px 0 0 var(--color-separator-opaque)',
  whiteSpace: 'nowrap',
};

function stickyHeadStyleFor(teamColumnWidth) {
  return {
    ...stickyHeadStyle,
    width: `${teamColumnWidth}px`,
    minWidth: `${teamColumnWidth}px`,
    maxWidth: `${teamColumnWidth}px`,
  };
}

// Regular header cells: sticky top only
// With table-layout: fixed, column widths are distributed by the table —
// no explicit width/minWidth/maxWidth needed on individual cells.
function headStyle() {
  return {
    position: 'sticky', top: 0, zIndex: 3,
    padding: `6px ${HEATMAP_METRIC_PAD_X}px`,
    textAlign: 'center',
    color: 'var(--color-label-secondary)',
    fontWeight: 600,
    fontSize: 'var(--type-label)',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    background: 'var(--color-bg)',
    boxShadow: '0 1px 0 0 var(--color-separator-opaque)',
    borderLeft: '1px solid var(--color-separator)',
    whiteSpace: 'nowrap',
  };
}

// Body first-column cells: sticky left, fully opaque background set inline.
// Uses opaque separators so scrolled heatmap cells don't bleed through the border gap.
const stickyBodyStyle = {
  position: 'sticky', left: 0, zIndex: 2,
  padding: '5px 10px',
  height: `${HEATMAP_CELL_HEIGHT}px`,
  verticalAlign: 'middle',
  fontWeight: 700,
  fontSize: '11px',
  color: 'var(--color-label)',
  boxShadow: '1px 0 0 0 var(--color-separator-opaque), 0 1px 0 0 var(--color-separator-opaque)',
  whiteSpace: 'nowrap',
};

function stickyBodyStyleFor(teamColumnWidth) {
  return {
    ...stickyBodyStyle,
    padding: `${TEAM_CELL_PAD_Y}px ${TEAM_CELL_PAD_X}px`,
    width: `${teamColumnWidth}px`,
    minWidth: `${teamColumnWidth}px`,
    maxWidth: `${teamColumnWidth}px`,
  };
}

function cellStyle(isAvg) {
  return {
    padding: `5px ${HEATMAP_METRIC_PAD_X}px`,
    textAlign: 'center',
    verticalAlign: 'middle',
    fontWeight: isAvg ? 700 : 400,
    borderLeft: '1px solid var(--color-separator)',
    borderBottom: '1px solid var(--color-separator)',
    whiteSpace: 'nowrap',
    color: 'var(--color-label)',
    height: `${HEATMAP_CELL_HEIGHT}px`,
  };
}
