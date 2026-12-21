import { useEffect, useMemo, useRef, useState } from 'react';
import { useSleeperBase, useSleeperStatsProgress } from '../../context/SleeperContext';
import { useTheme } from '../../context/ThemeContext';
import { DEFAULT_SCORING, calcPointsFromTotals, createPointsCalculator } from '../../utils/scoringEngine';
import { buildDefenseTable, getDefenseStrength, getLeagueAvgPPG, hasRecordedFantasyStats, projectPlayer } from '../../utils/projectionEngine.js';
import { STADIUMS } from '../../data/stadiums.js';
import CompanionPlayerPreviewSheet from './CompanionPlayerPreviewSheet';
import useMediaQuery from '../../hooks/useMediaQuery.js';
import {
  getLeaguePositionFilters,
  getPositionFilterLabel,
  normalizeLeaguePlayerPosition,
  positionMatchesLeagueFilter,
} from '../../utils/leaguePositions';
import { getTeamColorKey } from '../../data/teamColors.js';
import { getNflTeamLogoUrl } from '../../utils/companionAssetVisuals.js';
import { getPlayerRowTeamTheme } from '../../utils/playerRowTheme';
import {
  downloadRankingsExport,
  downloadRankingsImage,
  formatRankingsStatsLabel,
  RANKINGS_IMAGE_MAX_COUNT,
} from '../../utils/rankingsExport';
import { getScoringProfile } from '../../utils/scoringGuide.js';
import { getPlayerAvailabilityContext } from '../../utils/playerAvailabilityStatus.js';
import { isWaiverEligiblePlayerRecord } from '../../utils/playerEligibility.js';
import { getFantasyRankingsDataMode } from '../../utils/seasonAvailability.js';
import { getFantasyAdp } from '../../api/fantasyAdpApi.js';
import { getFantasyAdpPlayersForLeague, getFantasyAdpSnapshotUpdatedAt } from '../../utils/fantasyAdp.js';
import { getRankingsProjectionEligibility } from '../../utils/rankingsProjectionEligibility.js';
import PlayerStatusBadge, { PlayerStatusLogoCluster } from './PlayerStatusBadge.jsx';
import {
  CompanionFantasyTeamMenu,
  CompanionMenuSelectionMark,
  CompanionMenuTrigger,
  CompanionSearchField,
  CompanionSelectorButton,
  CompanionSelectorRail,
} from './CompanionSelectorControls.jsx';
import useMenuEscapeClose from '../../hooks/useMenuEscapeClose';
import CompanionPlayerRow, {
  CompanionPlayerLocalContrastText,
  CompanionPlayerMetric,
  CompanionPlayerStatus,
} from './CompanionPlayerRow.jsx';
import StatsProgressBanner from '../ui/StatsProgressBanner';
import LoadingSwap, { SkeletonRows } from '../ui/LoadingSwap.jsx';
import SeasonHintBanner from '../ui/SeasonHintBanner';
import EmptyState from '../ui/EmptyState.jsx';
import RankingsImageExportModal from './RankingsImageExportModal.jsx';
import {
  KICKER_DERIVED_SORT_OPTIONS,
  KICKER_DERIVED_SORT_ID_SET,
  compareKickerDerivedTieBreaker,
  formatKickerSortValue,
  getKickerDerivedSortContribution,
  isRawOnlySortAvailable,
} from '../../utils/rankingsKickerStats.js';
// Successful snapshots survive tab remounts; every visit still revalidates.
const ADP_SNAPSHOT_CACHE = new Map();
const COMPACT_PHONE_QUERY = '(max-width: 480px)';
const HIDE_AVG_QUERY = '(max-width: 900px)';
const MOBILE_SHEET_QUERY = '(max-width: 1023px)';
const RANKINGS_ROW_GAP = 10;
const MISSING_SORT_VALUE = 1_000_000_000;
const PROJECTION_POSITIONS = new Set(['QB', 'RB', 'WR', 'TE', 'K', 'DL', 'LB', 'DB']);
const GROUP_FILTERS = {
  OFFENSE: ['QB', 'RB', 'WR', 'TE', 'K'],
  DEFENSE: ['DEF', 'DL', 'LB', 'DB'],
};
const BASE_SORT_OPTIONS = [
  { id: 'season', label: 'Season Points' },
  { id: 'projected', label: 'Projected Points', shortLabel: 'Projected' },
];
const RANK_SCOPE_OPTIONS = [
  { id: 'overall', label: 'Overall' },
  { id: 'position', label: 'By Position' },
];
const VALUE_MODE_OPTIONS = [
  { id: 'fantasy', label: 'Fantasy Value' },
  { id: 'raw', label: 'Game Stats' },
];
const ROSTER_PLAYER_FIELDS = ['players', 'reserve', 'taxi'];
const KICKER_DERIVED_BY_ID = Object.fromEntries(KICKER_DERIVED_SORT_OPTIONS.map((option) => [option.id, option]));
const ACTION_SORT_OPTIONS = [
  { id: 'pass_yd', label: 'Passing Yards', shortLabel: 'Pass Yds', positions: ['QB'] },
  { id: 'pass_td', label: 'Passing TDs', shortLabel: 'Pass TD', positions: ['QB'] },
  { id: 'pass_int', label: 'Interceptions Thrown', shortLabel: 'INT Thrown', positions: ['QB'], negative: true },
  { id: 'pass_sack', label: 'Sacks Taken', shortLabel: 'Sacked', positions: ['QB'], negative: true },
  { id: 'rush_yd', label: 'Rushing Yards', shortLabel: 'Rush Yds', positions: ['QB', 'RB', 'WR', 'TE'] },
  { id: 'rush_td', label: 'Rushing TDs', shortLabel: 'Rush TD', positions: ['QB', 'RB', 'WR', 'TE'] },
  { id: 'rush_att', scoringKeys: ['rush_att', 'bonus_rush_att'], label: 'Rush Attempts', shortLabel: 'Carries', positions: ['QB', 'RB', 'WR', 'TE'] },
  { id: 'rec', label: 'Receptions', shortLabel: 'Rec', positions: ['RB', 'WR', 'TE'] },
  { id: 'rec_yd', label: 'Receiving Yards', shortLabel: 'Rec Yds', positions: ['RB', 'WR', 'TE'] },
  { id: 'rec_td', label: 'Receiving TDs', shortLabel: 'Rec TD', positions: ['RB', 'WR', 'TE'] },
  { id: 'fum_lost', label: 'Fumbles Lost', shortLabel: 'Fum Lost', positions: ['QB', 'RB', 'WR', 'TE', 'K', 'DL', 'LB', 'DB', 'IDP'], negative: true },
  { id: 'fgm', label: 'Field Goals Made', shortLabel: 'FG Made', positions: ['K'] },
  { id: 'fgmiss', label: 'Field Goals Missed', shortLabel: 'FG Miss', positions: ['K'], negative: true },
  KICKER_DERIVED_BY_ID.fg_pct,
  KICKER_DERIVED_BY_ID.fg_long,
  { id: 'xpm', label: 'Extra Points Made', shortLabel: 'XP Made', positions: ['K'] },
  { id: 'xpmiss', label: 'Extra Points Missed', shortLabel: 'XP Miss', positions: ['K'], negative: true },
  KICKER_DERIVED_BY_ID.xp_pct,
  KICKER_DERIVED_BY_ID.overall_pct,
  { id: 'idp_tkl', label: 'Tackles', shortLabel: 'Tackles', positions: ['DL', 'LB', 'DB', 'IDP'] },
  { id: 'idp_tkl_loss', label: 'Tackles For Loss', shortLabel: 'TFL', positions: ['DL', 'LB', 'DB', 'IDP'] },
  { id: 'idp_sack', label: 'Sacks', shortLabel: 'Sacks', positions: ['DL', 'LB', 'DB', 'IDP'] },
  { id: 'idp_int', label: 'Interceptions', shortLabel: 'INT', positions: ['DL', 'LB', 'DB', 'IDP'] },
  { id: 'idp_ff', label: 'Forced Fumbles', shortLabel: 'FF', positions: ['DL', 'LB', 'DB', 'IDP'] },
  { id: 'idp_fr', label: 'Fumble Recoveries', shortLabel: 'FR', positions: ['DL', 'LB', 'DB', 'IDP'] },
  { id: 'idp_pd', label: 'Passes Defended', shortLabel: 'Pass Def', positions: ['DL', 'LB', 'DB', 'IDP'] },
];

function getSortOptionById(id) {
  return [...BASE_SORT_OPTIONS, ...ACTION_SORT_OPTIONS].find(option => option.id === id) ?? BASE_SORT_OPTIONS[0];
}

function getFilterChipLabel(filter) {
  if (filter === 'OFFENSE') return 'Offense';
  if (filter === 'DEFENSE') return 'Defense';
  return getPositionFilterLabel(filter);
}

function buildRankingsFilterChips(availablePositions) {
  const availableSet = new Set(availablePositions);
  const chips = ['ALL'];
  if (GROUP_FILTERS.OFFENSE.some(filter => availableSet.has(filter))) chips.push('OFFENSE');
  if (GROUP_FILTERS.DEFENSE.some(filter => availableSet.has(filter))) chips.push('DEFENSE');
  return [...chips, ...availablePositions.filter(pos => pos !== 'ALL')];
}

function getExpandedPositionFilters(selectedFilters, availablePositions) {
  if (!selectedFilters?.length || selectedFilters.includes('ALL')) return availablePositions.filter(pos => pos !== 'ALL');
  const availableSet = new Set(availablePositions);
  const expanded = new Set();
  for (const filter of selectedFilters) {
    const group = GROUP_FILTERS[filter];
    if (group) {
      group.forEach(pos => { if (availableSet.has(pos)) expanded.add(pos); });
    } else if (availableSet.has(filter)) {
      expanded.add(filter);
    }
  }
  return [...expanded];
}

function selectedFiltersMatchPlayer(position, stats, selectedFilters, availablePositions) {
  const expandedFilters = getExpandedPositionFilters(selectedFilters, availablePositions);
  if (!expandedFilters.length) return false;
  return expandedFilters.some(filter => positionMatchesLeagueFilter(position, filter, { stats, availableFilters: availablePositions }));
}

function isFilterChipActive(filter, selectedFilters) {
  if (filter === 'ALL') return selectedFilters.includes('ALL');
  return selectedFilters.includes(filter);
}

