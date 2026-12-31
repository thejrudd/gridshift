import { PLAYOFF_LEAGUE_VIEWS, isPlayoffLeagueId } from './playoffLeague/playoffLeagueFormat.js';

const PREDICTIONS_VIEWS = new Set(['predictions', 'playoffs']);
const FANTASY_VIEWS = new Set(['rosters', 'rankings', 'matchups', 'schedule', 'injuries', 'heatmap', 'defenses', 'scoring', 'playoff-league']);
const FANTASY_VIEW_ALIASES = new Map([
  ['roster', 'rosters'],
  ['league', 'rosters'],
  ['matchup', 'matchups'],
  // Fantasy Live was folded into Matchups (live replay layer); keep old links working.
  ['live', 'matchups'],
  ['waiver', 'rankings'],
  ['waivers', 'rankings'],
  ['defense', 'defenses'],
]);
const LEAGUE_VIEWS = new Set(['standings', 'history', 'activity']);
const TRADE_VIEWS = new Set(['agent', 'intelligence', 'upgrade', 'history']);
const STATISTICS_VIEWS = new Set(['browser', 'team', 'player', 'schedule', 'scores', 'standings', 'playoffs']);
const STATISTICS_MODES = new Set(['game', 'fantasy', 'visual']);
const STATISTICS_SCHEDULE_MODES = new Set(['week', 'team']);
const STATISTICS_SCHEDULE_FILTERS = new Set(['international', 'primetime', 'holiday', 'home', 'away']);
const STATISTICS_SCORES_PHASES = new Set(['regular', 'preseason']);
const STATISTICS_SCORES_POSTSEASON_WEEKS = new Set(['wc', 'div', 'conf', 'sb']);
// Scoring now lives inside Overview; an old `tab=scoring` link falls back to it.
const STATISTICS_SCORES_SECTIONS = new Set(['overview', 'team', 'players', 'plays', 'story']);
const STATISTICS_SCORES_PLAYER_GROUPS = new Set(['passing', 'rushing', 'receiving', 'defense', 'kicking', 'punting', 'returns']);
const SCOUT_VIEWS = new Set(['prospects', 'picks', 'results']);
const DRAFT_VIEWS = new Set(['war-room', 'my-board', 'results']);
const RANKINGS_POSITION_FILTERS = ['OFFENSE', 'DEFENSE', 'QB', 'RB', 'WR', 'TE', 'K', 'DEF', 'DL', 'LB', 'DB', 'TST', 'STP'];
const RANKINGS_SORTS = new Set([
  'season', 'avg', 'projected', 'pass_yd', 'pass_td', 'pass_int', 'pass_sack', 'rush_yd', 'rush_td',
  'rush_att', 'rec', 'rec_yd', 'rec_td', 'fum_lost',
  'fgm', 'fgmiss', 'fg_pct', 'fg_long', 'xpm', 'xpmiss', 'xp_pct', 'overall_pct',
  'idp_tkl', 'idp_tkl_loss', 'idp_sack', 'idp_int', 'idp_ff', 'idp_fr', 'idp_pd',
]);

function normalizeCompanionView(view) {
  const aliased = FANTASY_VIEW_ALIASES.get(view) ?? view;
  return FANTASY_VIEWS.has(aliased) ? aliased : DEFAULT_ROUTE.companionView;
}

const DEFAULT_ROUTE = {
  activeTab: 'fantasy',
  seasonView: 'predictions',
  predictionsTeamId: null,
  statisticsView: 'browser',
  statisticsTeamId: null,
  statisticsPlayerId: null,
  statisticsPlayerSlug: null,
  statisticsMode: 'game',
  statisticsSeason: null,
  statisticsStandingsSeason: null,
  statisticsScoresSeason: null,
  statisticsScoresPhase: null,
  statisticsScoresWeek: null,
  statisticsScoresGameId: null,
  statisticsScoresSection: 'overview',
  statisticsScoresPlayerGroup: null,
  statisticsScoresPlayerId: null,
  statisticsScoresAwayTeamId: null,
  statisticsScoresHomeTeamId: null,
  statisticsScheduleMode: null,
  statisticsScheduleWeek: null,
  statisticsScheduleTeamId: null,
  statisticsScheduleFilter: null,
  statisticsScheduleGameId: null,
  companionView: 'matchups',
  playoffLeagueId: null,
  playoffLeagueView: null,
  leagueView: 'standings',
  rankingsPosition: null,
  rankingsRosterId: null,
  rankingsQuery: null,
  rankingsNflTeams: null,
  rankingsSort: null,
  rankingsSortDir: null,
  rankingsValueMode: null,
  rankingsRankScope: null,
  rankingsUnrosteredOnly: null,
  matchupWeek: null,
  scheduleMode: null,
  scheduleWeek: null,
  scheduleRosterId: null,
  matchupPlayerId: null,
  matchupRosterId: null,
  injuriesPlayerId: null,
  leagueSubview: null,
  leagueRosterId: null,
  heatmapViewMode: null,
  heatmapFutureOpponents: null,
  heatmapPosition: null,
  heatmapDefensePosition: null,
  heatmapStatMode: null,
  heatmapDefenseStatMode: null,
  heatmapScope: null,
  heatmapLocation: null,
  heatmapSortKey: null,
  heatmapSortDir: null,
  heatmapTeamSort: null,
  heatmapUseTeamColors: null,
  heatmapVegasView: null,
  heatmapReceiverRole: null,
  defenseMode: null,
  defensePosition: null,
  defenseStat: null,
  defenseSort: null,
  defenseDir: null,
  defenseQuery: null,
  defensePinnedTeams: null,
  defenseReturnGameId: null,
  defenseReturnTeamId: null,
  tradeView: 'agent',
  tradePlayerId: null,
  tradeSide: null,
  tradePartnerRosterId: null,
  tradeOtherPlayerId: null,
  scoutView: 'prospects',
  draftView: null,
  sleeperDraftId: null,
};

function normalizeTeamId(teamId) {
  if (typeof teamId !== 'string') return null;
  const value = teamId.trim();
  return value ? value.toUpperCase() : null;
}

// A schedule game id is an opaque provider id (ESPN event id or schedule key);
// only characters that survive a query string untouched are kept.
function normalizeScheduleGameId(gameId) {
  if (gameId == null) return null;
  const value = String(gameId).trim();
  return /^[A-Za-z0-9_.:-]{1,64}$/.test(value) ? value : null;
}