function getNextSelectedFilters(currentFilters, filter, event) {
  const multiSelect = (event?.ctrlKey || event?.metaKey) && filter !== 'ALL';
  if (!multiSelect) return [filter];

  const current = currentFilters.includes('ALL') ? [] : currentFilters;
  const next = current.includes(filter)
    ? current.filter(item => item !== filter)
    : [...current, filter];
  return next.length ? next : ['ALL'];
}

function parsePositionFilterList(positionFilter) {
  const values = Array.isArray(positionFilter)
    ? positionFilter.flatMap((value) => String(value ?? '').split(','))
    : typeof positionFilter === 'string'
      ? positionFilter.split(',')
      : [];
  const filters = [...new Set(values.map((value) => value.trim().toUpperCase()).filter(Boolean))];
  return !filters.length || filters.includes('ALL') ? ['ALL'] : filters;
}

function serializePositionFilterList(selectedFilters) {
  return selectedFilters.includes('ALL') ? null : selectedFilters.join(',');
}

function parseNflTeamFilter(nflTeamFilter) {
  if (Array.isArray(nflTeamFilter)) return nflTeamFilter.map((team) => String(team).toUpperCase());
  if (typeof nflTeamFilter !== 'string') return [];
  return [...new Set(nflTeamFilter.split(',').map((team) => team.trim().toUpperCase()).filter(Boolean))];
}

function normalizeRosterId(rosterId) {
  if (rosterId == null) return null;
  const value = String(rosterId).trim();
  return value || null;
}

function parseRosterFilter(rosterFilter) {
  if (Array.isArray(rosterFilter)) {
    return rosterFilter.map(normalizeRosterId).filter(Boolean);
  }
  if (typeof rosterFilter !== 'string') {
    const normalized = normalizeRosterId(rosterFilter);
    return normalized ? [normalized] : [];
  }
  return rosterFilter.split(',').map(normalizeRosterId).filter(Boolean);
}

function serializeRosterFilter(rosterIds) {
  return rosterIds.length ? rosterIds.join(',') : null;
}

function getRosterPlayerIds(roster) {
  const ids = new Set();
  for (const field of ROSTER_PLAYER_FIELDS) {
    for (const id of (roster?.[field] ?? [])) ids.add(String(id));
  }
  return ids;
}

function rankPlayersByPosition(players) {
  const rankByPosition = new Map();
  return players.map((player) => {
    const rankPosition = normalizeLeaguePlayerPosition(player.position) ?? player.position ?? 'FLEX';
    const nextRank = (rankByPosition.get(rankPosition) ?? 0) + 1;
    rankByPosition.set(rankPosition, nextRank);
    return { ...player, positionRank: nextRank };
  });
}

function getRecentAverage(weekly, calcFantasyPoints, position, count = 4) {
  if (!weekly?.length) return null;

  const recent = [];
  for (const stats of weekly) {
    const week = Number(stats?.week);
    if (!Number.isFinite(week)) continue;
    let insertAt = recent.length;
    while (insertAt > 0 && recent[insertAt - 1].week < week) insertAt -= 1;
    recent.splice(insertAt, 0, { week, stats });
    if (recent.length > count) recent.pop();
  }

  if (!recent.length) return null;
  const total = recent.reduce((sum, entry) => sum + calcFantasyPoints(entry.stats, position), 0);
  return Math.round((total / recent.length) * 10) / 10;
}

function getRankingsTrendState(recentAvg, seasonAvg) {
  if (!(recentAvg > 0 && seasonAvg > 0)) return 'neutral';
  if (recentAvg >= seasonAvg * 1.25 && recentAvg - seasonAvg >= 2) return 'hot';
  if (recentAvg <= seasonAvg * 0.75 && seasonAvg - recentAvg >= 2) return 'cold';
  return 'neutral';
}

function getProjectionScheduleContext(player, week, scheduleMap) {
  const team = String(player.team ?? '').toUpperCase();
  const matchup = scheduleMap?.[week]?.[team];
  const opponent = matchup?.opp ?? null;
  const isHome = matchup?.home ?? null;
  const venueTeam = isHome === true ? team : isHome === false ? opponent : null;
  return {
    opponent,
    isHome,
    isIndoor: venueTeam ? (STADIUMS[venueTeam]?.indoor ?? false) : false,
  };
}

function compareProjectedValues(a, b) {
  const aMissing = a.projected == null || !Number.isFinite(a.projected);
  const bMissing = b.projected == null || !Number.isFinite(b.projected);
  if (aMissing || bMissing) {
    if (aMissing && bMissing) return 0;
    return aMissing ? MISSING_SORT_VALUE : -MISSING_SORT_VALUE;
  }
  return b.projected - a.projected;
}

function getActionSortOptionsForFilters(selectedFilters, availablePositions) {
  const expandedFilters = getExpandedPositionFilters(selectedFilters, availablePositions);
  if (!expandedFilters.length || expandedFilters.length === availablePositions.filter(pos => pos !== 'ALL').length) return ACTION_SORT_OPTIONS;
  return ACTION_SORT_OPTIONS.filter(option => option.positions.some(position => expandedFilters.includes(position)));
}

function optionHasFantasyValue(option, scoringSettings) {
  const settings = { ...DEFAULT_SCORING, ...scoringSettings };
  if (option.scoringKeys) return option.scoringKeys.some(key => Number(settings?.[key]) !== 0);
  return Number(settings?.[option.scoringKey ?? option.id]) !== 0;
}

function isActionSortAvailableForPlayer(option, position) {
  return !option?.positions || option.positions.includes(position);
}

function getRecordedStatValue(stats, statKey) {
  if (!stats || !Object.prototype.hasOwnProperty.call(stats, statKey)) return null;
  const value = Number(stats[statKey]);
  return Number.isFinite(value) ? value : null;
}

function getActionSortContribution(stats, scoringSettings, position, option, weeklyRows = null) {
  if (!option || !isActionSortAvailableForPlayer(option, position)) return { points: null, raw: null };
  if (KICKER_DERIVED_SORT_ID_SET.has(option.id)) {
    return getKickerDerivedSortContribution(stats, weeklyRows, option.id);
  }
  const raw = getRecordedStatValue(stats, option.id);
  if (raw == null) return { points: null, raw: null };
  const multiplier = option.scoringKeys
    ? option.scoringKeys.reduce((sum, key) => {
        if (key === 'bonus_rush_att' && position !== 'RB') return sum;
        return sum + (Number(scoringSettings?.[key]) || 0);
      }, 0)
    : Number(scoringSettings?.[option.scoringKey ?? option.id]) || 0;
  return { points: raw * multiplier, raw };
}

function formatRankingsMetric(value) {
  if (!Number.isFinite(value)) return '—';
  const absValue = Math.abs(value);
  if (absValue >= 100) return value.toFixed(0);
  if (absValue >= 10) return value.toFixed(1);
  return value.toFixed(2).replace(/\.?0+$/, '');
}

function formatActionSortValue(value, option) {
  if (option?.format === 'percent' || option?.format === 'yards') {
    return formatKickerSortValue(value, option);
  }
  return formatRankingsMetric(value);
}

function formatRankingsPpgLabel(value) {
  if (!Number.isFinite(value)) return null;
  return `${value.toFixed(1)} PPG`;
}

function formatAdpValue(value) {
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(1).replace(/\.0$/, '');
}

function normalizeFantasyAdpResponse(response) {
  if (Array.isArray(response)) return { rows: response, snapshot: null };
  const rows = [
    response?.adpRows,
    response?.rows,
    response?.data?.data,
    response?.data,
  ].find(Array.isArray) ?? [];
  return {
    rows,
    snapshot: response?.snapshot ?? response?.metadata ?? response?.meta ?? response ?? null,
  };
}

function formatAdpSnapshotLabel(adpRows) {
  const timestamp = getFantasyAdpSnapshotUpdatedAt(adpRows);
  if (!timestamp) return 'BALLDONTLIE ADP · Snapshot date unavailable';

  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'BALLDONTLIE ADP · Snapshot date unavailable';
  const formatted = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'America/New_York',
  }).format(date);
  return `BALLDONTLIE ADP · Snapshot updated ${formatted}`;
}

function getMappedAdpEntries(mappedAdp) {
  if (Array.isArray(mappedAdp)) return mappedAdp;
  if (mappedAdp instanceof Map) {
    return [...mappedAdp.entries()].map(([playerId, value]) => (
      typeof value === 'object' && value != null
        ? { ...value, playerId: value.playerId ?? playerId }
        : { playerId, adp: value }
    ));
  }
  return mappedAdp?.players ?? mappedAdp?.rows ?? [];
}

function normalizeMappedAdpPlayer(entry, players) {
  const playerId = entry?.playerId
    ?? entry?.sleeperPlayerId
    ?? entry?.sleeper_player_id
    ?? entry?.player?.player_id
    ?? entry?.player_id
    ?? entry?.id;
  const player = entry?.player ?? (playerId != null ? players?.[String(playerId)] : null);
  const adpSource = entry?.adpRow ?? entry?.row ?? entry?.adp ?? entry;
  const adp = Number(
    typeof adpSource === 'number'
      ? adpSource
      : adpSource?.averageDraftPosition
        ?? adpSource?.average_draft_position
        ?? entry?.averageDraftPosition
        ?? entry?.average_draft_position,
  );
  if (!player || !Number.isFinite(adp) || adp <= 0) return null;
  return { player, playerId: String(playerId ?? player.player_id), adp };
}

function getRankingsSortLabel({ sortBy, sortDir, selectedSortOption, sortValueMode }) {
  let method = 'Season Points';
  if (sortBy === 'avg') method = 'Average Points Per Game';
  else if (sortBy === 'projected') method = 'Projected Points';
  else if (sortBy !== 'season') {
    method = selectedSortOption?.rawOnly
      ? selectedSortOption.label
      : `${selectedSortOption.label} · ${sortValueMode === 'raw' ? 'Game Stats' : 'Fantasy Value'}`;
  }
  return `${method} · ${sortDir === 'asc' ? 'Ascending' : 'Descending'}`;
}

function getActionDisplayValue(player, sortValueMode, period) {
  const contribution = player.sortContribution ?? {};
  const total = sortValueMode === 'raw' ? contribution.raw : contribution.points;
  if (period === 'avg') {
    return player.sortGames ? total / player.sortGames : null;
  }
  return total;
}

function compareActionSortValues(a, b, option, sortValueMode) {
  const effectiveMode = option?.rawOnly ? 'raw' : sortValueMode;
  const metricKey = effectiveMode === 'raw' ? 'raw' : 'points';
  const aValue = a.sortContribution?.[metricKey];
  const bValue = b.sortContribution?.[metricKey];
  const aMissing = aValue == null || !Number.isFinite(aValue);
  const bMissing = bValue == null || !Number.isFinite(bValue);
  if (aMissing || bMissing) {
    if (aMissing && bMissing) return 0;
    return aMissing ? MISSING_SORT_VALUE : -MISSING_SORT_VALUE;
  }

  if (effectiveMode === 'raw') {
    const rawDiff = bValue - aValue;
    if (Math.abs(rawDiff) > 1e-9) return rawDiff;
    if (option?.rawOnly) return 0;
    return (b.sortContribution?.points ?? -Infinity) - (a.sortContribution?.points ?? -Infinity);
  }

  const ptsDiff = option?.negative ? aValue - bValue : bValue - aValue;
  if (ptsDiff !== 0) return ptsDiff;
  return (b.sortContribution?.raw ?? -Infinity) - (a.sortContribution?.raw ?? -Infinity);
}

function applySortDirection(comparison, sortDir, { preserveMissingLast = false } = {}) {
  if (preserveMissingLast && Math.abs(comparison) === MISSING_SORT_VALUE) return comparison;
  return sortDir === 'asc' ? -comparison : comparison;
}

function measureMaxNameWidth(players) {
  if (typeof document === 'undefined' || !players.length) return 0;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return 0;
  ctx.font = '600 14px Figtree, sans-serif';
  return Math.ceil(players.reduce((max, p) =>
    Math.max(max, ctx.measureText(p.name ?? '').width), 0)) + 8;
}

function getRankingsGridTemplate({ hideAvgColumn, isCompactPhone, nameColPx }) {
  // On compact phones, drop the trailing chevron and tighten tracks to reclaim ~50px+ for player names
  if (isCompactPhone) return `26px 36px minmax(0,1fr) auto 72px`;
  const nameCol = nameColPx ? `minmax(0,${nameColPx}px)` : 'minmax(0,1fr)';
  if (hideAvgColumn) return `32px 44px ${nameCol} auto 96px 12px`;
  return `32px 44px ${nameCol} auto 64px 96px 12px`;
}