// Pinned defenses arrive as "KC,BUF"; keep up to two distinct team ids.
function normalizePinnedTeams(value) {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  const teams = [...new Set(list.map(normalizeTeamId).filter((team) => team && /^[A-Z]{2,3}$/.test(team)))].slice(0, 2);
  return teams.length ? teams.join(',') : null;
}

function normalizePlayerId(playerId) {
  if (playerId == null) return null;
  const value = String(playerId).trim();
  return value || null;
}

function normalizePosition(position) {
  if (typeof position !== 'string') return null;
  const value = position.trim().toUpperCase();
  return value || null;
}

function normalizeRankingsPositions(positions) {
  const values = Array.isArray(positions)
    ? positions.flatMap((value) => String(value ?? '').split(','))
    : typeof positions === 'string'
      ? positions.split(',')
      : [];
  const tokens = [...new Set(values.map((value) => value.trim().toUpperCase()).filter(Boolean))];
  if (!tokens.length || tokens.includes('ALL')) return null;
  const selected = new Set(tokens.filter((value) => RANKINGS_POSITION_FILTERS.includes(value)));
  if (!selected.size) return null;
  return RANKINGS_POSITION_FILTERS.filter((value) => selected.has(value)).join(',');
}

function normalizeRankingsNflTeams(teams) {
  const values = Array.isArray(teams)
    ? teams.flatMap((value) => String(value ?? '').split(','))
    : typeof teams === 'string'
      ? teams.split(',')
      : [];
  const normalized = [...new Set(values
    .map((value) => value.trim().toUpperCase())
    .filter((value) => /^[A-Z]{2,3}$/.test(value)))].slice(0, 32);
  return normalized.length ? normalized.join(',') : null;
}

function normalizeRankingsQuery(query) {
  if (typeof query !== 'string') return null;
  const value = query.slice(0, 160);
  return value || null;
}

function normalizeStatisticsMode(mode) {
  if (typeof mode === 'string' && mode.trim().toLowerCase() === 'hybrid') return 'fantasy';
  const value = normalizeLowerToken(mode, STATISTICS_MODES, 'game');
  return value ?? 'game';
}

function normalizeLowerToken(value, allowedValues, fallback = null) {
  if (typeof value !== 'string') return fallback;
  const normalized = value.trim().toLowerCase();
  return allowedValues.has(normalized) ? normalized : fallback;
}

function normalizeDraftView(value) {
  const view = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!view) return null;
  if (view === 'draft-order') return 'results';
  return DRAFT_VIEWS.has(view) ? view : 'war-room';
}

function normalizeBooleanFlag(value) {
  if (value === true || value === 'true' || value === '1' || value === 1) return '1';
  if (value === false || value === 'false' || value === '0' || value === 0) return '0';
  return null;
}

function normalizeHeatmapSortKey(value) {
  const keyword = normalizeLowerToken(value, new Set(['avg', 'team']));
  if (keyword) return keyword;
  return normalizeWeek(value);
}