export default function CompanionRankings({
  positionFilter = 'ALL',
  rosterFilter = null,
  queryFilter = null,
  nflTeamFilter = null,
  sortFilter = 'season',
  sortDirFilter = 'desc',
  valueModeFilter = 'fantasy',
  rankScopeFilter = 'overall',
  unrosteredOnlyFilter = false,
  onRouteStateChange,
  onViewPlayer = null,
}) {
  const {
    players, loadPlayers,
    seasonStats, weeklyStats, loadSeasonStats,
    scheduleMap,
    statsLoading,
    activeScoringSettings,
    scoringOverride,
    scoringOverridePaused,
    rosters,
    leagueUsers,
    league,
    season,
    selectedLeagueId,
    currentFantasyWeek,
    myRoster,
    getUserDisplayName,
  } = useSleeperBase();
  const { darkMode } = useTheme();
  const isCompactPhone = useMediaQuery(COMPACT_PHONE_QUERY);
  const useMobilePreviewSheet = useMediaQuery(MOBILE_SHEET_QUERY);
  const hideAvgColumn = useMediaQuery(HIDE_AVG_QUERY);
  const calcFantasyPoints = useMemo(() => createPointsCalculator(activeScoringSettings), [activeScoringSettings]);
  const [rankingsAvailabilityDate, setRankingsAvailabilityDate] = useState(() => new Date());
  const rankingsDataMode = getFantasyRankingsDataMode(season, rankingsAvailabilityDate);
  const isAdpMode = rankingsDataMode === 'adp';
  const isScoringMode = rankingsDataMode === 'scoring';
  const selectedSeasonKey = String(season ?? '');

  const [selectedFilters, setSelectedFilters] = useState(() => parsePositionFilterList(positionFilter));
  const [search, setSearch] = useState(queryFilter ?? '');
  const [selectedPlayerId, setSelectedPlayerId] = useState(null);
  const [sortBy, setSortBy] = useState(sortFilter);
  const [sortDir, setSortDir] = useState(sortDirFilter);
  const [sortValueMode, setSortValueMode] = useState(valueModeFilter);
  const [rankScope, setRankScope] = useState(rankScopeFilter);
  const [selectedRosterIds, setSelectedRosterIds] = useState(() => parseRosterFilter(rosterFilter));
  const [teamMenuOpen, setTeamMenuOpen] = useState(false);
  const [selectedNflTeams, setSelectedNflTeams] = useState(() => parseNflTeamFilter(nflTeamFilter));
  const [nflTeamMenuOpen, setNflTeamMenuOpen] = useState(false);
  const [freeAgentsOnly, setFreeAgentsOnly] = useState(unrosteredOnlyFilter);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [imageExportOpen, setImageExportOpen] = useState(false);
  const [adpState, setAdpState] = useState(() => ADP_SNAPSHOT_CACHE.get(selectedSeasonKey) ?? {
    season: null,
    status: 'idle',
    rows: [],
    snapshot: null,
    error: '',
  });
  const searchInputRef = useRef(null);
  const availablePositions = useMemo(
    () => getLeaguePositionFilters(league?.roster_positions),
    [league?.roster_positions],
  );
  const myRosterData = myRoster();
  const sortedRosters = useMemo(() => {
    const myId = myRosterData?.roster_id;
    return [...(rosters ?? [])].sort((a, b) => {
      if (a.roster_id === myId) return -1;
      if (b.roster_id === myId) return 1;
      return getUserDisplayName(a.owner_id).localeCompare(getUserDisplayName(b.owner_id));
    });
  }, [rosters, myRosterData, getUserDisplayName]);
  const rosterFilterOptions = useMemo(() => {
    const userById = new Map((leagueUsers ?? []).map((user) => [user.user_id, user]));
    return sortedRosters.map((roster) => {
      const name = getUserDisplayName(roster.owner_id);
      return {
        id: normalizeRosterId(roster.roster_id),
        name,
        avatarHash: userById.get(roster.owner_id)?.avatar ?? null,
        isMe: roster.roster_id === myRosterData?.roster_id,
      };
    });
  }, [getUserDisplayName, leagueUsers, myRosterData?.roster_id, sortedRosters]);
  const selectedRosterIdSet = useMemo(() => new Set(selectedRosterIds), [selectedRosterIds]);
  const selectedRosterOptions = useMemo(
    () => rosterFilterOptions.filter((roster) => selectedRosterIdSet.has(roster.id)),
    [rosterFilterOptions, selectedRosterIdSet],
  );
  const rosterPlayerIdByRosterId = useMemo(() => {
    const map = new Map();
    for (const roster of (rosters ?? [])) {
      map.set(normalizeRosterId(roster.roster_id), getRosterPlayerIds(roster));
    }
    return map;
  }, [rosters]);
  const ownerNameByPlayerId = useMemo(() => {
    const map = new Map();
    for (const roster of (rosters ?? [])) {
      const name = getUserDisplayName(roster.owner_id);
      for (const field of ROSTER_PLAYER_FIELDS) {
        for (const id of (roster?.[field] ?? [])) map.set(String(id), name);
      }
    }
    return map;
  }, [rosters, getUserDisplayName]);
  const selectedRosterPlayerIds = useMemo(() => {
    if (!selectedRosterIds.length) return null;
    const ids = new Set();
    for (const rosterId of selectedRosterIds) {
      for (const playerId of (rosterPlayerIdByRosterId.get(rosterId) ?? [])) ids.add(playerId);
    }
    return ids;
  }, [rosterPlayerIdByRosterId, selectedRosterIds]);
  const filterChips = useMemo(() => buildRankingsFilterChips(availablePositions), [availablePositions]);
  const actionSortOptions = useMemo(() => {
    const expandedFilters = getExpandedPositionFilters(selectedFilters, availablePositions);
    return getActionSortOptionsForFilters(selectedFilters, availablePositions).filter((option) => (
      option.rawOnly
        ? isRawOnlySortAvailable(option, expandedFilters, availablePositions)
        : optionHasFantasyValue(option, activeScoringSettings)
    ));
  }, [activeScoringSettings, availablePositions, selectedFilters]);
  const selectedSortOption = useMemo(() => getSortOptionById(sortBy), [sortBy]);
  const isProjectedSort = !isAdpMode && sortBy === 'projected';
  const isActionSort = !isAdpMode && sortBy !== 'season' && sortBy !== 'avg' && !isProjectedSort;
  const effectiveSortValueMode = selectedSortOption?.rawOnly ? 'raw' : sortValueMode;
  const projectionWeek = useMemo(() => {
    const playoffStart = Number(league?.settings?.playoff_week_start) || 18;
    const finalRegularWeek = Math.max(1, playoffStart - 1);
    const resolved = Number(currentFantasyWeek);
    return Number.isFinite(resolved)
      ? Math.min(Math.max(1, resolved), finalRegularWeek)
      : finalRegularWeek;
  }, [currentFantasyWeek, league]);

  useEffect(() => {
    const nextFilters = parsePositionFilterList(positionFilter);
    if (!availablePositions.length) {
      setSelectedFilters(current => current.join(',') === nextFilters.join(',') ? current : nextFilters);
      return;
    }
    const visibleChips = new Set(filterChips);
    const validFilters = nextFilters.filter((filter) => visibleChips.has(filter));
    const normalizedFilters = validFilters.length ? validFilters : ['ALL'];
    setSelectedFilters(current => current.join(',') === normalizedFilters.join(',') ? current : normalizedFilters);
    const normalizedPositionRoute = serializePositionFilterList(normalizedFilters);
    const currentPositionRoute = positionFilter === 'ALL' ? null : positionFilter;
    if (normalizedPositionRoute !== currentPositionRoute) {
      onRouteStateChange?.({ rankingsPosition: normalizedPositionRoute });
    }
  }, [availablePositions, filterChips, onRouteStateChange, positionFilter]);
  useEffect(() => {
    const nextRosterIds = parseRosterFilter(rosterFilter)
      .filter((rosterId) => rosterPlayerIdByRosterId.has(rosterId));
    setSelectedRosterIds(current => current.join(',') === nextRosterIds.join(',') ? current : nextRosterIds);
  }, [rosterFilter, rosterPlayerIdByRosterId]);
  useEffect(() => { setSearch(queryFilter ?? ''); }, [queryFilter]);
  useEffect(() => {
    const nextTeams = parseNflTeamFilter(nflTeamFilter);
    setSelectedNflTeams(current => current.join(',') === nextTeams.join(',') ? current : nextTeams);
  }, [nflTeamFilter]);
  useEffect(() => { setSortBy(sortFilter); }, [sortFilter]);
  useEffect(() => { setSortDir(sortDirFilter); }, [sortDirFilter]);
  useEffect(() => { setSortValueMode(valueModeFilter); }, [valueModeFilter]);
  useEffect(() => { setRankScope(rankScopeFilter); }, [rankScopeFilter]);
  useEffect(() => { setFreeAgentsOnly(unrosteredOnlyFilter); }, [unrosteredOnlyFilter]);
  useEffect(() => {
    if (!league?.roster_positions?.length) return;
    if (sortBy === 'season' || sortBy === 'avg' || sortBy === 'projected') return;
    if (actionSortOptions.some(option => option.id === sortBy)) return;
    setSortBy('season');
    onRouteStateChange?.({ rankingsSort: 'season' });
  }, [actionSortOptions, league?.roster_positions, onRouteStateChange, sortBy]);

  const changeSort = (nextSort, nextDir = 'desc') => {
    setSortBy(nextSort);
    setSortDir(nextDir);
    onRouteStateChange?.({ rankingsSort: nextSort, rankingsSortDir: nextDir });
  };

  const changeSortDirection = (nextDir) => {
    setSortDir(nextDir);
    onRouteStateChange?.({ rankingsSortDir: nextDir });
  };
  useEffect(() => {
    if (filtersOpen && useMobilePreviewSheet) searchInputRef.current?.focus?.();
  }, [filtersOpen, useMobilePreviewSheet]);
  useEffect(() => {
    const interval = window.setInterval(() => setRankingsAvailabilityDate(new Date()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => { loadPlayers(); }, [loadPlayers]);
  useEffect(() => {
    if (!isScoringMode) return;
    if (!seasonStats && !statsLoading) loadSeasonStats();
  }, [isScoringMode, seasonStats, statsLoading, loadSeasonStats]);
  useEffect(() => {
    if (!isAdpMode || !selectedSeasonKey) return undefined;

    const controller = new AbortController();
    let cancelled = false;

    async function loadAdp() {
      await Promise.resolve();
      if (cancelled) return;
      setAdpState((current) => current.season === selectedSeasonKey && current.status === 'ready'
        ? current
        : ADP_SNAPSHOT_CACHE.get(selectedSeasonKey) ?? {
          season: selectedSeasonKey,
          status: 'loading',
          rows: [],
          snapshot: null,
          error: '',
        });

      try {
        const response = await getFantasyAdp({ season: selectedSeasonKey, signal: controller.signal });
        if (cancelled) return;
        const { rows, snapshot } = normalizeFantasyAdpResponse(response);
        const next = { season: selectedSeasonKey, status: 'ready', rows, snapshot, error: '' };
        ADP_SNAPSHOT_CACHE.set(selectedSeasonKey, next);
        // The visible season is the only cached ADP response needed on return.
        for (const key of ADP_SNAPSHOT_CACHE.keys()) {
          if (key !== selectedSeasonKey) ADP_SNAPSHOT_CACHE.delete(key);
        }
        setAdpState(next);
      } catch (error) {
        if (cancelled || error?.name === 'AbortError') return;
        ADP_SNAPSHOT_CACHE.delete(selectedSeasonKey);
        setAdpState({
          season: selectedSeasonKey,
          status: 'error',
          rows: [],
          snapshot: null,
          error: error?.message ?? 'BALLDONTLIE ADP could not be loaded.',
        });
      }
    }

    void loadAdp();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isAdpMode, selectedSeasonKey]);

  // Build set of all rostered player IDs for highlighting
  const rosteredIds = useMemo(() => {
    const ids = new Set();
    for (const r of rosters) {
      for (const id of getRosterPlayerIds(r)) ids.add(id);
    }
    return ids;
  }, [rosters]);

  const projectionInputs = useMemo(() => {
    if (!isProjectedSort || !weeklyStats || !players) return null;
    const defenseTable = buildDefenseTable(weeklyStats, players, scheduleMap, activeScoringSettings);
    const leagueAvgByPos = {};
    for (const position of availablePositions) {
      if (position === 'ALL' || !PROJECTION_POSITIONS.has(position)) continue;
      leagueAvgByPos[position] = getLeagueAvgPPG(position, weeklyStats, players, activeScoringSettings, projectionWeek);
    }
    return { defenseTable, leagueAvgByPos };
  }, [activeScoringSettings, availablePositions, isProjectedSort, players, projectionWeek, scheduleMap, weeklyStats]);

  const adpSourceReady = isAdpMode
    && adpState.season === selectedSeasonKey
    && adpState.status === 'ready';
  const adpLoading = isAdpMode
    && (adpState.season !== selectedSeasonKey || adpState.status === 'idle' || adpState.status === 'loading');
  const adpSnapshotLabel = useMemo(
    () => formatAdpSnapshotLabel(adpState.rows),
    [adpState.rows],
  );
  const adpSortedPlayers = useMemo(() => {
    if (!adpSourceReady || !players) return [];

    const mapped = getFantasyAdpPlayersForLeague({
      players,
      adpRows: adpState.rows,
      availablePositions,
    });
    return getMappedAdpEntries(mapped)
      .map(entry => normalizeMappedAdpPlayer(entry, players))
      .filter(Boolean)
      .map(({ player, playerId, adp }) => {
        const availability = getPlayerAvailabilityContext(player);
        return {
          id: playerId,
          name: player.full_name || `${player.first_name} ${player.last_name}`,
          position: player.position,
          team: player.team || 'FA',
          stats: null,
          adp,
          isRostered: rosteredIds.has(playerId),
          availabilityStatus: availability.status,
          availabilityDetail: availability.detail,
          teamTheme: getPlayerRowTeamTheme(player.team || '', darkMode),
        };
      })
      .sort((a, b) => a.adp - b.adp || a.name.localeCompare(b.name))
      .map((player, index) => ({ ...player, overallRank: index + 1 }));
  }, [adpSourceReady, adpState.rows, availablePositions, darkMode, players, rosteredIds]);

  // Full sorted list with true ranks - search and fantasy team filters are NOT applied here so ranks are stable.
  const scoringSortedPlayers = useMemo(() => {
    if (!players || !seasonStats) return [];

    return Object.entries(seasonStats)
      .map(([id, stats]) => {
        const p = players[id];
        if (!p) return null;
        const pos = p.position;
        const sortPosition = normalizeLeaguePlayerPosition(pos) ?? pos;
        if (!positionMatchesLeagueFilter(pos, 'ALL', { stats, availableFilters: availablePositions })) return null;

        const pts = calcPointsFromTotals(stats, activeScoringSettings, p.position);
        if (!hasRecordedFantasyStats(stats, weeklyStats?.[id])) return null;

        const weekly = weeklyStats?.[id] ?? [];
        const sortContribution = getActionSortContribution(stats, activeScoringSettings, sortPosition, selectedSortOption, weekly);
        if (sortBy !== 'season' && sortBy !== 'avg' && sortBy !== 'projected' && sortContribution.raw == null) return null;

        const availability = getPlayerAvailabilityContext(p);
        const recentAvg = isProjectedSort
          ? getRecentAverage(weekly, calcFantasyPoints, pos)
          : null;
        let projected = null;
        let projectedOpponent = null;
        let projectedHome = null;
        if (isProjectedSort) {
          const scheduleContext = getProjectionScheduleContext(p, projectionWeek, scheduleMap);
          projectedOpponent = scheduleContext.opponent;
          projectedHome = scheduleContext.isHome;
          const projectionEligibility = getRankingsProjectionEligibility({
            player: p,
            position: sortPosition,
            week: projectionWeek,
            scheduleMap,
          });
          if (
            projectionEligibility.eligible
            && projectionInputs?.defenseTable
            && PROJECTION_POSITIONS.has(sortPosition)
            && weekly.length >= 2
          ) {
            const defStrength = projectedOpponent
              ? getDefenseStrength(projectionInputs.defenseTable, projectedOpponent, sortPosition, projectionWeek)
              : null;
            const projection = projectPlayer({
              weeklyArr: weekly,
              pos: sortPosition,
              oppTeam: projectedOpponent,
              isHome: projectedHome,
              isIndoor: scheduleContext.isIndoor,
              weather: null,
              allWeeklyStats: null,
              players: null,
              scoringSettings: activeScoringSettings,
              scheduleMap,
              week: projectionWeek,
              defStrength,
              leagueAvg: projectionInputs.leagueAvgByPos[sortPosition] ?? 0,
              skipOpponentLookup: true,
              minimumGames: 1,
            });
            projected = projection?.projected == null
              ? null
              : Math.round(projection.projected * projectionEligibility.availabilityFactor * 10) / 10;
          }
        }

        return {
          id,
          name: p.full_name || `${p.first_name} ${p.last_name}`,
          position: pos,
          team: p.team || 'FA',
          pts,
          avgPPG: stats?.gp ? pts / stats.gp : null,
          waiverEligible: isProjectedSort ? isWaiverEligiblePlayerRecord(p) : true,
          recentAvg,
          projected,
          projectedOpponent,
          projectedHome,
          trendState: isProjectedSort ? getRankingsTrendState(recentAvg, stats?.gp ? pts / stats.gp : null) : 'neutral',
          stats,
          sortContribution,
          sortGames: Number(stats?.gp) || null,
          isRostered: rosteredIds.has(id),
          availabilityStatus: availability.status,
          availabilityDetail: availability.detail,
          teamTheme: getPlayerRowTeamTheme(p.team || '', darkMode),
        };
      })
      .filter(Boolean)
      .sort((a, b) => {
        let comparison = 0;
        if (sortBy === 'avg') {
          comparison = (b.avgPPG ?? -Infinity) - (a.avgPPG ?? -Infinity);
          if (comparison !== 0) return applySortDirection(comparison, sortDir);
        }
        if (sortBy === 'projected') {
          comparison = compareProjectedValues(a, b);
          if (comparison !== 0) return applySortDirection(comparison, sortDir, { preserveMissingLast: true });
          comparison = (b.recentAvg ?? -Infinity) - (a.recentAvg ?? -Infinity);
          if (comparison !== 0) return comparison;
        } else if (sortBy !== 'season') {
          comparison = compareActionSortValues(a, b, selectedSortOption, effectiveSortValueMode);
          if (comparison !== 0) return applySortDirection(comparison, sortDir, { preserveMissingLast: true });
          if (selectedSortOption?.rawOnly) {
            const tieBreak = compareKickerDerivedTieBreaker(a.sortContribution, b.sortContribution, selectedSortOption);
            if (tieBreak !== 0) return tieBreak;
          }
        }
        comparison = b.pts - a.pts;
        return applySortDirection(comparison, sortDir);
      })
      .map((player, i) => ({ ...player, overallRank: i + 1 }));
  }, [players, seasonStats, weeklyStats, activeScoringSettings, availablePositions, rosteredIds, darkMode, sortBy, selectedSortOption, effectiveSortValueMode, sortDir, isProjectedSort, calcFantasyPoints, projectionInputs, projectionWeek, scheduleMap]);

  const sortedPlayers = isAdpMode ? adpSortedPlayers : scoringSortedPlayers;
  const allRanked = useMemo(() => rankPlayersByPosition(sortedPlayers), [sortedPlayers]);

  const nflTeamOptions = useMemo(() => {
    const teams = new Set(allRanked.map(p => p.team).filter(Boolean));
    return [...teams].sort().map(team => ({
      id: team,
      name: team,
      logoUrl: getNflTeamLogoUrl(getTeamColorKey(team)),
    }));
  }, [allRanked]);
  const selectedNflTeamSet = useMemo(() => new Set(selectedNflTeams), [selectedNflTeams]);
  const selectedNflTeamOptions = useMemo(
    () => nflTeamOptions.filter(option => selectedNflTeamSet.has(option.id)),
    [nflTeamOptions, selectedNflTeamSet],
  );

  // Apply position, fantasy team, NFL team, and search filters on top of the ranked list - rank numbers are preserved from above.
  const ranked = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = allRanked.filter(p => {
      if (!selectedFiltersMatchPlayer(p.position, p.stats, selectedFilters, availablePositions)) return false;
      if (freeAgentsOnly && p.isRostered) return false;
      if (isProjectedSort && freeAgentsOnly && !p.waiverEligible) return false;
      if (selectedRosterPlayerIds && !selectedRosterPlayerIds.has(String(p.id))) return false;
      if (selectedNflTeamSet.size && !selectedNflTeamSet.has(p.team)) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.team.toLowerCase().includes(q);
    }).map(player => ({
      ...player,
      rank: rankScope === 'position' ? player.positionRank : player.overallRank,
    }));
    return selectedRosterIds.length || selectedNflTeamSet.size || q ? filtered : filtered.slice(0, 100);
  }, [allRanked, availablePositions, isProjectedSort, rankScope, search, selectedFilters, selectedRosterIds.length, selectedRosterPlayerIds, selectedNflTeamSet, freeAgentsOnly]);

  const nameColPx = useMemo(() => measureMaxNameWidth(ranked), [ranked]);
  const hasLoadedStats = Boolean(seasonStats);
  // Rows are pending only while there is genuinely nothing to show: once rows
  // exist, a background stats refresh keeps them on screen and hydrates cells
  // in place rather than dropping the list back to placeholders.
  const rowsPending = ranked.length === 0
    && (isAdpMode ? adpLoading : (statsLoading || !seasonStats));
  const hasAnyScoringRankingsData = useMemo(() => {
    if (!players || !seasonStats) return false;

    return Object.entries(seasonStats).some(([id, stats]) => {
      const p = players[id];
      if (!p) return false;
      if (!positionMatchesLeagueFilter(p.position, 'ALL', { stats, availableFilters: availablePositions })) return false;
      return hasRecordedFantasyStats(stats, weeklyStats?.[id]);
    });
  }, [activeScoringSettings, availablePositions, players, seasonStats, weeklyStats]);
  const hasAnyRankingsData = isAdpMode ? adpSortedPlayers.length > 0 : hasAnyScoringRankingsData;
  const hasRankingsData = sortedPlayers.some((player) => selectedFiltersMatchPlayer(player.position, player.stats, selectedFilters, availablePositions));
  const showRankingsControls = hasAnyRankingsData;
  const showRankingsTable = hasAnyRankingsData;
  const effectiveHideAvgColumn = isAdpMode || hideAvgColumn;
  const sortOptions = useMemo(
    () => isAdpMode ? [] : [...BASE_SORT_OPTIONS, ...actionSortOptions],
    [actionSortOptions, isAdpMode],
  );

  const activeScoringModelYear = (scoringOverride && !scoringOverridePaused)
    ? scoringOverride.season
    : (league?.season ?? season);
  const activeScoringSourceName = (scoringOverride && !scoringOverridePaused)
    ? scoringOverride.leagueName
    : (league?.name ?? 'League scoring');
  const activeScoringLabel = `${activeScoringSourceName}${activeScoringModelYear ? ` (${activeScoringModelYear})` : ''}`;
  const activeScoringRosterPositions = (scoringOverride && !scoringOverridePaused)
    ? scoringOverride.rosterPositions
    : league?.roster_positions;
  const activeScoringProfile = useMemo(
    () => getScoringProfile(activeScoringSettings, activeScoringRosterPositions),
    [activeScoringRosterPositions, activeScoringSettings],
  );
  const scoringModelLabel = `${activeScoringModelYear ? `${activeScoringModelYear} league year · ` : ''}${activeScoringProfile.title}`;
  const scoringStatsLabel = formatRankingsStatsLabel(season ?? league?.season);
  const sortMethodLabel = isAdpMode
    ? 'Average draft position · Lowest first'
    : getRankingsSortLabel({ sortBy, sortDir, selectedSortOption, sortValueMode: effectiveSortValueMode });
  const canExport = ranked.length > 0;

  const rosterExportLabel = freeAgentsOnly
    ? 'Unrostered players'
    : (selectedRosterOptions.length ? selectedRosterOptions.map(r => r.name).join(', ') : 'All rosters');
  const positionExportLabel = selectedFilters.includes('ALL')
    ? 'All positions'
    : selectedFilters.map(getFilterChipLabel).join(' + ');
  const searchExportLabel = search.trim() ? ` · Search “${search.trim()}”` : '';
  const exportContextLabel = `${positionExportLabel} · ${rosterExportLabel}${searchExportLabel}`;
  const activeFilterCount = selectedFilters.filter(filter => filter !== 'ALL').length
    + (selectedRosterIds.length > 0 ? 1 : 0)
    + (selectedNflTeams.length > 0 ? 1 : 0)
    + (freeAgentsOnly ? 1 : 0)
    + (search.trim() ? 1 : 0);

  function getImageExportRows() {
    if (isAdpMode) {
      return {
        metricLabel: 'ADP',
        rows: ranked.map(player => ({
          rank: player.rank,
          player: player.name,
          position: player.position,
          team: player.team,
          owner: ownerNameByPlayerId.get(String(player.id)) ?? '',
          primaryValue: formatAdpValue(player.adp),
          secondaryValue: null,
        })),
      };
    }

    const isAverageSort = sortBy === 'avg';
    const metricLabel = isProjectedSort
      ? 'Projected Points'
      : isActionSort
      ? `${selectedSortOption.shortLabel ?? selectedSortOption.label}${!selectedSortOption.rawOnly && effectiveSortValueMode === 'fantasy' ? ' Pts' : ''}`
      : isAverageSort ? 'Avg PPG' : 'Season Pts';
    const rows = ranked.map((player) => {
      let primaryValue = player.pts != null ? player.pts.toFixed(1) : '—';
      let secondaryValue = player.avgPPG != null ? `${player.avgPPG.toFixed(1)} PPG` : null;
      if (isProjectedSort) {
        primaryValue = player.projected != null ? player.projected.toFixed(1) : '—';
        secondaryValue = player.recentAvg != null ? `${player.recentAvg.toFixed(1)} four-week avg` : null;
      } else if (isAverageSort) {
        primaryValue = player.avgPPG != null ? player.avgPPG.toFixed(1) : '—';
        secondaryValue = player.pts != null ? `${player.pts.toFixed(1)} season pts` : null;
      } else if (isActionSort) {
        primaryValue = formatActionSortValue(getActionDisplayValue(player, effectiveSortValueMode, 'season'), selectedSortOption);
        if (selectedSortOption.secondaryLabel) {
          secondaryValue = player.sortContribution?.secondaryText
            ? `${player.sortContribution.secondaryText} ${selectedSortOption.secondaryUnit ?? selectedSortOption.secondaryLabel}`
            : null;
        } else {
          const perGame = getActionDisplayValue(player, effectiveSortValueMode, 'avg');
          secondaryValue = Number.isFinite(perGame) ? `${formatRankingsMetric(perGame)} per game` : null;
        }
      }
      return {
        rank: player.rank,
        player: player.name,
        position: player.position,
        team: player.team,
        owner: ownerNameByPlayerId.get(String(player.id)) ?? '',
        primaryValue,
        secondaryValue,
      };
    });
    return { rows, metricLabel };
  }

  async function handleImageExport(count) {
    const { rows, metricLabel } = getImageExportRows();
    await downloadRankingsImage({
      rows,
      count,
      meta: {
        subtitle: exportContextLabel,
        sortLabel: sortMethodLabel,
        scoringModelLabel: isAdpMode ? 'BALLDONTLIE ADP' : scoringModelLabel,
        scoringLabel: isAdpMode ? 'Preseason market ranking' : activeScoringLabel,
        scoringStatsLabel: isAdpMode ? adpSnapshotLabel : scoringStatsLabel,
        metricLabel,
        fileBase: isAdpMode ? `gridshift-rankings-adp-${selectedSeasonKey}` : `gridshift-rankings-${activeScoringLabel}`,
      },
    });
  }

  function handleExport(format) {
    if (!ranked.length) return;
    if (format === 'png') {
      setImageExportOpen(true);
      return;
    }
    const statLabel = isActionSort ? (selectedSortOption.shortLabel ?? selectedSortOption.label) : null;
    const valueModeSuffix = (selectedSortOption?.rawOnly || effectiveSortValueMode === 'raw') ? '' : ' Pts';
    const columns = isAdpMode
      ? [
        { key: 'rank', label: 'Rank' },
        { key: 'player', label: 'Player' },
        { key: 'position', label: 'Pos' },
        { key: 'team', label: 'Team' },
        { key: 'owner', label: 'Rostered By' },
        { key: 'adp', label: 'ADP' },
      ]
      : [
        { key: 'rank', label: 'Rank' },
        { key: 'player', label: 'Player' },
        { key: 'position', label: 'Pos' },
        { key: 'team', label: 'Team' },
        { key: 'owner', label: 'Rostered By' },
        { key: 'seasonPts', label: 'Season Pts' },
        { key: 'avgPpg', label: 'Avg PPG' },
      ];
    if (!isAdpMode && isActionSort) {
      columns.push({ key: 'statTotal', label: `${statLabel}${valueModeSuffix}` });
      if (selectedSortOption.secondaryLabel) {
        columns.push({ key: 'statSecondary', label: selectedSortOption.secondaryExportLabel ?? selectedSortOption.secondaryLabel });
      } else {
        columns.push({ key: 'statPerGame', label: `${statLabel}/G` });
      }
    }
    if (!isAdpMode && isProjectedSort) {
      columns.push({ key: 'projected', label: 'Projected Points' });
      columns.push({ key: 'fourWeekAvg', label: '4-Wk Avg' });
      columns.push({ key: 'opponent', label: 'Opponent' });
    }
    const rows = ranked.map((p) => {
      if (isAdpMode) {
        return {
          rank: p.rank,
          player: p.name,
          position: p.position ?? '',
          team: p.team ?? '',
          owner: ownerNameByPlayerId.get(String(p.id)) ?? '',
          adp: formatAdpValue(p.adp),
        };
      }
      const row = {
        rank: p.rank,
        player: p.name,
        position: p.position ?? '',
        team: p.team ?? '',
        owner: ownerNameByPlayerId.get(String(p.id)) ?? '',
        seasonPts: p.pts != null ? p.pts.toFixed(1) : '',
        avgPpg: p.avgPPG != null ? p.avgPPG.toFixed(1) : '',
      };
      if (isProjectedSort) {
        row.projected = p.projected != null ? p.projected.toFixed(1) : '';
        row.fourWeekAvg = p.recentAvg != null ? p.recentAvg.toFixed(1) : '';
        row.opponent = p.projectedOpponent
          ? `${p.projectedHome ? 'vs' : '@'} ${p.projectedOpponent}`
          : '';
      }
      if (isActionSort) {
        row.statTotal = formatActionSortValue(getActionDisplayValue(p, effectiveSortValueMode, 'season'), selectedSortOption);
        if (selectedSortOption.secondaryLabel) {
          row.statSecondary = p.sortContribution?.secondaryText ?? '';
        } else {
          row.statPerGame = formatRankingsMetric(getActionDisplayValue(p, effectiveSortValueMode, 'avg'));
        }
      }
      return row;
    });
    const scopeLabel = rankScope === 'position' ? 'By Position' : 'Overall';
    const searchLabel = search.trim() ? ` · Search "${search.trim()}"` : '';
    downloadRankingsExport({
      columns,
      rows,
      format,
      meta: {
        title: 'GridShift Rankings',
        subtitle: `${rosterExportLabel} · Ranked ${scopeLabel}${searchLabel}`,
        scoringLabel: isAdpMode ? 'BALLDONTLIE ADP' : activeScoringLabel,
        scoringStatsLabel: isAdpMode ? adpSnapshotLabel : scoringStatsLabel,
        fileBase: isAdpMode ? `gridshift-rankings-adp-${selectedSeasonKey}` : `gridshift-rankings-${activeScoringLabel}`,
      },
    });
  }

  return (
    <div className="page-frame-data pb-6">
      {isAdpMode && adpSourceReady && hasAnyRankingsData && (
        <div className="mx-4 mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--type-label)]" style={{ color: 'var(--color-label-tertiary)' }}>
          <span className="font-bold uppercase tracking-[0.12em]">Rankings source</span>
          <span aria-hidden="true">·</span>
          <span>{adpSnapshotLabel}</span>
        </div>
      )}

      {/* Filters */}
      {showRankingsControls && (
        <div className="px-4 pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <CompanionSelectorButton
              size="md"
              className="companion-filter-toggle"
              data-tour="rankings-waiver-filters"
              active={filtersOpen || activeFilterCount > 0}
              onClick={() => setFiltersOpen(current => !current)}
              aria-expanded={filtersOpen}
              aria-controls="fantasy-rankings-filter-panel"
              aria-label={filtersOpen
                ? 'Close rankings filters'
                : `Open rankings filters${activeFilterCount ? `. ${activeFilterCount} active` : ''}`}
            >
              <RankingsFilterIcon />
              <span>Filters</span>
              <span className="companion-filter-toggle__summary" aria-hidden="true">
                {activeFilterCount > 0
                  ? `${activeFilterCount} active`
                  : (isAdpMode ? 'Average draft position' : 'All players')}
              </span>
            </CompanionSelectorButton>
            {canExport && (
              <RankingsExportMenu
                compact={useMobilePreviewSheet}
                className="ml-auto"
                align="right"
                onExport={handleExport}
              />
            )}
          </div>

          {filtersOpen && (
            <div id="fantasy-rankings-filter-panel" className="mt-2 flex flex-col gap-2">
              {/* Position chips */}
              <CompanionSelectorRail ariaLabel="Rankings position filter">
                {filterChips.map(pos => (
                  <CompanionSelectorButton
                    key={pos}
                    active={isFilterChipActive(pos, selectedFilters)}
                    onClick={(event) => {
                      const nextFilters = getNextSelectedFilters(selectedFilters, pos, event);
                      setSelectedFilters(nextFilters);
                      onRouteStateChange?.({ rankingsPosition: serializePositionFilterList(nextFilters) });
                    }}
                  >
                    {getFilterChipLabel(pos)}
                  </CompanionSelectorButton>
                ))}
              </CompanionSelectorRail>

              {useMobilePreviewSheet ? (
                <>
                  {!isAdpMode && (
                    <RankingsMobileSortControls
                      value={sortBy}
                      options={sortOptions}
                      sortValueMode={effectiveSortValueMode}
                      showValueMode={isActionSort && !selectedSortOption.rawOnly}
                      onSortChange={(nextSort) => {
                        changeSort(nextSort);
                      }}
                      onSortValueModeChange={(nextMode) => {
                        setSortValueMode(nextMode);
                        onRouteStateChange?.({ rankingsValueMode: nextMode });
                      }}
                    />
                  )}
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <RankingsRankScopeToggle value={rankScope} onChange={(nextScope) => {
                      setRankScope(nextScope);
                      onRouteStateChange?.({ rankingsRankScope: nextScope });
                    }} />
                    <RankingsFreeAgentsToggle value={freeAgentsOnly} onChange={(nextValue) => {
                      setFreeAgentsOnly(nextValue);
                      onRouteStateChange?.({ rankingsUnrosteredOnly: nextValue });
                    }} />
                  </div>
                  {(rosterFilterOptions.length > 0 || nflTeamOptions.length > 0) && (
                    <div className="flex min-w-0 items-center gap-2">
                      {rosterFilterOptions.length > 0 && (
                        <CompanionFantasyTeamMenu
                          open={teamMenuOpen}
                          options={rosterFilterOptions}
                          selectedIds={selectedRosterIds}
                          selectedOptions={selectedRosterOptions}
                          onOpenChange={(next) => { setTeamMenuOpen(next); if (next) setNflTeamMenuOpen(false); }}
                          kicker="Fantasy Team"
                          menuLabel="Fantasy team filter"
                          className="flex-1"
                          onChange={(nextRosterIds) => {
                            setSelectedRosterIds(nextRosterIds);
                            onRouteStateChange?.({ rankingsRosterId: serializeRosterFilter(nextRosterIds) });
                          }}
                        />
                      )}
                      {nflTeamOptions.length > 0 && (
                        <CompanionFantasyTeamMenu
                          open={nflTeamMenuOpen}
                          options={nflTeamOptions}
                          selectedIds={selectedNflTeams}
                          selectedOptions={selectedNflTeamOptions}
                          onOpenChange={(next) => { setNflTeamMenuOpen(next); if (next) setTeamMenuOpen(false); }}
                          kicker="NFL Team"
                          placeholder="All NFL Teams"
                          allLabel="All NFL Teams"
                          menuLabel="NFL team filter"
                          pluralLabel="NFL Teams"
                          className="flex-1"
                          onChange={(nextTeams) => {
                            setSelectedNflTeams(nextTeams);
                            onRouteStateChange?.({ rankingsNflTeams: nextTeams.length ? nextTeams.join(',') : null });
                          }}
                        />
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <RankingsRankScopeToggle value={rankScope} onChange={(nextScope) => {
                    setRankScope(nextScope);
                    onRouteStateChange?.({ rankingsRankScope: nextScope });
                  }} />
                  <RankingsFreeAgentsToggle value={freeAgentsOnly} onChange={(nextValue) => {
                    setFreeAgentsOnly(nextValue);
                    onRouteStateChange?.({ rankingsUnrosteredOnly: nextValue });
                  }} />
                  {rosterFilterOptions.length > 0 && (
                    <CompanionFantasyTeamMenu
                      open={teamMenuOpen}
                      options={rosterFilterOptions}
                      selectedIds={selectedRosterIds}
                      selectedOptions={selectedRosterOptions}
                      onOpenChange={(next) => { setTeamMenuOpen(next); if (next) setNflTeamMenuOpen(false); }}
                      kicker="Fantasy Team"
                      menuLabel="Fantasy team filter"
                      onChange={(nextRosterIds) => {
                        setSelectedRosterIds(nextRosterIds);
                        onRouteStateChange?.({ rankingsRosterId: serializeRosterFilter(nextRosterIds) });
                      }}
                    />
                  )}
                  {nflTeamOptions.length > 0 && (
                    <CompanionFantasyTeamMenu
                      open={nflTeamMenuOpen}
                      options={nflTeamOptions}
                      selectedIds={selectedNflTeams}
                      selectedOptions={selectedNflTeamOptions}
                      onOpenChange={(next) => { setNflTeamMenuOpen(next); if (next) setTeamMenuOpen(false); }}
                      kicker="NFL Team"
                      placeholder="All NFL Teams"
                      allLabel="All NFL Teams"
                      menuLabel="NFL team filter"
                      pluralLabel="NFL Teams"
                      onChange={(nextTeams) => {
                        setSelectedNflTeams(nextTeams);
                        onRouteStateChange?.({ rankingsNflTeams: nextTeams.length ? nextTeams.join(',') : null });
                      }}
                    />
                  )}
                  {!isAdpMode && (
                    <>
                      <RankingsSortSelect
                        value={sortBy}
                        options={sortOptions}
                        onChange={(nextSort) => {
                          changeSort(nextSort);
                        }}
                      />
                      {isActionSort && !selectedSortOption.rawOnly && (
                        <RankingsValueModeChips
                          value={sortValueMode}
                          onChange={(nextMode) => {
                            setSortValueMode(nextMode);
                            onRouteStateChange?.({ rankingsValueMode: nextMode });
                          }}
                        />
                      )}
                    </>
                  )}
                </div>
              )}

              <CompanionSearchField
                value={search}
                onChange={(event) => {
                  const nextQuery = event.target.value;
                  setSearch(nextQuery);
                  onRouteStateChange?.({ rankingsQuery: nextQuery || null });
                }}
                placeholder="Search players..."
                inputProps={{ ref: searchInputRef, maxLength: 160 }}
              />
            </div>
          )}
        </div>
      )}

      {/* Stats loading */}
      {isScoringMode && (
        <SeasonHintBanner isEmpty={hasLoadedStats && !statsLoading && ranked.length === 0} className="mx-4 mb-3" />
      )}
      {isScoringMode && statsLoading && <RankingsStatsLoadingBanner />}

      {isProjectedSort && isScoringMode && (
        <div className="mx-4 mb-3 text-[length:var(--type-label)]" style={{ color: 'var(--color-label-tertiary)' }}>
          Week {projectionWeek} projections · League scoring · Matchup context where available
        </div>
      )}

      {/* Column headers */}
      {showRankingsTable && (
        <div
          className={`grid items-center px-4 pb-2 mb-1 text-xs font-semibold uppercase ${isCompactPhone ? 'tracking-[0.04em]' : 'tracking-widest'}`}
          style={{
            borderBottom: '1px solid var(--color-separator)',
            color: 'var(--color-label-tertiary)',
            gridTemplateColumns: getRankingsGridTemplate({ hideAvgColumn: effectiveHideAvgColumn, isCompactPhone, nameColPx }),
            columnGap: isCompactPhone ? 6 : RANKINGS_ROW_GAP,
          }}
        >
          <span>#</span>
          <div />
          <span className="min-w-0">Player</span>
          <div />
          {!effectiveHideAvgColumn && (
            isActionSort && selectedSortOption.secondaryLabel ? (
              <span className="text-center">{selectedSortOption.secondaryLabel}</span>
            ) : (
              <SortHeader
                label={isProjectedSort ? '4-Wk Avg' : isActionSort ? 'Per Game' : 'Avg PPG'}
                active={sortBy === 'avg'}
                direction={sortDir}
                onClick={() => {
                  if (sortBy === 'avg') {
                    changeSortDirection(sortDir === 'desc' ? 'asc' : 'desc');
                  } else {
                    changeSort('avg');
                  }
                }}
              />
            )
          )}
          {isAdpMode ? (
            <span className="text-center">ADP</span>
          ) : (
            <SortHeader
              label={isProjectedSort ? 'Projected' : isActionSort ? (selectedSortOption.shortLabel ?? selectedSortOption.label) : 'Season'}
              active={sortBy !== 'avg'}
              direction={sortDir}
              onClick={() => {
                if (sortBy === 'avg') {
                  changeSort('season');
                } else {
                  changeSortDirection(sortDir === 'desc' ? 'asc' : 'desc');
                }
              }}
            />
          )}
          {!isCompactPhone && <div />}
        </div>
      )}

      {/* Loading motion: the shared skeleton -> reveal handoff. Timing and
          gesture come from the --gs-load-* tokens; see docs/Loading Motion.md. */}
      <LoadingSwap
        loading={rowsPending}
        navigationScope={`rankings:${selectedLeagueId}:${season}`}
        resetKey={`${selectedSeasonKey}:${isAdpMode ? 'adp' : 'scoring'}`}
        skeleton={<SkeletonRows count={6} height="3.5rem" className="px-4 py-4" />}
      >
        {ranked.map((player) => (
          <RankRow
            key={player.id}
            rank={player.rank}
            player={player}
            activeSortOption={selectedSortOption}
            sortValueMode={effectiveSortValueMode}
            projectedSort={isProjectedSort}
            rankingMode={isAdpMode ? 'adp' : 'scoring'}
            hideAvgColumn={effectiveHideAvgColumn}
            isCompactPhone={isCompactPhone}
            nameColPx={nameColPx}
            statsPending={statsLoading}
            onSelect={() => {
              if (useMobilePreviewSheet) setSelectedPlayerId(player.id);
              else onViewPlayer?.(player.id);
            }}
          />
        ))}
      </LoadingSwap>

      {rankingsDataMode === 'unavailable' && (
        <EmptyState
          title={Number(season) === rankingsAvailabilityDate.getFullYear()
            ? 'Preseason rankings will appear after the NFL Draft.'
            : `Preseason rankings are not available for ${season} yet.`}
          hint={Number(season) === rankingsAvailabilityDate.getFullYear()
            ? 'BALLDONTLIE ADP becomes available after the NFL Draft and before the regular season begins.'
            : 'Historical seasons use calculated fantasy scoring once player results are available.'}
        />
      )}

      {isAdpMode && adpState.status === 'error' && adpState.season === selectedSeasonKey && (
        <EmptyState
          title="BALLDONTLIE ADP is unavailable right now."
          hint="Preseason rankings will return when the current market snapshot can be loaded."
        />
      )}

      {isAdpMode && adpSourceReady && !hasAnyRankingsData && (
        <EmptyState
          title="No matched ADP rankings are available."
          hint="The current BALLDONTLIE market snapshot did not include players that match this league's available positions."
        />
      )}

      {isScoringMode && ranked.length === 0 && hasLoadedStats && (
        <EmptyState
          title={!hasAnyRankingsData
            ? 'Rankings will appear once season stats are available.'
            : hasRankingsData
              ? 'No matching players.'
              : 'No rankings for this position yet.'}
          hint={!hasAnyRankingsData
            ? 'Pre-season leagues may not have any player results yet, so there is nothing to rank right now.'
            : null}
        />
      )}

      {selectedPlayerId && (
        <CompanionPlayerPreviewSheet
          playerId={selectedPlayerId}
          onClose={() => setSelectedPlayerId(null)}
          onViewStats={onViewPlayer}
        />
      )}

      {imageExportOpen && (
        <RankingsImageExportModal
          maxCount={Math.min(ranked.length, RANKINGS_IMAGE_MAX_COUNT)}
          sortLabel={sortMethodLabel}
          scoringModelLabel={scoringModelLabel}
          scoringSourceLabel={activeScoringLabel}
          scoringStatsLabel={scoringStatsLabel}
          contextLabel={exportContextLabel}
          onClose={() => setImageExportOpen(false)}
          onExport={handleImageExport}
        />
      )}
    </div>
  );
}

function RankingsStatsLoadingBanner() {
  const statsProgress = useSleeperStatsProgress();
  return <StatsProgressBanner progress={statsProgress} className="mx-4 mb-3" />;
}

function RankingsFilterIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 6h16" />
      <path d="M7 12h10" />
      <path d="M10 18h4" />
    </svg>
  );
}

function ExportGlyph() {
  return (
    <svg
      aria-hidden="true"
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 15V3" />
      <path d="m7 10 5 5 5-5" />
      <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  );
}

const EXPORT_FORMAT_OPTIONS = [
  { id: 'png', label: 'Export Image', hint: 'Top X players' },
  { id: 'csv', label: 'Download CSV', hint: 'Spreadsheet' },
  { id: 'txt', label: 'Download Text', hint: 'Plain list' },
];

function RankingsExportMenu({ compact = false, align = 'right', className = '', onExport }) {
  const [open, setOpen] = useState(false);
  useMenuEscapeClose(open, setOpen);
  const choose = (format) => {
    onExport?.(format);
    setOpen(false);
  };

  return (
    <div className={`relative shrink-0 ${className}`}>
      {compact ? (
        <button
          type="button"
          aria-label="Export rankings"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen(current => !current)}
          className="companion-rankings-search-toggle grid shrink-0 place-items-center transition-colors"
          style={{
            background: open ? 'var(--color-signature)' : 'var(--color-fill)',
            border: '1px solid var(--color-separator)',
            color: open ? 'var(--color-signature-fg)' : 'var(--color-label-secondary)',
          }}
        >
          <ExportGlyph />
        </button>
      ) : (
        <CompanionSelectorButton
          size="md"
          active={open}
          onClick={() => setOpen(current => !current)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="Export rankings"
        >
          <span className="flex items-center gap-1.5">
            <ExportGlyph />
            Export
          </span>
        </CompanionSelectorButton>
      )}
      {open && (
        <>
          <button
            type="button"
            aria-label="Close export menu"
            className="fixed inset-0 z-20 cursor-default"
            data-press="none"
            onClick={() => setOpen(false)}
            tabIndex={-1}
          />
          <div
            role="menu"
            aria-label="Export format"
            className={`absolute top-[calc(100%+6px)] z-30 min-w-[184px] rounded-xl py-1 shadow-xl ${align === 'right' ? 'right-0' : 'left-0'}`}
            style={{
              background: 'var(--color-bg)',
              border: '1px solid var(--color-separator)',
              boxShadow: '0 18px 40px color-mix(in srgb, var(--color-label) 18%, transparent)',
            }}
          >
            {EXPORT_FORMAT_OPTIONS.map(option => (
              <button
                key={option.id}
                type="button"
                role="menuitem"
                className="companion-menu-item flex w-full items-center gap-3 px-3 py-2 text-left text-sm font-semibold"
                onClick={() => choose(option.id)}
              >
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                <span className="text-xs font-normal" style={{ color: 'var(--color-label-tertiary)' }}>
                  {option.hint}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function RankingsMobileSortControls({
  value,
  options,
  sortValueMode,
  showValueMode,
  onSortChange,
  onSortValueModeChange,
}) {
  return (
    <>
      <CompanionSelectorRail ariaLabel="Rankings sort options" wrapOnDesktop={false}>
        {options.map(option => (
          <CompanionSelectorButton
            key={option.id}
            active={option.id === value}
            onClick={() => onSortChange(option.id)}
          >
            {option.shortLabel ?? (option.id === 'season' ? 'Season' : option.label)}
          </CompanionSelectorButton>
        ))}
      </CompanionSelectorRail>

      {showValueMode && (
        <CompanionSelectorRail ariaLabel="Rankings sort value mode" wrapOnDesktop={false}>
          {VALUE_MODE_OPTIONS.map(option => (
            <CompanionSelectorButton
              key={option.id}
              active={option.id === sortValueMode}
              onClick={() => onSortValueModeChange(option.id)}
            >
              {option.label}
            </CompanionSelectorButton>
          ))}
        </CompanionSelectorRail>
      )}
    </>
  );
}

function RankingsSortSelect({ value, options, onChange }) {
  const activeLabel = options.find(option => option.id === value)?.label ?? 'Season Points';
  const [open, setOpen] = useState(false);
  useMenuEscapeClose(open, setOpen);

  return (
    <div className="relative w-full min-w-0 min-[481px]:min-w-[240px] min-[481px]:flex-1 min-[481px]:max-w-[380px]">
      <CompanionMenuTrigger
        kicker="Sort"
        value={activeLabel}
        open={open}
        onClick={() => setOpen(current => !current)}
        aria-label={`Sort rankings by ${activeLabel}`}
        aria-haspopup="listbox"
      />
      {open && (
        <>
          <button
            type="button"
            aria-label="Close sort menu"
            className="fixed inset-0 z-20 cursor-default"
            data-press="none"
            onClick={() => setOpen(false)}
            tabIndex={-1}
          />
          <div
            role="listbox"
            aria-label="Rankings sort options"
            className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 max-h-72 overflow-y-auto rounded-xl py-1 shadow-xl"
            style={{
              background: 'var(--color-bg)',
              border: '1px solid var(--color-separator)',
              boxShadow: '0 18px 40px color-mix(in srgb, var(--color-label) 18%, transparent)',
            }}
          >
            {options.map(option => {
              const active = option.id === value;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`companion-menu-item flex w-full items-center gap-3 px-3 py-2 text-left text-sm font-semibold${active ? ' is-checked' : ''}`}
                  onClick={() => {
                    onChange(option.id);
                    setOpen(false);
                  }}
                >
                  <CompanionMenuSelectionMark checked={active} mode="single" />
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function RankingsRankScopeToggle({ value, size = 'md', onChange }) {
  return (
    <div
      className="flex shrink-0 items-center gap-1"
      role="group"
      aria-label="Choose ranking scope"
    >
      {RANK_SCOPE_OPTIONS.map(option => (
        <CompanionSelectorButton
          key={option.id}
          size={size}
          active={option.id === value}
          className="min-w-[76px]"
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </CompanionSelectorButton>
      ))}
    </div>
  );
}

function RankingsFreeAgentsToggle({ value, size = 'md', onChange }) {
  return (
    <CompanionSelectorButton
      size={size}
      active={value}
      className="shrink-0"
      aria-label={value ? 'Showing unrostered players only. Show all players' : 'Showing all players. Show unrostered players only'}
      onClick={() => onChange(!value)}
    >
      Unrostered Only
    </CompanionSelectorButton>
  );
}

function RankingsValueModeChips({ value, size = 'md', onChange }) {
  return (
    <div
      className="flex shrink-0 items-center gap-1"
      role="group"
      aria-label="Choose stat sort value"
    >
      {VALUE_MODE_OPTIONS.map(option => (
        <CompanionSelectorButton
          key={option.id}
          size={size}
          active={option.id === value}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </CompanionSelectorButton>
      ))}
    </div>
  );
}

function SortHeader({ label, active, direction = 'desc', onClick }) {
  return (
    <button
      onClick={onClick}
      className={`companion-sort-header justify-center${active ? ' is-active' : ''}`}
    >
      <span className="min-w-0 text-center">{label}</span>
      {active && <span className={`companion-sort-header__arrow is-${direction}`} aria-hidden="true" />}
    </button>
  );
}

function RankRow({ rank, player, activeSortOption, sortValueMode, projectedSort = false, rankingMode = 'scoring', onSelect, hideAvgColumn, isCompactPhone, nameColPx, statsPending = false }) {
  const { darkMode } = useTheme();
  const isAdpMode = rankingMode === 'adp';
  const trendLabel = player.trendState === 'hot' ? 'HOT' : player.trendState === 'cold' ? 'COLD' : null;
  const isActionSort = !isAdpMode && activeSortOption?.id !== 'season' && activeSortOption?.id !== 'projected';
  const columnGridTemplate = isCompactPhone
    ? 'auto 72px'
    : (hideAvgColumn ? 'auto 96px' : 'auto 64px 96px');
  const nameCol = nameColPx ? `minmax(0,${nameColPx}px)` : 'minmax(0,1fr)';
  const rowTemplate = isCompactPhone
    ? '26px 36px minmax(0,1fr) auto'
    : `32px 44px ${nameCol} minmax(0,1fr) 12px`;
  const metaSegments = [
    player.position,
    player.team,
    projectedSort && hideAvgColumn && player.recentAvg != null ? `4-Wk ${player.recentAvg.toFixed(1)}` : null,
    projectedSort && player.projectedOpponent
      ? `${player.projectedHome ? 'vs' : '@'} ${player.projectedOpponent}`
    : null,
  ].filter(Boolean);
  const trendStatus = projectedSort && trendLabel ? (
    <CompanionPlayerStatus
      tone={player.trendState === 'hot' ? 'positive' : 'negative'}
      className="text-center"
      localContrast
      title={player.trendState === 'hot' ? 'Recent points are rising' : 'Recent points are cooling'}
    >
      {trendLabel}
    </CompanionPlayerStatus>
  ) : null;

  return (
    <CompanionPlayerRow
      player={player}
      darkMode={darkMode}
      onClick={onSelect}
      compact={isCompactPhone}
      showAccentRail={false}
      showPosition={false}
      showTeamLogo={false}
      metaSegments={metaSegments}
      leading={(
        <span className="text-sm font-bold tabular-nums" style={{ color: 'var(--color-label)' }}>
          {rank}
        </span>
      )}
      gridTemplate={rowTemplate}
      columnGridTemplate={columnGridTemplate}
      columns={[
        <div
          key="status"
          className={isCompactPhone ? 'flex items-center gap-1.5 self-center' : 'grid items-center self-center'}
          style={{
            minHeight: 18,
            gridTemplateColumns: isCompactPhone ? undefined : '74px auto',
            columnGap: isCompactPhone ? undefined : 6,
          }}
        >
          <div className={isCompactPhone ? 'shrink-0' : 'min-w-0 text-right'}>
            {player.isRostered ? (
              <CompanionPlayerLocalContrastText
                className="shrink-0 text-[length:var(--type-micro)] sm:text-[length:var(--type-label)] font-bold uppercase tracking-[0.12em] leading-none"
              >
                {isCompactPhone ? 'R' : 'ROSTERED'}
              </CompanionPlayerLocalContrastText>
            ) : !isCompactPhone ? (
              <span
                aria-hidden="true"
                className="invisible text-[length:var(--type-label)] font-bold uppercase tracking-[0.12em] leading-none"
              >
                ROSTERED
              </span>
            ) : null}
          </div>
          {!isCompactPhone && (
            <div className="min-w-0 flex items-center justify-start gap-1.5">
              {trendStatus}
              <PlayerStatusLogoCluster
                logoKey={player.teamTheme.logoKey}
                status={player.availabilityStatus}
                detail={player.availabilityDetail}
                className="justify-start"
              />
            </div>
          )}
          {isCompactPhone && (trendStatus || player.availabilityStatus) && (
            <div className="flex min-w-0 items-center gap-1.5">
              {trendStatus}
              {player.availabilityStatus && <PlayerStatusBadge status={player.availabilityStatus} compact />}
            </div>
          )}
        </div>,
        !hideAvgColumn && (
          <CompanionPlayerMetric
            key="avg"
            value={isActionSort && activeSortOption?.secondaryLabel
              ? (player.sortContribution?.secondaryText ?? '—')
              : projectedSort
                ? formatRankingsMetric(player.recentAvg)
                : isActionSort ? formatRankingsMetric(getActionDisplayValue(player, sortValueMode, 'avg')) : (player.avgPPG != null ? player.avgPPG.toFixed(1) : '—')}
            pending={statsPending && (projectedSort ? player.recentAvg == null : !isActionSort && player.avgPPG == null)}
            align="center"
          />
        ),
        <CompanionPlayerMetric
          key="season"
          value={isAdpMode
            ? formatAdpValue(player.adp)
            : projectedSort
              ? formatRankingsMetric(player.projected)
            : isActionSort
              ? formatActionSortValue(getActionDisplayValue(player, sortValueMode, 'season'), activeSortOption)
              : player.pts.toFixed(1)}
          label={!isAdpMode && hideAvgColumn && projectedSort
            ? 'Week proj.'
            : !isAdpMode && hideAvgColumn && isActionSort && activeSortOption?.secondaryLabel
              ? (player.sortContribution?.secondaryText ?? null)
              : !isAdpMode && hideAvgColumn && !isActionSort
                ? formatRankingsPpgLabel(player.avgPPG)
                : null}
          pending={!isAdpMode && statsPending && !isActionSort && (projectedSort ? player.projected == null : player.pts == null)}
          align="center"
        />,
      ].filter(Boolean)}
      trailing={isCompactPhone ? null : (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--color-label-quaternary)', flexShrink: 0 }}>
          <polyline points="9 18 15 12 9 6"/>
        </svg>
      )}
      style={{
        columnGap: isCompactPhone ? 6 : RANKINGS_ROW_GAP,
        borderBottom: '1px solid var(--color-separator)',
        borderLeftWidth: 4,
        borderRadius: 0,
      }}
    />
  );
}