function normalizeWeek(week) {
  if (week == null || week === '') return null;
  const parsed = Number.parseInt(String(week), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function normalizeStatisticsScheduleWeek(week) {
  if (typeof week === 'string') {
    const normalized = week.trim().toLowerCase();
    if (/^pre-[1-4]$/.test(normalized)) return normalized;
  }
  return normalizeWeek(week);
}

function normalizeStatisticsScoresSeason(season) {
  if (season == null || season === '') return null;
  const parsed = Number(season);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function normalizeHistorySeason(season) {
  if (season == null || season === '') return null;
  const parsed = Number(season);
  return Number.isInteger(parsed) && parsed >= 2002 && parsed <= 2200 ? parsed : null;
}

function normalizeStatisticsScoresWeek(week) {
  if (week == null || week === '') return null;
  const normalized = String(week).trim().toLowerCase();
  if (STATISTICS_SCORES_POSTSEASON_WEEKS.has(normalized)) return normalized;
  const prefixedWeek = normalized.match(/^(?:pre|reg)-(\d+)$/)?.[1];
  const numericWeek = prefixedWeek ?? (/^\d+$/.test(normalized) ? normalized : null);
  if (!numericWeek) return null;
  const parsed = Number(numericWeek);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function normalizeStatisticsScoresPhase(phase) {
  return normalizeLowerToken(phase, STATISTICS_SCORES_PHASES);
}

function sanitizeSlug(slug) {
  if (typeof slug !== 'string') return null;
  const value = slug.trim().toLowerCase();
  return value || null;
}

function decodeSegment(segment) {
  if (typeof segment !== 'string') return '';
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function parseQueryValue(searchParams, key) {
  const value = searchParams.get(key);
  return value == null || value === '' ? null : value;
}

function buildQueryString(entries) {
  const searchParams = new URLSearchParams();
  entries.forEach(([key, value]) => {
    if (value == null || value === '') return;
    searchParams.set(key, String(value));
  });
  const serialized = searchParams.toString();
  return serialized ? `?${serialized}` : '';
}

export function slugifyRouteSegment(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[’'.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function getDefaultRouteForTab(tab) {
  switch (tab) {
    case 'statistics':
      return { ...DEFAULT_ROUTE, activeTab: 'statistics', statisticsView: 'browser' };
    case 'fantasy':
    case 'companion':
      return { ...DEFAULT_ROUTE, activeTab: 'fantasy', companionView: 'matchups' };
    case 'league':
      return { ...DEFAULT_ROUTE, activeTab: 'league', leagueView: 'standings' };
    case 'trade':
      return { ...DEFAULT_ROUTE, activeTab: 'trade', tradeView: 'agent' };
    case 'scout':
      return { ...DEFAULT_ROUTE, activeTab: 'scout' };
    case 'draft':
      return { ...DEFAULT_ROUTE, activeTab: 'draft' };
    case 'predictions':
    default:
      return { ...DEFAULT_ROUTE, activeTab: 'predictions', seasonView: 'predictions' };
  }
}

export function normalizeAppRoute(route = {}) {
  const activeTab = route.activeTab === 'companion'
    ? 'fantasy'
    : (route.activeTab ?? DEFAULT_ROUTE.activeTab);

  if (activeTab === 'statistics') {
    const statisticsView = STATISTICS_VIEWS.has(route.statisticsView)
      ? route.statisticsView
      : DEFAULT_ROUTE.statisticsView;
    const statisticsTeamId = normalizeTeamId(route.statisticsTeamId);
    const statisticsPlayerId = normalizePlayerId(route.statisticsPlayerId);
    const statisticsPlayerSlug = sanitizeSlug(route.statisticsPlayerSlug);
    const statisticsMode = normalizeStatisticsMode(route.statisticsMode);
    const statisticsSeason = normalizeHistorySeason(route.statisticsSeason);
    const statisticsStandingsSeason = normalizeHistorySeason(route.statisticsStandingsSeason);
    const legacyScheduleFilter = normalizeLowerToken(route.statisticsScheduleMode, STATISTICS_SCHEDULE_FILTERS);
    const explicitScheduleFilter = normalizeLowerToken(route.statisticsScheduleFilter, STATISTICS_SCHEDULE_FILTERS);
    const statisticsScheduleMode = normalizeLowerToken(route.statisticsScheduleMode, STATISTICS_SCHEDULE_MODES)
      ?? (legacyScheduleFilter || explicitScheduleFilter ? 'week' : null);
    const statisticsScheduleWeek = normalizeStatisticsScheduleWeek(route.statisticsScheduleWeek);
    const statisticsScheduleTeamId = normalizeTeamId(route.statisticsScheduleTeamId);
    const statisticsScheduleFilter = explicitScheduleFilter ?? legacyScheduleFilter;

    if (statisticsView === 'schedule') {
      return {
        ...DEFAULT_ROUTE,
        activeTab: 'statistics',
        statisticsView: 'schedule',
        statisticsScheduleMode,
        statisticsScheduleWeek,
        statisticsScheduleTeamId,
        statisticsScheduleFilter,
        // A drill-in needs enough route context to find its schedule row: a
        // selected team in By Team, or a selected week in By Week.
        statisticsScheduleGameId: (
          (statisticsScheduleMode === 'team' && statisticsScheduleTeamId)
          || (statisticsScheduleMode === 'week' && statisticsScheduleWeek != null)
        ) ? normalizeScheduleGameId(route.statisticsScheduleGameId) : null,
      };
    }

    if (statisticsView === 'standings') {
      return {
        ...DEFAULT_ROUTE,
        activeTab: 'statistics',
        statisticsView: 'standings',
        statisticsStandingsSeason,
      };
    }

    if (statisticsView === 'playoffs') {
      return { ...DEFAULT_ROUTE, activeTab: 'statistics', statisticsView: 'playoffs' };
    }

    if (statisticsView === 'scores') {
      const statisticsScoresSeason = normalizeStatisticsScoresSeason(route.statisticsScoresSeason);
      const statisticsScoresPhase = normalizeStatisticsScoresPhase(route.statisticsScoresPhase);
      const statisticsScoresWeek = normalizeStatisticsScoresWeek(route.statisticsScoresWeek);
      const statisticsScoresGameId = normalizePlayerId(route.statisticsScoresGameId);
      const statisticsScoresSection = statisticsScoresGameId
        ? normalizeLowerToken(route.statisticsScoresSection, STATISTICS_SCORES_SECTIONS, 'overview')
        : 'overview';
      return {
        ...DEFAULT_ROUTE,
        activeTab: 'statistics',
        statisticsView: 'scores',
        statisticsScoresSeason,
        statisticsScoresPhase,
        statisticsScoresWeek,
        statisticsScoresGameId,
        statisticsScoresSection,
        statisticsScoresPlayerGroup: statisticsScoresGameId && statisticsScoresSection === 'players'
          ? normalizeLowerToken(route.statisticsScoresPlayerGroup, STATISTICS_SCORES_PLAYER_GROUPS)
          : null,
        // The player whose quarter split opens expanded on Players.
        statisticsScoresPlayerId: statisticsScoresGameId && statisticsScoresSection === 'players'
          ? normalizePlayerId(route.statisticsScoresPlayerId)
          : null,
        statisticsScoresAwayTeamId: statisticsScoresGameId ? normalizeTeamId(route.statisticsScoresAwayTeamId) : null,
        statisticsScoresHomeTeamId: statisticsScoresGameId ? normalizeTeamId(route.statisticsScoresHomeTeamId) : null,
      };
    }

    if (statisticsView === 'player' && statisticsPlayerId) {
      return {
        ...DEFAULT_ROUTE,
        activeTab: 'statistics',
        statisticsView: 'player',
        statisticsPlayerId,
        statisticsPlayerSlug,
        statisticsMode,
        statisticsSeason,
      };
    }

    if (statisticsView === 'team' && statisticsTeamId) {
      return {
        ...DEFAULT_ROUTE,
        activeTab: 'statistics',
        statisticsView: 'team',
        statisticsTeamId,
        statisticsSeason,
      };
    }

    return { ...DEFAULT_ROUTE, activeTab: 'statistics', statisticsView: 'browser' };
  }

  if (activeTab === 'fantasy') {
    const legacyWaiversRoute = route.companionView === 'waivers' || route.companionView === 'waiver';
    const requestedView = normalizeCompanionView(route.companionView);
    const companionView = requestedView === 'playoff-league' && !isPlayoffLeagueId(route.playoffLeagueId)
      ? DEFAULT_ROUTE.companionView
      : requestedView;
    const normalized = {
      ...DEFAULT_ROUTE,
      activeTab: 'fantasy',
      companionView,
    };

    if (companionView === 'rankings') {
      normalized.rankingsPosition = normalizeRankingsPositions(
        legacyWaiversRoute
          ? route.waiverPosition ?? route.rankingsPosition
          : route.rankingsPosition,
      );
      normalized.rankingsRosterId = normalizePlayerId(route.rankingsRosterId);
      normalized.rankingsQuery = normalizeRankingsQuery(route.rankingsQuery);
      normalized.rankingsNflTeams = normalizeRankingsNflTeams(route.rankingsNflTeams);
      normalized.rankingsSort = normalizeLowerToken(route.rankingsSort, RANKINGS_SORTS, legacyWaiversRoute ? 'projected' : 'season');
      normalized.rankingsSortDir = normalizeLowerToken(route.rankingsSortDir, new Set(['asc', 'desc']), 'desc');
      normalized.rankingsValueMode = normalizeLowerToken(route.rankingsValueMode, new Set(['fantasy', 'raw']), 'fantasy');
      normalized.rankingsRankScope = normalizeLowerToken(route.rankingsRankScope, new Set(['overall', 'position']), 'overall');
      normalized.rankingsUnrosteredOnly = legacyWaiversRoute
        || normalizeBooleanFlag(route.rankingsUnrosteredOnly) === '1';
    }

    if (companionView === 'matchups') {
      normalized.matchupWeek = normalizeWeek(route.matchupWeek);
      normalized.matchupPlayerId = normalizePlayerId(route.matchupPlayerId);
      normalized.matchupRosterId = normalizePlayerId(route.matchupRosterId);
    }

    // A Playoff League is read by ID and never becomes the selected league.
    if (companionView === 'playoff-league') {
      normalized.playoffLeagueId = String(route.playoffLeagueId);
      normalized.playoffLeagueView = normalizeLowerToken(route.playoffLeagueView, new Set(PLAYOFF_LEAGUE_VIEWS), null);
    }

    if (companionView === 'injuries') {
      normalized.injuriesPlayerId = normalizePlayerId(route.injuriesPlayerId);
    }

    if (companionView === 'schedule') {
      normalized.scheduleMode = normalizeLowerToken(route.scheduleMode, new Set(['season', 'league']), 'season');
      normalized.scheduleWeek = normalizeWeek(route.scheduleWeek);
      normalized.scheduleRosterId = normalizePlayerId(route.scheduleRosterId);
    }

    if (companionView === 'rosters') {
      normalized.leagueSubview = normalizeLowerToken(route.leagueSubview, new Set(['roster', 'picks']), 'roster');
      normalized.leagueRosterId = normalizePlayerId(route.leagueRosterId);
    }

    if (companionView === 'heatmap') {
      normalized.heatmapViewMode = normalizeLowerToken(route.heatmapViewMode, new Set(['offense', 'defense']), 'offense');
      normalized.heatmapFutureOpponents = normalizeBooleanFlag(route.heatmapFutureOpponents) ?? '1';
      normalized.heatmapPosition = normalizePosition(route.heatmapPosition);
      normalized.heatmapDefensePosition = normalizePosition(route.heatmapDefensePosition);
      normalized.heatmapStatMode = normalizeLowerToken(route.heatmapStatMode, new Set(['pts', 'pts_allowed', 'rec_yd', 'rush_yd', 'pass_td', 'rec_td', 'rush_td', 'total_td', 'pass_sack', 'pass_int', 'ol_qb_hit', 'ol_before_contact', 'game_score', 'vegas_odds']), 'pts');
      normalized.heatmapDefenseStatMode = normalizeLowerToken(route.heatmapDefenseStatMode, new Set(['pts', 'pts_allowed', 'sack', 'int', 'def_td', 'safe', 'tkl_loss', 'qb_hit', 'idp_sack', 'idp_int', 'idp_ff', 'idp_tkl_loss', 'idp_pd', 'idp_qbhit', 'idp_def_td']), 'pts');
      normalized.heatmapScope = normalizeLowerToken(route.heatmapScope, new Set(['overall', 'week', 'team']), 'overall');
      normalized.heatmapLocation = normalizeLowerToken(route.heatmapLocation, new Set(['all', 'home', 'away']), 'all');
      normalized.heatmapSortKey = normalizeHeatmapSortKey(route.heatmapSortKey) ?? 'avg';
      normalized.heatmapSortDir = normalizeLowerToken(route.heatmapSortDir, new Set(['asc', 'desc']), 'desc');
      normalized.heatmapTeamSort = normalizeLowerToken(route.heatmapTeamSort, new Set(['alpha', 'conf', 'division']), 'alpha');
      normalized.heatmapUseTeamColors = normalizeBooleanFlag(route.heatmapUseTeamColors) ?? '0';
      normalized.heatmapVegasView = normalizeLowerToken(route.heatmapVegasView, new Set(['spread', 'ou']), 'spread');
      normalized.heatmapReceiverRole = normalizeLowerToken(route.heatmapReceiverRole, new Set(['all', 'slot', 'outside']), 'all');
    }

    if (companionView === 'defenses') {
      const defensePosition = normalizePosition(route.defensePosition) ?? 'ALL';
      const defenseStatsByPosition = {
        ALL: new Set(['total_yd', 'total_td']),
        QB: new Set(['pass_yd', 'pass_td', 'rush_yd', 'rush_td']),
        RB: new Set(['rush_att', 'rush_yd', 'rush_td', 'rec', 'rec_yd', 'rec_td']),
        WR: new Set(['rec', 'rec_yd', 'rec_td', 'rush_yd', 'rush_td']),
        TE: new Set(['rec', 'rec_yd', 'rec_td', 'rush_yd', 'rush_td']),
        K: new Set(['fgm', 'fgmiss', 'xpm', 'xpmiss']),
      };
      const normalizedDefensePosition = ['ALL', 'QB', 'RB', 'WR', 'TE', 'K'].includes(defensePosition) ? defensePosition : 'ALL';
      const defaultDefenseStatByPosition = {
        ALL: 'total_yd',
        QB: 'pass_yd',
        RB: 'rush_att',
        WR: 'rec',
        TE: 'rec',
        K: 'fgm',
      };
      const defaultDefenseStat = defaultDefenseStatByPosition[normalizedDefensePosition] ?? 'total_yd';
      normalized.defenseMode = normalizeLowerToken(route.defenseMode, new Set(['stats', 'fantasy']), 'stats');
      normalized.defensePosition = normalizedDefensePosition;
      normalized.defenseStat = normalizeLowerToken(route.defenseStat, defenseStatsByPosition[normalizedDefensePosition], defaultDefenseStat);
      normalized.defenseSort = normalizeLowerToken(route.defenseSort, new Set(['total', 'avg', 'team']), 'total');
      normalized.defenseDir = normalizeLowerToken(route.defenseDir, new Set(['asc', 'desc']), 'desc');
      normalized.defenseQuery = typeof route.defenseQuery === 'string' ? route.defenseQuery.trim() || null : null;
      normalized.defensePinnedTeams = normalizePinnedTeams(route.defensePinnedTeams);
      // A return trip needs both the team whose schedule was open and the game.
      const returnGameId = normalizeScheduleGameId(route.defenseReturnGameId);
      const returnTeamId = normalizeTeamId(route.defenseReturnTeamId);
      normalized.defenseReturnGameId = returnGameId && returnTeamId ? returnGameId : null;
      normalized.defenseReturnTeamId = returnGameId && returnTeamId ? returnTeamId : null;
    }

    return normalized;
  }

  if (activeTab === 'league') {
    return {
      ...DEFAULT_ROUTE,
      activeTab: 'league',
      leagueView: normalizeLowerToken(route.leagueView, LEAGUE_VIEWS, DEFAULT_ROUTE.leagueView),
    };
  }

  if (activeTab === 'scout') {
    return {
      ...DEFAULT_ROUTE,
      activeTab: 'scout',
      scoutView: normalizeLowerToken(route.scoutView, SCOUT_VIEWS, DEFAULT_ROUTE.scoutView),
    };
  }

  if (activeTab === 'draft') {
    return {
      ...DEFAULT_ROUTE,
      activeTab: 'draft',
      draftView: normalizeDraftView(route.draftView),
      sleeperDraftId: normalizePlayerId(route.sleeperDraftId ?? route.draftId),
    };
  }

  if (activeTab === 'trade') {
    const tradeView = TRADE_VIEWS.has(route.tradeView)
      ? route.tradeView
      : DEFAULT_ROUTE.tradeView;
    return {
      ...DEFAULT_ROUTE,
      activeTab: 'trade',
      tradeView,
      tradePlayerId: normalizePlayerId(route.tradePlayerId),
      tradeSide: route.tradeSide === 'get' ? 'get' : route.tradeSide === 'give' ? 'give' : null,
      tradePartnerRosterId: normalizePlayerId(route.tradePartnerRosterId),
      tradeOtherPlayerId: normalizePlayerId(route.tradeOtherPlayerId),
    };
  }

  const seasonView = PREDICTIONS_VIEWS.has(route.seasonView)
    ? route.seasonView
    : DEFAULT_ROUTE.seasonView;
  const predictionsTeamId = normalizeTeamId(route.predictionsTeamId);
  return { ...DEFAULT_ROUTE, activeTab: 'predictions', seasonView, predictionsTeamId };
}

export function parseAppRoute(pathname = '/', search = '') {
  const segments = pathname.split('/').filter(Boolean).map(decodeSegment);
  const [section, subview] = segments;
  const searchParams = new URLSearchParams(search || '');

  switch (section) {
    case 'statistics': {
      const [, statisticsSubview, statisticsParam, statisticsSlug] = segments;
      if (statisticsSubview === 'team') {
        return normalizeAppRoute({
          activeTab: 'statistics',
          statisticsView: 'team',
          statisticsTeamId: statisticsParam,
          statisticsSeason: parseQueryValue(searchParams, 'season'),
        });
      }
      if (statisticsSubview === 'player') {
        return normalizeAppRoute({
          activeTab: 'statistics',
          statisticsView: 'player',
          statisticsPlayerId: statisticsParam,
          statisticsPlayerSlug: statisticsSlug,
          statisticsMode: parseQueryValue(searchParams, 'mode'),
          statisticsSeason: parseQueryValue(searchParams, 'season'),
        });
      }
      if (statisticsSubview === 'schedule') {
        return normalizeAppRoute({
          activeTab: 'statistics',
          statisticsView: 'schedule',
          statisticsScheduleMode: parseQueryValue(searchParams, 'mode'),
          statisticsScheduleWeek: parseQueryValue(searchParams, 'week'),
          statisticsScheduleTeamId: parseQueryValue(searchParams, 'team'),
          statisticsScheduleFilter: parseQueryValue(searchParams, 'filter'),
          statisticsScheduleGameId: parseQueryValue(searchParams, 'game'),
        });
      }
      if (statisticsSubview === 'standings') {
        return normalizeAppRoute({
          activeTab: 'statistics',
          statisticsView: 'standings',
          statisticsStandingsSeason: parseQueryValue(searchParams, 'season'),
        });
      }
      if (statisticsSubview === 'playoffs') {
        return normalizeAppRoute({ activeTab: 'statistics', statisticsView: 'playoffs' });
      }
      if (statisticsSubview === 'scores') {
        return normalizeAppRoute({
          activeTab: 'statistics',
          statisticsView: 'scores',
          statisticsScoresSeason: parseQueryValue(searchParams, 'season'),
          statisticsScoresPhase: parseQueryValue(searchParams, 'phase'),
          statisticsScoresWeek: parseQueryValue(searchParams, 'week'),
          statisticsScoresGameId: parseQueryValue(searchParams, 'game'),
          statisticsScoresSection: parseQueryValue(searchParams, 'tab'),
          statisticsScoresPlayerGroup: parseQueryValue(searchParams, 'group'),
          statisticsScoresPlayerId: parseQueryValue(searchParams, 'player'),
          statisticsScoresAwayTeamId: parseQueryValue(searchParams, 'awayTeam'),
          statisticsScoresHomeTeamId: parseQueryValue(searchParams, 'homeTeam'),
        });
      }
      return normalizeAppRoute({ activeTab: 'statistics', statisticsView: 'browser' });
    }
    case 'fantasy':
      return normalizeAppRoute({
        activeTab: 'fantasy',
        companionView: subview,
        playoffLeagueId: parseQueryValue(searchParams, 'league'),
        playoffLeagueView: parseQueryValue(searchParams, 'view'),
        rankingsPosition: parseQueryValue(searchParams, 'pos'),
        rankingsRosterId: parseQueryValue(searchParams, 'team'),
        rankingsQuery: parseQueryValue(searchParams, 'q'),
        rankingsNflTeams: parseQueryValue(searchParams, 'nfl'),
        rankingsSort: parseQueryValue(searchParams, 'sort'),
        rankingsSortDir: parseQueryValue(searchParams, 'dir'),
        rankingsValueMode: parseQueryValue(searchParams, 'value'),
        rankingsRankScope: parseQueryValue(searchParams, 'scope'),
        rankingsUnrosteredOnly: parseQueryValue(searchParams, 'unrostered'),
        waiverPosition: parseQueryValue(searchParams, 'position'),
        matchupWeek: parseQueryValue(searchParams, 'week'),
        matchupPlayerId: parseQueryValue(searchParams, 'player'),
        matchupRosterId: parseQueryValue(searchParams, 'team'),
        injuriesPlayerId: parseQueryValue(searchParams, 'player'),
        scheduleMode: parseQueryValue(searchParams, 'mode'),
        scheduleWeek: parseQueryValue(searchParams, 'week'),
        scheduleRosterId: parseQueryValue(searchParams, 'team'),
        leagueSubview: parseQueryValue(searchParams, 'sub'),
        leagueRosterId: parseQueryValue(searchParams, 'team'),
        heatmapViewMode: parseQueryValue(searchParams, 'mode'),
        heatmapFutureOpponents: parseQueryValue(searchParams, 'future'),
        heatmapPosition: parseQueryValue(searchParams, 'pos'),
        heatmapDefensePosition: parseQueryValue(searchParams, 'defPos'),
        heatmapStatMode: parseQueryValue(searchParams, 'stat'),
        heatmapDefenseStatMode: parseQueryValue(searchParams, 'defStat'),
        heatmapScope: parseQueryValue(searchParams, 'scope'),
        heatmapLocation: parseQueryValue(searchParams, 'loc'),
        heatmapSortKey: parseQueryValue(searchParams, 'sort'),
        heatmapSortDir: parseQueryValue(searchParams, 'dir'),
        heatmapTeamSort: parseQueryValue(searchParams, 'teams'),
        heatmapUseTeamColors: parseQueryValue(searchParams, 'colors'),
        heatmapVegasView: parseQueryValue(searchParams, 'odds'),
        heatmapReceiverRole: parseQueryValue(searchParams, 'role'),
        defenseMode: parseQueryValue(searchParams, 'mode'),
        defensePosition: parseQueryValue(searchParams, 'pos'),
        defenseStat: parseQueryValue(searchParams, 'stat'),
        defenseSort: parseQueryValue(searchParams, 'sort'),
        defenseDir: parseQueryValue(searchParams, 'dir'),
        defenseQuery: parseQueryValue(searchParams, 'q'),
        defensePinnedTeams: parseQueryValue(searchParams, 'pin'),
        defenseReturnGameId: parseQueryValue(searchParams, 'fromGame'),
        defenseReturnTeamId: parseQueryValue(searchParams, 'fromTeam'),
      });
    case 'league':
      return normalizeAppRoute({ activeTab: 'league', leagueView: subview });
    case 'companion':
      if (subview === 'draft') {
        return getDefaultRouteForTab('draft');
      }
      if (LEAGUE_VIEWS.has(subview)) {
        return normalizeAppRoute({ activeTab: 'league', leagueView: subview });
      }
      return normalizeAppRoute({
        activeTab: 'fantasy',
        companionView: subview,
        rankingsPosition: parseQueryValue(searchParams, 'pos'),
        rankingsRosterId: parseQueryValue(searchParams, 'team'),
        rankingsQuery: parseQueryValue(searchParams, 'q'),
        rankingsNflTeams: parseQueryValue(searchParams, 'nfl'),
        rankingsSort: parseQueryValue(searchParams, 'sort'),
        rankingsSortDir: parseQueryValue(searchParams, 'dir'),
        rankingsValueMode: parseQueryValue(searchParams, 'value'),
        rankingsRankScope: parseQueryValue(searchParams, 'scope'),
        rankingsUnrosteredOnly: parseQueryValue(searchParams, 'unrostered'),
        waiverPosition: parseQueryValue(searchParams, 'position'),
        matchupWeek: parseQueryValue(searchParams, 'week'),
        matchupPlayerId: parseQueryValue(searchParams, 'player'),
        matchupRosterId: parseQueryValue(searchParams, 'team'),
        injuriesPlayerId: parseQueryValue(searchParams, 'player'),
        scheduleMode: parseQueryValue(searchParams, 'mode'),
        scheduleWeek: parseQueryValue(searchParams, 'week'),
        scheduleRosterId: parseQueryValue(searchParams, 'team'),
        leagueSubview: parseQueryValue(searchParams, 'sub'),
        leagueRosterId: parseQueryValue(searchParams, 'team'),
        heatmapViewMode: parseQueryValue(searchParams, 'mode'),
        heatmapFutureOpponents: parseQueryValue(searchParams, 'future'),
        heatmapPosition: parseQueryValue(searchParams, 'pos'),
        heatmapDefensePosition: parseQueryValue(searchParams, 'defPos'),
        heatmapStatMode: parseQueryValue(searchParams, 'stat'),
        heatmapDefenseStatMode: parseQueryValue(searchParams, 'defStat'),
        heatmapScope: parseQueryValue(searchParams, 'scope'),
        heatmapLocation: parseQueryValue(searchParams, 'loc'),
        heatmapSortKey: parseQueryValue(searchParams, 'sort'),
        heatmapSortDir: parseQueryValue(searchParams, 'dir'),
        heatmapTeamSort: parseQueryValue(searchParams, 'teams'),
        heatmapUseTeamColors: parseQueryValue(searchParams, 'colors'),
        heatmapVegasView: parseQueryValue(searchParams, 'odds'),
        heatmapReceiverRole: parseQueryValue(searchParams, 'role'),
        defenseMode: parseQueryValue(searchParams, 'mode'),
        defensePosition: parseQueryValue(searchParams, 'pos'),
        defenseStat: parseQueryValue(searchParams, 'stat'),
        defenseSort: parseQueryValue(searchParams, 'sort'),
        defenseDir: parseQueryValue(searchParams, 'dir'),
        defenseQuery: parseQueryValue(searchParams, 'q'),
        defensePinnedTeams: parseQueryValue(searchParams, 'pin'),
        defenseReturnGameId: parseQueryValue(searchParams, 'fromGame'),
        defenseReturnTeamId: parseQueryValue(searchParams, 'fromTeam'),
      });
    case 'trade':
      return normalizeAppRoute({
        activeTab: 'trade',
        tradeView: subview,
        tradePlayerId: parseQueryValue(searchParams, 'player'),
        tradeSide: parseQueryValue(searchParams, 'side'),
        tradePartnerRosterId: parseQueryValue(searchParams, 'partner'),
        tradeOtherPlayerId: parseQueryValue(searchParams, 'other'),
      });
    case 'scout':
      return normalizeAppRoute({ activeTab: 'scout', scoutView: subview });
    case 'draft':
      return normalizeAppRoute({
        activeTab: 'draft',
        draftView: subview,
        sleeperDraftId: parseQueryValue(searchParams, 'sleeperDraftId') ?? parseQueryValue(searchParams, 'draftId'),
      });
    case 'predictions': {
      const [, predictionsSubview, predictionsParam] = segments;
      if (predictionsSubview === 'team') {
        return normalizeAppRoute({
          activeTab: 'predictions',
          seasonView: 'predictions',
          predictionsTeamId: predictionsParam,
        });
      }
      return normalizeAppRoute({ activeTab: 'predictions', seasonView: predictionsSubview ?? 'predictions' });
    }
    default:
      return normalizeAppRoute(DEFAULT_ROUTE);
  }
}

export function buildAppPath(route) {
  const normalized = normalizeAppRoute(route);

  switch (normalized.activeTab) {
    case 'statistics':
      if (normalized.statisticsView === 'schedule') {
        return `/statistics/schedule${buildQueryString([
          ['mode', normalized.statisticsScheduleMode],
          ['week', normalized.statisticsScheduleMode === 'week' ? normalized.statisticsScheduleWeek : null],
          ['team', normalized.statisticsScheduleMode === 'team' ? normalized.statisticsScheduleTeamId : null],
          ['filter', normalized.statisticsScheduleFilter],
          ['game', normalized.statisticsScheduleGameId],
        ])}`;
      }
      if (normalized.statisticsView === 'standings') {
        return `/statistics/standings${buildQueryString([
          ['season', normalized.statisticsStandingsSeason],
        ])}`;
      }
      if (normalized.statisticsView === 'playoffs') {
        return '/statistics/playoffs';
      }
      if (normalized.statisticsView === 'scores') {
        return `/statistics/scores${buildQueryString([
          ['season', normalized.statisticsScoresSeason],
          ['phase', normalized.statisticsScoresPhase],
          ['week', normalized.statisticsScoresWeek],
          ['game', normalized.statisticsScoresGameId],
          ['tab', normalized.statisticsScoresGameId && normalized.statisticsScoresSection !== 'overview'
            ? normalized.statisticsScoresSection
            : null],
          ['group', normalized.statisticsScoresGameId && normalized.statisticsScoresSection === 'players'
            ? normalized.statisticsScoresPlayerGroup
            : null],
          ['player', normalized.statisticsScoresGameId && normalized.statisticsScoresSection === 'players'
            ? normalized.statisticsScoresPlayerId
            : null],
          ['awayTeam', normalized.statisticsScoresGameId ? normalized.statisticsScoresAwayTeamId : null],
          ['homeTeam', normalized.statisticsScoresGameId ? normalized.statisticsScoresHomeTeamId : null],
        ])}`;
      }
      if (normalized.statisticsView === 'team' && normalized.statisticsTeamId) {
        return `/statistics/team/${encodeURIComponent(normalized.statisticsTeamId.toLowerCase())}${buildQueryString([
          ['season', normalized.statisticsSeason],
        ])}`;
      }
      if (normalized.statisticsView === 'player' && normalized.statisticsPlayerId) {
        const slug = normalized.statisticsPlayerSlug || 'player';
        return `/statistics/player/${encodeURIComponent(normalized.statisticsPlayerId)}/${encodeURIComponent(slug)}${buildQueryString([
          ['mode', normalized.statisticsMode !== 'game' ? normalized.statisticsMode : null],
          ['season', normalized.statisticsSeason],
        ])}`;
      }
      return '/statistics';
    case 'fantasy': {
      const basePath = `/fantasy/${normalized.companionView}`;
      if (normalized.companionView === 'rankings') {
        return `${basePath}${buildQueryString([
          ['pos', normalized.rankingsPosition],
          ['team', normalized.rankingsRosterId],
          ['q', normalized.rankingsQuery],
          ['nfl', normalized.rankingsNflTeams],
          ['sort', normalized.rankingsSort !== 'season' ? normalized.rankingsSort : null],
          ['dir', normalized.rankingsSortDir !== 'desc' ? normalized.rankingsSortDir : null],
          ['value', normalized.rankingsValueMode !== 'fantasy' ? normalized.rankingsValueMode : null],
          ['scope', normalized.rankingsRankScope !== 'overall' ? normalized.rankingsRankScope : null],
          ['unrostered', normalized.rankingsUnrosteredOnly ? '1' : null],
        ])}`;
      }
      if (normalized.companionView === 'matchups') {
        return `${basePath}${buildQueryString([
          ['week', normalized.matchupWeek],
          ['player', normalized.matchupPlayerId],
          ['team', normalized.matchupRosterId],
        ])}`;
      }
      if (normalized.companionView === 'playoff-league') {
        return `${basePath}${buildQueryString([
          ['league', normalized.playoffLeagueId],
          ['view', normalized.playoffLeagueView],
        ])}`;
      }
      if (normalized.companionView === 'injuries') {
        return `${basePath}${buildQueryString([
          ['player', normalized.injuriesPlayerId],
        ])}`;
      }
      if (normalized.companionView === 'schedule') {
        return `${basePath}${buildQueryString([
          ['mode', normalized.scheduleMode !== 'season' ? normalized.scheduleMode : null],
          ['week', normalized.scheduleWeek],
          ['team', normalized.scheduleRosterId],
        ])}`;
      }
      if (normalized.companionView === 'rosters') {
        return `${basePath}${buildQueryString([
          ['sub', normalized.leagueSubview !== 'roster' ? normalized.leagueSubview : null],
          ['team', normalized.leagueRosterId],
        ])}`;
      }
      if (normalized.companionView === 'heatmap') {
        return `${basePath}${buildQueryString([
          ['mode', normalized.heatmapViewMode !== 'offense' ? normalized.heatmapViewMode : null],
          ['future', normalized.heatmapFutureOpponents !== '1' ? normalized.heatmapFutureOpponents : null],
          ['pos', normalized.heatmapPosition],
          ['defPos', normalized.heatmapDefensePosition],
          ['stat', normalized.heatmapStatMode !== 'pts' ? normalized.heatmapStatMode : null],
          ['defStat', normalized.heatmapDefenseStatMode !== 'pts' ? normalized.heatmapDefenseStatMode : null],
          ['scope', normalized.heatmapScope !== 'overall' ? normalized.heatmapScope : null],
          ['loc', normalized.heatmapLocation !== 'all' ? normalized.heatmapLocation : null],
          ['sort', normalized.heatmapSortKey !== 'avg' ? normalized.heatmapSortKey : null],
          ['dir', normalized.heatmapSortDir !== 'desc' ? normalized.heatmapSortDir : null],
          ['teams', normalized.heatmapTeamSort !== 'alpha' ? normalized.heatmapTeamSort : null],
          ['colors', normalized.heatmapUseTeamColors !== '0' ? normalized.heatmapUseTeamColors : null],
          ['odds', normalized.heatmapVegasView !== 'spread' ? normalized.heatmapVegasView : null],
          ['role', normalized.heatmapReceiverRole !== 'all' ? normalized.heatmapReceiverRole : null],
        ])}`;
      }
      if (normalized.companionView === 'defenses') {
        const defaultDefenseStatByPosition = {
          ALL: 'total_yd',
          QB: 'pass_yd',
          RB: 'rush_att',
          WR: 'rec',
          TE: 'rec',
          K: 'fgm',
        };
        const defaultDefenseStat = defaultDefenseStatByPosition[normalized.defensePosition] ?? 'total_yd';
        return `${basePath}${buildQueryString([
          ['mode', normalized.defenseMode !== 'stats' ? normalized.defenseMode : null],
          ['pos', normalized.defensePosition !== 'ALL' ? normalized.defensePosition : null],
          ['stat', normalized.defenseStat !== defaultDefenseStat ? normalized.defenseStat : null],
          ['sort', normalized.defenseSort !== 'total' ? normalized.defenseSort : null],
          ['dir', normalized.defenseDir !== 'desc' ? normalized.defenseDir : null],
          ['q', normalized.defenseQuery],
          ['pin', normalized.defensePinnedTeams],
          ['fromGame', normalized.defenseReturnGameId],
          ['fromTeam', normalized.defenseReturnTeamId],
        ])}`;
      }
      return basePath;
    }
    case 'league':
      return `/league/${normalized.leagueView}`;
    case 'scout':
      return normalized.scoutView === 'prospects'
        ? '/scout'
        : `/scout/${normalized.scoutView}`;
    case 'draft':
      return `${normalized.draftView ? `/draft/${normalized.draftView}` : '/draft'}${buildQueryString([
        ['sleeperDraftId', normalized.sleeperDraftId],
      ])}`;
    case 'trade':
      return `/trade/${normalized.tradeView}${buildQueryString([
        ['player', normalized.tradePlayerId],
        ['side', normalized.tradeSide],
        ['partner', normalized.tradePartnerRosterId],
        ['other', normalized.tradeOtherPlayerId],
      ])}`;
    case 'predictions':
    default:
      if (normalized.predictionsTeamId) {
        return `/predictions/team/${encodeURIComponent(normalized.predictionsTeamId.toLowerCase())}`;
      }
      return normalized.seasonView === 'predictions'
        ? '/predictions'
        : `/predictions/${normalized.seasonView}`;
  }
}

export function isSameAppRoute(a, b) {
  const left = normalizeAppRoute(a);
  const right = normalizeAppRoute(b);

  return left.activeTab === right.activeTab
    && left.seasonView === right.seasonView
    && left.statisticsView === right.statisticsView
    && left.statisticsTeamId === right.statisticsTeamId
    && left.statisticsPlayerId === right.statisticsPlayerId
    && left.statisticsPlayerSlug === right.statisticsPlayerSlug
    && left.statisticsMode === right.statisticsMode
    && left.statisticsSeason === right.statisticsSeason
    && left.statisticsStandingsSeason === right.statisticsStandingsSeason
    && left.statisticsScoresSeason === right.statisticsScoresSeason
    && left.statisticsScoresPhase === right.statisticsScoresPhase
    && left.statisticsScoresWeek === right.statisticsScoresWeek
    && left.statisticsScoresGameId === right.statisticsScoresGameId
    && left.statisticsScoresSection === right.statisticsScoresSection
    && left.statisticsScoresPlayerGroup === right.statisticsScoresPlayerGroup
    && left.statisticsScoresPlayerId === right.statisticsScoresPlayerId
    && left.statisticsScoresAwayTeamId === right.statisticsScoresAwayTeamId
    && left.statisticsScoresHomeTeamId === right.statisticsScoresHomeTeamId
    && left.statisticsScheduleMode === right.statisticsScheduleMode
    && left.statisticsScheduleWeek === right.statisticsScheduleWeek
    && left.statisticsScheduleTeamId === right.statisticsScheduleTeamId
    && left.statisticsScheduleFilter === right.statisticsScheduleFilter
    && left.statisticsScheduleGameId === right.statisticsScheduleGameId
    && left.companionView === right.companionView
    && left.playoffLeagueId === right.playoffLeagueId
    && left.playoffLeagueView === right.playoffLeagueView
    && left.leagueView === right.leagueView
    && left.rankingsPosition === right.rankingsPosition
    && left.rankingsRosterId === right.rankingsRosterId
    && left.rankingsQuery === right.rankingsQuery
    && left.rankingsNflTeams === right.rankingsNflTeams
    && left.rankingsSort === right.rankingsSort
    && left.rankingsSortDir === right.rankingsSortDir
    && left.rankingsValueMode === right.rankingsValueMode
    && left.rankingsRankScope === right.rankingsRankScope
    && left.rankingsUnrosteredOnly === right.rankingsUnrosteredOnly
    && left.matchupWeek === right.matchupWeek
    && left.matchupPlayerId === right.matchupPlayerId
    && left.matchupRosterId === right.matchupRosterId
    && left.injuriesPlayerId === right.injuriesPlayerId
    && left.scheduleMode === right.scheduleMode
    && left.scheduleWeek === right.scheduleWeek
    && left.scheduleRosterId === right.scheduleRosterId
    && left.leagueSubview === right.leagueSubview
    && left.leagueRosterId === right.leagueRosterId
    && left.heatmapViewMode === right.heatmapViewMode
    && left.heatmapFutureOpponents === right.heatmapFutureOpponents
    && left.heatmapPosition === right.heatmapPosition
    && left.heatmapDefensePosition === right.heatmapDefensePosition
    && left.heatmapStatMode === right.heatmapStatMode
    && left.heatmapDefenseStatMode === right.heatmapDefenseStatMode
    && left.heatmapScope === right.heatmapScope
    && left.heatmapLocation === right.heatmapLocation
    && left.heatmapSortKey === right.heatmapSortKey
    && left.heatmapSortDir === right.heatmapSortDir
    && left.heatmapTeamSort === right.heatmapTeamSort
    && left.heatmapUseTeamColors === right.heatmapUseTeamColors
    && left.heatmapVegasView === right.heatmapVegasView
    && left.heatmapReceiverRole === right.heatmapReceiverRole
    && left.defenseMode === right.defenseMode
    && left.defensePosition === right.defensePosition
    && left.defenseStat === right.defenseStat
    && left.defenseSort === right.defenseSort
    && left.defenseDir === right.defenseDir
    && left.defenseQuery === right.defenseQuery
    && left.defensePinnedTeams === right.defensePinnedTeams
    && left.defenseReturnGameId === right.defenseReturnGameId
    && left.defenseReturnTeamId === right.defenseReturnTeamId
    && left.tradeView === right.tradeView
    && left.tradePlayerId === right.tradePlayerId
    && left.tradeSide === right.tradeSide
    && left.tradePartnerRosterId === right.tradePartnerRosterId
    && left.tradeOtherPlayerId === right.tradeOtherPlayerId
    && left.scoutView === right.scoutView
    && left.draftView === right.draftView
    && left.sleeperDraftId === right.sleeperDraftId
    && left.predictionsTeamId === right.predictionsTeamId;
}
