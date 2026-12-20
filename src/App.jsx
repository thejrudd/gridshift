import FantasyTabPanel from './components/companion/FantasyTabPanel.jsx';
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useState, useRef, useTransition } from 'react';
import { loadScheduleData } from './utils/scheduleParser';
import PublishedScheduleProvider from './context/PublishedScheduleProvider.jsx';
import { usePublishedSchedule } from './context/PublishedScheduleContext.js';
import { usePredictions } from './context/PredictionContext';
import { PredictionProvider } from './context/PredictionContext.jsx';
import { useTheme } from './context/ThemeContext';
import { exportAsJSON, importFromJSON } from './utils/exportImport';
import {
  buildCanonicalGamePicks,
  createScheduleFingerprint,
  getCanonicalScheduleGameIds,
  materializePredictionsFromSnapshot,
  validatePlayoffPicks,
  validatePredictionCompletion,
  validatePredictionSnapshot,
} from './utils/predictionSnapshot';
import { decodePredictionShareUrl } from './utils/predictionShareCodec';
import { getPredictionProgressSummary } from './utils/predictionProgress.js';
import {
  buildCompletedGameResults,
  buildCompletedRecordBoundsByTeam,
  clampRecordToCompletedResults,
} from './utils/predictionCompletedResults.js';
import { usePWAInstall } from './hooks/usePWAInstall';
import useBodyScrollLock from './hooks/useBodyScrollLock';
import useServiceWorkerUpdate from './hooks/useServiceWorkerUpdate';
import useWhatsNew from './hooks/useWhatsNew';
import useOnboardingTour from './hooks/useOnboardingTour';
import useDraftSync from './hooks/useDraftSync.js';
import useTradeProposals from './hooks/useTradeProposals.js';
import useSeasonScheduleResults from './hooks/useSeasonScheduleResults.js';
import { ONBOARDING_PREVIEW_TOUR, ONBOARDING_TOUR } from './data/onboardingTour';
import { ONBOARDING_PHASE } from './utils/onboardingTour';
import UpdateBanner from './components/UpdateBanner';
import NavBar from './components/NavBar';
import useGlobalSearch from './hooks/useGlobalSearch';
import { resolveResultRoute } from './utils/globalSearch/resolveRoute';
import { CURRENT_RELEASE_URL } from './utils/appLinks';
import { buildFantasyOwnership } from './utils/fantasyOwnership';
import BottomTabBar from './components/BottomTabBar';
import SeasonSubNav from './components/SeasonSubNav';
import StatisticsSubNav from './components/StatisticsSubNav';
import CompanionSubNav from './components/CompanionSubNav';
import LeagueSubNav from './components/LeagueSubNav';
import TradeSubNav from './components/TradeSubNav';
import ScoutSubNav from './components/ScoutSubNav';
import DraftSubNav from './components/DraftSubNav';
import ActionSheet from './components/ActionSheet';
import Sidebar from './components/Sidebar';
import PushContextSync from './components/PushContextSync';
import usePushNotifications, { PUSH_PHASE } from './hooks/usePushNotifications';
import { FantasyProvider, useFantasyLeague, useFantasyStats } from './context/SleeperContext';
import { DraftSyncProvider } from './context/DraftSyncContext.jsx';
import { getDraft, getLeagueDrafts } from './api/sleeperApi';
import { getSharedTradeProposal } from './api/tradeProposalApi.js';
import {
  getDraftResultsPresentation,
  getDraftTourContext,
  getSleeperDraftStatus,
  isDraftLeagueSelectionReady,
  isSleeperDraftLive,
  isSleeperDraftMock,
  isSleeperDraftPollable,
  resolveLeagueDraftId,
  shouldShowSleeperDraftGlobalNotice,
} from './utils/draftAssistant/draftStatus';
import {
  buildAppPath,
  getDefaultRouteForTab,
  isSameAppRoute,
  normalizeAppRoute,
  parseAppRoute,
  slugifyRouteSegment,
} from './utils/appRoutes';
import {
  buildStatisticsPlayerMeta,
  resolveStatisticsPlayerMetaFromSleeperId,
  STATISTICS_MODES,
} from './utils/playerDrilldown';
import { hasTradeProposalAssets } from './utils/tradeProposal.js';
import { rememberPlayerDashboardTab } from './utils/playerSeason/dashboardTabMemory.js';
import { isTradeAvailableForSeason } from './utils/seasonAvailability.js';
import { debugCompanionLog, debugCompanionTimeAsync } from './utils/companionPerfDebug';
import {
  applyPageShareMetadata,
  getPageShareMetadata,
} from './utils/pageShare.js';
import ScoringOverrideBanner from './components/companion/ScoringOverrideBanner';
import Spinner from './components/ui/Spinner';
import SectionSkeleton from './components/ui/SectionSkeleton';
import SeasonChip from './components/ui/SeasonChip';
import SeasonHintBanner from './components/ui/SeasonHintBanner';
import DraftSyncModal from './components/DraftSyncModal.jsx';

const ExportPreview = lazy(() => import('./components/ExportPreview'));
const PredictionsRedesign = lazy(() => import('./components/predictions/PredictionsRedesign'));
const Guide = lazy(() => import('./components/Guide'));
const WhatsNewModal = lazy(() => import('./components/WhatsNewModal'));
const GlobalSearchPalette = lazy(() => import('./components/search/GlobalSearchPalette'));
const OnboardingWelcomeModal = lazy(() => import('./components/OnboardingWelcomeModal'));
const TourOverlay = lazy(() => import('./components/tour/TourOverlay'));
const OnboardingConnectModal = lazy(() => import('./components/OnboardingConnectModal'));
const TourFantasyPreview = lazy(() => import('./components/tour/TourFantasyPreview'));
const PlayerBrowser = lazy(() => import('./components/PlayerBrowser'));
const StatisticsSchedule = lazy(() => import('./components/StatisticsSchedule'));
const StatisticsScores = lazy(() => import('./components/statistics/scores/StatisticsScores'));
const StatisticsStandings = lazy(() => import('./components/StatisticsStandings'));
const StatisticsPlayoffPicture = lazy(() => import('./components/StatisticsPlayoffPicture'));
const FavoriteTeamPicker = lazy(() => import('./components/FavoriteTeamPicker'));
const DisplaySettingsModal = lazy(() => import('./components/DisplaySettingsModal'));
const LegalModal = lazy(() => import('./components/LegalModal'));
const NotificationsModal = lazy(() => import('./components/NotificationsModal'));
const CompanionConnect = lazy(() => import('./components/companion/CompanionConnect'));
import { LIVE_SANDBOX_ENABLED } from './dev/liveSandbox';
const CompanionRankings = lazy(() => import('./components/companion/CompanionRankings'));
const CompanionScoring = lazy(() => import('./components/companion/CompanionScoring'));
const CompanionLeague = lazy(() => import('./components/companion/CompanionLeague'));
const CompanionStandings = lazy(() => import('./components/companion/CompanionStandings'));
const CompanionHistory = lazy(() => import('./components/companion/CompanionHistory'));
const CompanionActivity = lazy(() => import('./components/companion/CompanionActivity'));
let companionMatchupChunkPromise = null;
const loadCompanionMatchupChunk = () => {
  if (!companionMatchupChunkPromise) {
    companionMatchupChunkPromise = debugCompanionTimeAsync(
      'CompanionMatchup chunk import',
      () => import('./components/companion/CompanionMatchup'),
    );
  }
  return companionMatchupChunkPromise;
};
const CompanionMatchup = lazy(loadCompanionMatchupChunk);
const CompanionHeatmap = lazy(() => import('./components/companion/CompanionHeatmap'));
const CompanionDefense = lazy(() => import('./components/companion/CompanionDefense'));
const CompanionInjuries = lazy(() => import('./components/companion/CompanionInjuries'));
const CompanionSchedule = lazy(() => import('./components/companion/CompanionSchedule'));
const GameWeekExportModal = lazy(() => import('./components/companion/GameWeekExportModal.jsx'));
const CompanionTrade = lazy(() => import('./components/companion/CompanionTrade'));
const TradeHistory = lazy(() => import('./components/companion/TradeHistory'));
const TradeInbox = lazy(() => import('./components/companion/TradeInbox.jsx'));
const TradeShareLanding = lazy(() => import('./components/companion/TradeShareLanding.jsx'));
const ScoutTab = lazy(() => import('./components/scout/ScoutTab'));
const DraftAssistant = lazy(() => import('./components/draft/DraftAssistant'));
const DRAFT_NAV_POLL_MS = 15_000;
const LEAGUE_DEPENDENT_TABS = ['fantasy', 'league', 'trade', 'draft'];
const DRAFT_ACTIVITY_NOTICE_TABS = new Set(['predictions', 'statistics', 'fantasy', 'league', 'trade', 'scout']);
const DEV_DRAFT_OVERRIDE_PARAM_KEYS = ['sleeperDraftId', 'draftId'];

function extractSleeperDraftId(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const numericId = raw.match(/\d{10,}/)?.[0];
  return numericId ?? raw;
}

function getDevSleeperDraftIdOverride(sleeperDraftId = '') {
  if (!import.meta.env.DEV) return extractSleeperDraftId(sleeperDraftId);

  const explicitDraftId = extractSleeperDraftId(sleeperDraftId);
  if (explicitDraftId) return explicitDraftId;

  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    for (const key of DEV_DRAFT_OVERRIDE_PARAM_KEYS) {
      const value = extractSleeperDraftId(params.get(key));
      if (value) return value;
    }
  }

  return extractSleeperDraftId(import.meta.env.VITE_SLEEPER_DRAFT_ID_OVERRIDE);
}

function SectionLoading({ label = 'Loading section' }) {
  return <SectionSkeleton label={label} />;
}

function ModalLoading({ label = 'Loading' }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.5)' }}
    >
      <div
        className="w-full max-w-md rounded-2xl px-5 py-4"
        style={{
          background: 'var(--color-bg-secondary)',
          border: '1px solid var(--color-separator)',
          boxShadow: '0 12px 40px rgba(0,0,0,0.12), 0 4px 12px rgba(0,0,0,0.06)',
        }}
      >
        <div className="flex items-center gap-3">
          <Spinner size="sm" />
          <span className="text-sm" style={{ color: 'var(--color-label-secondary)' }}>{label}...</span>
        </div>
      </div>
    </div>
  );
}

function PredictionSyncNotice({ status, conflict, onResolve }) {
  // Normal local-first saves are intentionally silent. The pick interaction is
  // the primary feedback; this strip is reserved for states that need action.
  if (status === 'local-only' || status === 'synced' || status === 'syncing') return null;
  const label = {
    syncing: 'Saving picks across your paired devices…',
    offline: 'Offline — your picks are saved on this device.',
    'waiting-for-primary': 'Waiting for the first forecast from your other device.',
    'pairing-required': 'Pair this device in Draft Sync to sync predictions.',
    'update-required': 'Update GridShift to sync this prediction set.',
    conflict: 'Predictions changed on another device.',
  }[status] ?? 'Prediction sync is temporarily unavailable.';
  return (
    <div className="page-frame-data mb-3 px-1">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs" style={{ background: 'var(--color-fill-tertiary)', border: '1px solid var(--color-separator)', color: 'var(--color-label-secondary)' }}>
        <span>{label}</span>
        {status === 'conflict' && conflict && (
          <span className="flex items-center gap-2">
            <button type="button" className="font-bold" style={{ color: 'var(--color-accent)' }} onClick={() => onResolve('server')}>Use other device</button>
            <button type="button" className="font-bold" style={{ color: 'var(--color-accent)' }} onClick={() => onResolve('local')}>Keep this device</button>
          </span>
        )}
      </div>
    </div>
  );
}

function RouteLoadingOverlay({ label = 'Opening player' }) {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center px-4"
      style={{
        background: 'var(--color-bg)',
        backgroundColor: 'color-mix(in srgb, var(--color-bg) 84%, transparent)',
        backdropFilter: 'blur(6px)',
      }}
      role="status"
      aria-live="polite"
    >
      <div
        className="flex w-full max-w-md items-center gap-3 rounded-lg px-4 py-3"
        style={{
          background: 'var(--color-bg-secondary)',
          border: '1px solid var(--color-separator)',
          boxShadow: '0 18px 52px rgba(0,0,0,0.22)',
          color: 'var(--color-label-secondary)',
        }}
      >
        <Spinner size="md" />
        <span className="min-w-0 truncate text-sm font-semibold">{label}...</span>
      </div>
    </div>
  );
}

function DraftActivityMiniBanner({ draft, leagueName, leagueId, onOpenDraft }) {
  const paused = getSleeperDraftStatus(draft) === 'paused';
  const draftKind = isSleeperDraftMock(draft, leagueId) ? 'Mock draft' : 'Draft';
  const title = `${draftKind} ${paused ? 'paused' : 'live'}`;
  const context = paused
    ? `${leagueName ?? 'Sleeper'} draft is paused.`
    : `${leagueName ?? 'Sleeper'} draft is in progress.`;

  return (
    <div className={`draft-activity-mini-banner${paused ? ' is-paused' : ' is-live'}`} role="status" aria-live="polite">
      <div className="draft-activity-mini-banner__copy">
        <span className="draft-activity-mini-banner__dot" aria-hidden="true" />
        <strong>{title}</strong>
        <span>{context}</span>
      </div>
      <button type="button" className="draft-activity-mini-banner__action" onClick={onOpenDraft}>
        Open Draft
      </button>
    </div>
  );
}

function LeagueContextHeader({
  league,
  season,
  changeSeason,
  seasonOptions,
  seasonSwitching,
  onSwitchLeague,
  className,
}) {
  const hasLeagueContext = Boolean(league);
  const years = seasonOptions?.length ? seasonOptions : [String(league?.season ?? season)];

  return (
    <div className={className ?? 'flex items-center gap-2 mt-3 mb-3 px-4'}>
      {hasLeagueContext && <div className="flex-1 min-w-0">
        <span className="text-xs font-semibold truncate" style={{ color: 'var(--color-label-secondary)' }}>
          {league?.name ?? 'League'}
        </span>
      </div>}
      {hasLeagueContext && years.length > 1 && (
        <div className="flex gap-1 shrink-0">
          {years.map(s => {
            const isActive = season === s;
            const isPending = seasonSwitching === s;
            return (
              <button
                key={s}
                type="button"
                onClick={() => changeSeason(s)}
                disabled={seasonSwitching != null}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold transition-colors"
                style={{
                  background: isActive || isPending ? 'var(--color-signature)' : 'var(--color-fill)',
                  color: isActive || isPending ? 'var(--color-signature-fg)' : 'var(--color-label-tertiary)',
                  opacity: seasonSwitching != null && !isPending ? 0.5 : 1,
                }}
              >
                {isPending && <Spinner size="sm" style={{ color: 'var(--color-signature-fg)' }} />}
                {s}
              </button>
            );
          })}
        </div>
      )}
      <button
        type="button"
        onClick={onSwitchLeague}
        className="inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 px-2.5 py-1 rounded-lg"
        style={{
          background: 'var(--color-fill)',
          color: 'var(--color-label-secondary)',
          border: '1px solid var(--color-separator)',
        }}
        aria-label={hasLeagueContext ? 'Switch league' : 'Connect league'}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 7h11l-3-3" />
          <path d="M17 17H6l3 3" />
          <path d="M18 7l-3 3" />
          <path d="M6 17l3-3" />
        </svg>
        {hasLeagueContext ? 'Switch' : 'Connect League'}
      </button>
    </div>
  );
}

function getScheduleTeamId(value) {
  if (typeof value === 'string') return value.toUpperCase();
  return value?.id ? String(value.id).toUpperCase() : null;
}

function getScheduleGameTeamId(game, side) {
  if (side === 'away') {
    return getScheduleTeamId(game?.awayTeam)
      ?? getScheduleTeamId(game?.away)
      ?? getScheduleTeamId(game?.awayTeamId)
      ?? getScheduleTeamId(game?.awayId);
  }
  return getScheduleTeamId(game?.homeTeam)
    ?? getScheduleTeamId(game?.home)
    ?? getScheduleTeamId(game?.homeTeamId)
    ?? getScheduleTeamId(game?.homeId);
}

function buildPredictionScheduleModel(seasonSchedule, teams = []) {
  const teamSchedules = new Map(teams.map((team) => [team.id, []]));
  const hasScheduleGames = seasonSchedule?.metadata?.hasSchedule || seasonSchedule?.games?.length > 0;

  if (!hasScheduleGames) {
    return {
      schedule: seasonSchedule,
      teams,
      hasScheduleGames: false,
    };
  }

  const weeks = (seasonSchedule?.weeks ?? []).map((week) => ({
    ...week,
    games: (week.games ?? []).map((game, index) => {
      const awayTeam = getScheduleGameTeamId(game, 'away');
      const homeTeam = getScheduleGameTeamId(game, 'home');
      const awaySchedule = teamSchedules.get(awayTeam) ?? [];
      const homeSchedule = teamSchedules.get(homeTeam) ?? [];
      const awayGameIndex = awaySchedule.length;
      const homeGameIndex = homeSchedule.length;
      const id = game.id ?? `${seasonSchedule.season ?? 2026}-W${String(week.week).padStart(2, '0')}-${awayTeam}-${homeTeam}-${index + 1}`;
      const normalizedGame = {
        ...game,
        id,
        week: week.week,
        awayTeam,
        homeTeam,
        awayGameIndex,
        homeGameIndex,
      };

      if (awayTeam) {
        awaySchedule.push({
          id,
          week: week.week,
          opponentId: homeTeam,
          awayTeam,
          homeTeam,
          gameIndex: awayGameIndex,
        });
        teamSchedules.set(awayTeam, awaySchedule);
      }

      if (homeTeam) {
        homeSchedule.push({
          id,
          week: week.week,
          opponentId: awayTeam,
          awayTeam,
          homeTeam,
          gameIndex: homeGameIndex,
        });
        teamSchedules.set(homeTeam, homeSchedule);
      }

      return normalizedGame;
    }),
  }));

  const predictionTeams = teams.map((team) => {
    const schedule = teamSchedules.get(team.id) ?? [];
    if (!schedule.length) return team;
    return {
      ...team,
      schedule,
      opponents: schedule.map((entry) => entry.opponentId),
    };
  });

  return {
    schedule: { ...seasonSchedule, weeks, games: weeks.flatMap((week) => week.games) },
    teams: predictionTeams,
    hasScheduleGames: true,
  };
}

function getPredictionGameWinner(game, predictions) {
  const awayTeam = getScheduleGameTeamId(game, 'away');
  const homeTeam = getScheduleGameTeamId(game, 'home');
  const awayResult = predictions?.[awayTeam]?.gameResults?.[game.awayGameIndex];
  const homeResult = predictions?.[homeTeam]?.gameResults?.[game.homeGameIndex];

  if (awayResult === 'W' || homeResult === 'L') return awayTeam;
  if (awayResult === 'L' || homeResult === 'W') return homeTeam;
  if (awayResult === 'T' || homeResult === 'T') return 'T';
  return null;
}

function buildPredictionPickMap(weeks = [], predictions = {}) {
  return weeks.reduce((acc, week) => {
    for (const game of week.games ?? []) {
      const winner = getPredictionGameWinner(game, predictions);
      if (winner) acc[game.id] = winner;
    }
    return acc;
  }, {});
}

function prunePlayoffPicksAfterChange(previous, matchupId) {
  const next = { ...previous };
  const conference = matchupId.startsWith('AFC-') ? 'AFC' : matchupId.startsWith('NFC-') ? 'NFC' : null;
  if (matchupId === 'super-bowl') return next;

  if (conference && matchupId.includes('-wc-')) {
    delete next[`${conference}-div-1`];
    delete next[`${conference}-div-2`];
    delete next[`${conference}-championship`];
    delete next['super-bowl'];
    return next;
  }

  if (conference && matchupId.includes('-div-')) {
    delete next[`${conference}-championship`];
    delete next['super-bowl'];
    return next;
  }

  if (conference && matchupId.endsWith('-championship')) {
    delete next['super-bowl'];
  }

  return next;
}

function AppInner() {
  const [scheduleData, setScheduleData] = useState(null);
  const seasonSchedule = usePublishedSchedule();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [appRoute, setAppRoute] = useState(() => parseAppRoute(window.location.pathname, window.location.search));
  const rankingsFilterSnapshotRef = useRef(
    normalizeAppRoute({ ...appRoute, activeTab: 'fantasy', companionView: 'rankings' }),
  );
  const [statsNavBack, setStatsNavBack] = useState(null); // { label, onBack } | null — contextual back from external nav
  const [statsDrilldownPending, setStatsDrilldownPending] = useState(null);
  const draftPlayerOpenTokenRef = useRef(0);
  const [tradeAnalyticsPrewarmRequested, setTradeAnalyticsPrewarmRequested] = useState(false);
  const [, startRouteTransition] = useTransition();

  const {
    hasLeague,
    selectedLeagueId,
    season,
    changeSeason,
    seasonSwitching,
    league,
    linkedLeagueHistory,
    linkedLeagueSeasonOptions,
    scoringOverridePaused,
    activeScoringSettings,
    sleeperUser,
    rosters,
    leagueUsers,
    getUserDisplayName,
    myRoster,
    currentFantasyWeek,
  } = useFantasyLeague();
  const rankingsFilterContextKey = hasLeague && selectedLeagueId && league && !seasonSwitching
    ? `${selectedLeagueId}:${season ?? ''}`
    : null;
  const rankingsFilterIdentityRef = useRef({
    key: rankingsFilterContextKey,
    initialized: Boolean(rankingsFilterContextKey),
  });
  const {
    statsLoading,
    seasonStats,
    weeklyStats,
    players: sleeperPlayers,
    espnIdOverrides,
  } = useFantasyStats();

  // Global search. The index is built lazily on first open and never triggers a
  // fetch of its own — see useGlobalSearch.
  const searchLeague = useMemo(
    () => (hasLeague ? { rosters, leagueUsers, getUserDisplayName } : null),
    [hasLeague, rosters, leagueUsers, getUserDisplayName],
  );
  const {
    open: searchOpen,
    openSearch,
    closeSearch,
    index: searchIndex,
    status: searchStatus,
    recents: searchRecents,
    recordSearch,
    clearRecents: clearSearchRecents,
  } = useGlobalSearch({ league: searchLeague, sleeperPlayers, espnIdOverrides, seasonSchedule });
  const [searchNotice, setSearchNotice] = useState(null);
  const [searchResolvingId, setSearchResolvingId] = useState(null);

  // Who rosters whom, built once per league rather than scanned per keystroke.
  // With no league this is an empty map, and the palette then says nothing about
  // ownership rather than calling everyone a free agent.
  const searchFantasyOwnership = useMemo(() => (
    hasLeague
      ? buildFantasyOwnership({
        rosters,
        leagueUsers,
        getUserDisplayName,
        myRosterId: myRoster()?.roster_id ?? null,
      })
      : null
  ), [getUserDisplayName, hasLeague, leagueUsers, myRoster, rosters]);

  const currentLeagueSeason = [...linkedLeagueSeasonOptions]
    .map((value) => String(value))
    .sort((left, right) => Number(right) - Number(left))[0] ?? String(season);
  const tradeDisabledForPlatform = false;
  const tradeSeasonUnavailable = hasLeague && !isTradeAvailableForSeason(season, currentLeagueSeason);
  const tradeNavDisabled = tradeDisabledForPlatform;
  const tradeDisabled = tradeDisabledForPlatform || tradeSeasonUnavailable;
  const tradeDisabledTitle = tradeSeasonUnavailable
    ? `Trade is only available for the current ${currentLeagueSeason} league season.`
    : undefined;
  const tradeProposalActions = useTradeProposals({ enabled: !tradeDisabled });

  const {
    getPredictionCount,
    getGamePredictionCounts,
    resetAllPredictions,
    predictions,
    predictionSeason,
    playoffPicks,
    setPlayoffPicks,
    importPredictions,
    predictionImportBackup,
    restorePredictionImportBackup,
    generateRandomPredictions,
    setManualTeamRecord,
    setTeamGameResults,
    setPredictionSyncActive,
    setPredictionSyncScheduleFingerprint,
    predictionSyncStatus,
    predictionSyncConflict,
    resolvePredictionSyncConflict,
  } = usePredictions();
  const { darkMode, toggleDarkMode, favoriteTeam } = useTheme();
  const { enabled: draftSyncEnabled } = useDraftSync();
  const fileInputRef = useRef(null);
  const contentAreaRef = useRef(null);
  const pendingContentScrollTopRef = useRef(null);
  const onboardingRestoreSidebarRef = useRef(false);
  const latestAppRouteRef = useRef(appRoute);
  const heatmapRouteUpdateTimerRef = useRef(null);
  const pendingHeatmapRoutePatchRef = useRef(null);

  const [contentScrolled, setContentScrolled] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('sidebarCollapsed') === 'true'; } catch { return false; }
  });
  const toggleSidebarCollapsed = () => setSidebarCollapsed(prev => {
    const next = !prev;
    try { localStorage.setItem('sidebarCollapsed', String(next)); } catch { /* ignore */ }
    return next;
  });
  const [exportPreviewOpen, setExportPreviewOpen] = useState(false);
  const [predictionNavigationNotice, setPredictionNavigationNotice] = useState('');
  const [sharedPredictionEnvelope, setSharedPredictionEnvelope] = useState(null);
  const [sharedPredictionError, setSharedPredictionError] = useState('');
  const [sharedTradeData, setSharedTradeData] = useState(null);
  const [sharedTradeLoading, setSharedTradeLoading] = useState(false);
  const [sharedTradeError, setSharedTradeError] = useState('');
  const [sharedTradeClaimLoading, setSharedTradeClaimLoading] = useState(false);
  const [pendingTradeProposal, setPendingTradeProposal] = useState(null);
  const [tradeCounterProposalId, setTradeCounterProposalId] = useState(null);
  const [tradeCounterLoading, setTradeCounterLoading] = useState(false);
  const [tradeCounterError, setTradeCounterError] = useState('');
  const [pendingPredictionShare, setPendingPredictionShare] = useState(
    typeof window !== 'undefined' && /^#gs\d+\./.test(window.location.hash) ? window.location.hash : '',
  );
  const [actionSheetOpen, setActionSheetOpen] = useState(false);
  const [gameWeekExportOpen, setGameWeekExportOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [displaySettingsOpen, setDisplaySettingsOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const { phase: pushPhase } = usePushNotifications();
  // Push is offered only where the server supports it (docs/Push Notifications.md).
  const pushOffered = pushPhase !== PUSH_PHASE.HIDDEN && pushPhase !== PUSH_PHASE.CHECKING;
  const [tourActive, setTourActive] = useState(false);
  const [tourDemoMode, setTourDemoMode] = useState(null);
  const { needRefresh, applyUpdate } = useServiceWorkerUpdate();
  const {
    pending: whatsNewPending,
    tourEntries: whatsNewPendingTour,
    tier: whatsNewTier,
    baselineVersion: whatsNewBaseline,
    markSeen: markWhatsNewSeen,
    isFirstRun,
  } = useWhatsNew({ enabled: hasLeague });
  const {
    phase: onboardingPhase, begin: beginOnboarding, startManual: startManualOnboarding, complete: completeOnboarding,
    finishPreview: finishPreviewOnboarding,
  } = useOnboardingTour({ isFirstRun, hasLeague });
  const filterWhatsNewByCapability = useCallback((list) => list
    .map((entry) => ({
      ...entry,
      features: entry.features.filter((feature) => (
        feature.requiresCapability !== 'draftSync' || draftSyncEnabled
      )),
    }))
    .filter((entry) => entry.features.length > 0), [draftSyncEnabled]);
  const whatsNewEntries = useMemo(
    () => filterWhatsNewByCapability(whatsNewPending),
    [filterWhatsNewByCapability, whatsNewPending],
  );
  const whatsNewTourEntries = useMemo(
    () => filterWhatsNewByCapability(whatsNewPendingTour),
    [filterWhatsNewByCapability, whatsNewPendingTour],
  );
  const [teamPickerOpen, setTeamPickerOpen] = useState(false);
  const [draftSyncOpen, setDraftSyncOpen] = useState(false);
  const [leagueSwitcherOpen, setLeagueSwitcherOpen] = useState(false);
  const [draftNavState, setDraftNavState] = useState({
    loading: false,
    draft: null,
    error: '',
    leagueId: null,
    season: null,
    overrideId: '',
  });
  useBodyScrollLock(leagueSwitcherOpen);

  useEffect(() => {
    if (!leagueSwitcherOpen) return undefined;
    const handleLeagueSwitcherKeyDown = (event) => {
      if (event.key === 'Escape') setLeagueSwitcherOpen(false);
    };
    window.addEventListener('keydown', handleLeagueSwitcherKeyDown);
    return () => window.removeEventListener('keydown', handleLeagueSwitcherKeyDown);
  }, [leagueSwitcherOpen]);

  // An available update takes precedence over What's New. The tour should
  // describe the version the user has just installed, not the waiting build.
  useEffect(() => {
    if (needRefresh && tourActive) {
      setTourActive(false);
      setTourDemoMode(null);
    }
  }, [needRefresh, tourActive]);

  const preserveContentScrollDuringUpdate = useCallback((update) => {
    pendingContentScrollTopRef.current = contentAreaRef.current?.scrollTop ?? null;
    update();
  }, []);

  useLayoutEffect(() => {
    const scrollTop = pendingContentScrollTopRef.current;
    if (scrollTop == null) return;
    pendingContentScrollTopRef.current = null;

    const contentArea = contentAreaRef.current;
    if (!contentArea) return;
    const maxScrollTop = Math.max(0, contentArea.scrollHeight - contentArea.clientHeight);
    contentArea.scrollTop = Math.min(scrollTop, maxScrollTop);
  }, [scoringOverridePaused]);

  const [predictionPickMode, setPredictionPickMode] = useState('record');

  const { isInstallable, isInstalled, triggerInstall } = usePWAInstall();

  const activeTab = appRoute.activeTab;
  const seasonView = appRoute.seasonView;
  const statisticsView = appRoute.statisticsView;
  const statisticsTeamId = appRoute.statisticsTeamId;
  const statisticsPlayerId = appRoute.statisticsPlayerId;
  const statisticsMode = appRoute.statisticsMode ?? STATISTICS_MODES.GAME;
  const statisticsSeason = appRoute.statisticsSeason;
  const statisticsStandingsSeason = appRoute.statisticsStandingsSeason;
  const statisticsScoresSeason = appRoute.statisticsScoresSeason;
  const statisticsScoresPhase = appRoute.statisticsScoresPhase;
  const statisticsScoresWeek = appRoute.statisticsScoresWeek;
  const statisticsScoresGameId = appRoute.statisticsScoresGameId;
  const statisticsScoresSection = appRoute.statisticsScoresSection;
  const statisticsScoresPlayerGroup = appRoute.statisticsScoresPlayerGroup;
  const statisticsScoresPlayerId = appRoute.statisticsScoresPlayerId;
  const statisticsScoresAwayTeamId = appRoute.statisticsScoresAwayTeamId;
  const statisticsScoresHomeTeamId = appRoute.statisticsScoresHomeTeamId;
  const statisticsScheduleMode = appRoute.statisticsScheduleMode;
  const statisticsScheduleWeek = appRoute.statisticsScheduleWeek;
  const statisticsScheduleTeamId = appRoute.statisticsScheduleTeamId;
  const statisticsScheduleFilter = appRoute.statisticsScheduleFilter;
  const predictionsTeamId = appRoute.predictionsTeamId;
  const companionView = appRoute.companionView;
  const fantasyPanelScope = `${selectedLeagueId ?? ''}:${season ?? ''}`;
  const fantasyViewSnapshotsRef = useRef({ scope: fantasyPanelScope, routes: {} });
  useLayoutEffect(() => {
    if (fantasyViewSnapshotsRef.current.scope !== fantasyPanelScope) {
      fantasyViewSnapshotsRef.current = { scope: fantasyPanelScope, routes: {} };
    }
    if (activeTab === 'fantasy') fantasyViewSnapshotsRef.current.routes[companionView] = appRoute;
  }, [activeTab, appRoute, companionView, fantasyPanelScope]);

  // Warm the route chunk while the Fantasy shell is idle. This removes the
  // lazy-import wait before MatchupSkeleton can paint without eagerly running
  // the Matchups data pipeline for users who never open the tab.
  useEffect(() => {
    if (activeTab !== 'fantasy' || !hasLeague || typeof window === 'undefined') return undefined;

    let cancelled = false;
    let idleId = null;
    let timeoutId = null;
    const prefetch = () => {
      if (!cancelled) void loadCompanionMatchupChunk().catch(() => {});
    };

    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(prefetch, { timeout: 1200 });
    } else {
      timeoutId = window.setTimeout(prefetch, 250);
    }

    return () => {
      cancelled = true;
      if (idleId != null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId != null) window.clearTimeout(timeoutId);
    };
  }, [activeTab, hasLeague]);


  // The live-replay dev sandbox supplies its own fixture league to Fantasy
  // Matchups, so it renders without a connected one. Dev-only; compiled out of
  // production builds.
  const liveSandboxRoute = LIVE_SANDBOX_ENABLED
    && activeTab === 'fantasy'
    && companionView === 'matchups';

  const leagueView = appRoute.leagueView;
  const tradeView = appRoute.tradeView;
  const tradeShareToken = appRoute.tradeShareToken;
  const scoutView = appRoute.scoutView;
  const leagueDisabledForPlatform = false;
  // Without a league, nav hides the league-dependent tabs, including the open one:
  // a league tab shows only the connect page then, with no section selected.
  // The league-less app tour shows those tabs on sample data instead.
  const tourPreviewActive = !hasLeague && onboardingPhase === ONBOARDING_PHASE.tour;
  const leagueDependentHiddenTabs = useMemo(
    () => (hasLeague || tourPreviewActive ? [] : LEAGUE_DEPENDENT_TABS),
    [hasLeague, tourPreviewActive],
  );
  const draftView = appRoute.draftView;
  const draftSleeperDraftId = appRoute.sleeperDraftId;
  const draftStatusOverrideId = getDevSleeperDraftIdOverride(draftSleeperDraftId);
  const draftNavMatchesSelection = draftNavState.leagueId === selectedLeagueId
    && draftNavState.season === season
    && draftNavState.overrideId === draftStatusOverrideId;
  const selectedDraft = draftNavMatchesSelection ? draftNavState.draft : null;
  const draftResultsPresentation = getDraftResultsPresentation(selectedDraft);
  const draftTourContext = getDraftTourContext({
    selectedSeason: season,
    currentSeason: currentLeagueSeason,
    draft: selectedDraft,
  });
  const draftLeagueSelectionReady = isDraftLeagueSelectionReady({
    season,
    league,
    seasonSwitching,
  });
  const activeDraftNoticeDraft = draftNavMatchesSelection ? draftNavState.draft : null;
  const activeDraftNoticeDraftId = activeDraftNoticeDraft?.draft_id == null
    ? draftStatusOverrideId
    : String(activeDraftNoticeDraft.draft_id);
  const showDraftActivityNotice = Boolean(
    DRAFT_ACTIVITY_NOTICE_TABS.has(activeTab)
    && activeTab !== 'draft'
    && shouldShowSleeperDraftGlobalNotice({
      draft: activeDraftNoticeDraft,
      userId: sleeperUser?.user_id,
      leagueId: selectedLeagueId,
    }),
  );

  useEffect(() => {
    latestAppRouteRef.current = appRoute;
  }, [appRoute]);

  useEffect(() => {
    if (!tradeShareToken) {
      setSharedTradeData(null);
      setSharedTradeError('');
      setSharedTradeLoading(false);
      return undefined;
    }
    let cancelled = false;
    setSharedTradeLoading(true);
    setSharedTradeError('');
    getSharedTradeProposal(tradeShareToken)
      .then((response) => {
        if (!cancelled) setSharedTradeData(response);
      })
      .catch((requestError) => {
        if (!cancelled) setSharedTradeError(requestError?.message ?? 'This trade proposal link is unavailable.');
      })
      .finally(() => {
        if (!cancelled) setSharedTradeLoading(false);
      });
    return () => { cancelled = true; };
  }, [tradeShareToken]);

  const tradeInitPlayer = appRoute.tradePlayerId
    ? {
        sleeperId: appRoute.tradePlayerId,
        side: appRoute.tradeSide ?? 'give',
        partnerRosterId: appRoute.tradePartnerRosterId ?? undefined,
        otherSleeperId: appRoute.tradeOtherPlayerId ?? undefined,
      }
    : null;
  const sleeperPlayerCount = sleeperPlayers ? Object.keys(sleeperPlayers).length : 0;

  useEffect(() => {
    if (activeTab !== 'fantasy') return;
    debugCompanionLog('Route entered Companion', {
      companionView,
      selectedLeagueId,
      season,
      hasLeague,
      statsLoading,
      hasSeasonStats: Boolean(seasonStats),
      hasSleeperPlayers: sleeperPlayerCount > 0,
    });
  }, [activeTab, companionView, selectedLeagueId, season, hasLeague, statsLoading, seasonStats, sleeperPlayerCount]);
  const matchupInitRequest = appRoute.companionView === 'matchups' && (appRoute.matchupWeek || appRoute.matchupPlayerId)
    ? { week: appRoute.matchupWeek, playerId: appRoute.matchupPlayerId }
    : null;
  const rankingsPosition = appRoute.companionView === 'rankings' ? (appRoute.rankingsPosition ?? 'ALL') : 'ALL';
  const rankingsRosterId = appRoute.companionView === 'rankings' ? appRoute.rankingsRosterId : null;
  const leagueRouteState = appRoute.companionView === 'rosters'
    ? {
        subView: appRoute.leagueSubview ?? 'roster',
        rosterId: appRoute.leagueRosterId ?? null,
      }
    : { subView: 'roster', rosterId: null };
  const heatmapRouteState = appRoute.companionView === 'heatmap'
    ? {
        viewMode: appRoute.heatmapViewMode ?? 'offense',
        showFutureOpponents: appRoute.heatmapFutureOpponents === '1',
        position: appRoute.heatmapPosition ?? 'ALL',
        defensePosition: appRoute.heatmapDefensePosition ?? 'ALL',
        statMode: appRoute.heatmapStatMode ?? 'pts',
        defenseStatMode: appRoute.heatmapDefenseStatMode ?? 'pts',
        scope: appRoute.heatmapScope ?? 'overall',
        location: appRoute.heatmapLocation ?? 'all',
        sortKey: appRoute.heatmapSortKey ?? 'avg',
        sortDir: appRoute.heatmapSortDir ?? 'desc',
        teamSort: appRoute.heatmapTeamSort ?? 'alpha',
        useTeamColors: appRoute.heatmapUseTeamColors === '1',
        vegasView: appRoute.heatmapVegasView ?? 'spread',
    }
    : null;
  const defenseRouteState = appRoute.companionView === 'defenses'
    ? {
        mode: appRoute.defenseMode ?? 'stats',
        position: appRoute.defensePosition ?? 'ALL',
        stat: appRoute.defenseStat ?? 'total_yd',
        sort: appRoute.defenseSort ?? 'total',
        dir: appRoute.defenseDir ?? 'desc',
        query: appRoute.defenseQuery ?? '',
      }
    : null;
  const readHistoryState = useCallback(() => {
    const current = window.history.state;
    return current && typeof current === 'object' ? current : {};
  }, []);

  const applyRoute = useCallback((nextRoute, { replace = false, state = null } = {}) => {
    const normalized = normalizeAppRoute(nextRoute);
    if (normalized.activeTab === 'fantasy' && normalized.companionView === 'rankings') {
      rankingsFilterSnapshotRef.current = normalized;
    }
    const nextPath = buildAppPath(normalized);
    const currentState = readHistoryState();
    const nextState = { ...currentState, ...(state ?? {}), _nav: 'app' };
    if (normalized.activeTab === 'fantasy' && normalized.companionView === 'rankings') {
      if (rankingsFilterContextKey) nextState.rankingsContextIdentity = rankingsFilterContextKey;
    } else {
      delete nextState.rankingsContextIdentity;
    }
    const samePath = nextPath === `${window.location.pathname}${window.location.search}`;

    if (replace) {
      window.history.replaceState(nextState, '', nextPath);
    } else if (!samePath || state) {
      window.history.pushState(nextState, '', nextPath);
    }

    startRouteTransition(() => {
      setAppRoute((prev) => (isSameAppRoute(prev, normalized) ? prev : normalized));
    });
  }, [rankingsFilterContextKey, readHistoryState, startRouteTransition]);

  const openHistoricalMatchup = useCallback(async ({ season: recordSeason, week, rosterId }) => {
    const historyState = readHistoryState();
    const fromSheet = Boolean(historyState._sheet);
    // A season switch can unmount the modal before routing finishes. Detach
    // its history entry now so cleanup cannot navigate back during the switch.
    if (fromSheet) {
      window.history.replaceState({ ...historyState, _sheet: null }, '', window.location.href);
    }
    if (String(recordSeason) !== String(season)) await changeSeason(recordSeason);
    applyRoute({
      activeTab: 'fantasy',
      companionView: 'matchups',
      matchupWeek: week,
      matchupRosterId: rosterId,
    }, { replace: fromSheet, state: { _sheet: null } });
  }, [applyRoute, changeSeason, readHistoryState, season]);

  const sharedTradeProposal = sharedTradeData?.proposal ?? null;
  const sharedTradeParticipant = Boolean(
    sharedTradeProposal
    && sleeperUser?.user_id
    && [sharedTradeProposal.sender?.userId, sharedTradeProposal.recipient?.userId].includes(String(sleeperUser.user_id))
    && String(selectedLeagueId ?? '') === String(sharedTradeProposal.leagueId ?? '')
    && String(season ?? '') === String(sharedTradeProposal.season ?? ''),
  );

  const claimSharedTrade = useCallback(async (shareToken) => {
    setSharedTradeClaimLoading(true);
    setSharedTradeError('');
    try {
      await tradeProposalActions.claimShare(shareToken);
      applyRoute({ activeTab: 'trade', tradeView: 'inbox', tradeShareToken: null });
    } catch (requestError) {
      setSharedTradeError(requestError?.message ?? 'This trade proposal could not be claimed.');
    } finally {
      setSharedTradeClaimLoading(false);
    }
  }, [applyRoute, tradeProposalActions]);

  const openTradeProposals = useCallback(() => {
    applyRoute({ activeTab: 'trade', tradeView: 'inbox', tradeShareToken: null });
  }, [applyRoute]);

  const startTradeCounter = useCallback(async (proposal) => {
    if (!proposal?.id || tradeCounterLoading) return;
    setTradeCounterProposalId(proposal.id);
    setTradeCounterLoading(true);
    setTradeCounterError('');
    try {
      const currentProposal = await tradeProposalActions.loadProposal(proposal.id);
      const snapshot = currentProposal?.revision?.snapshot;
      const currentAuthor = currentProposal?.revision?.authorUserId;
      const isCurrentAuthor = String(currentAuthor ?? '') === String(sleeperUser?.user_id ?? '');
      if (!currentProposal?.id || !['pending', 'countered'].includes(currentProposal.status)) {
        throw new Error('This trade proposal is no longer open for a counter-proposal.');
      }
      if (isCurrentAuthor) {
        throw new Error('The other participant must respond before you send another counter-proposal.');
      }
      if (!hasTradeProposalAssets(snapshot)) {
        throw new Error('This trade proposal’s details could not be loaded. Refresh Proposals and try again.');
      }
      setPendingTradeProposal(currentProposal);
      applyRoute({ activeTab: 'trade', tradeView: 'agent', tradeShareToken: null });
    } catch (requestError) {
      setTradeCounterError(requestError?.message ?? 'This trade proposal could not be opened for editing.');
    } finally {
      setTradeCounterLoading(false);
      setTradeCounterProposalId(null);
    }
  }, [applyRoute, sleeperUser?.user_id, tradeCounterLoading, tradeProposalActions]);

  const handleTradeAction = useCallback(async (action, ...args) => {
    try {
      await action(...args);
    } catch {
      // The hook exposes the latest action error to Proposals; the action
      // itself remains responsible for preserving the server response.
    }
  }, []);

  const navigateToTab = useCallback((tab) => {
    if (tab === 'trade' && tradeNavDisabled) return;
    applyRoute(getDefaultRouteForTab(tab));
  }, [applyRoute, tradeNavDisabled]);

  useEffect(() => {
    if (activeTab !== 'draft' || draftView || !hasLeague || !draftLeagueSelectionReady
      || !draftNavMatchesSelection || draftNavState.loading) return;
    // A newer navigation may have changed the URL before its React transition commits.
    if (!isSameAppRoute(appRoute, parseAppRoute(window.location.pathname, window.location.search))) return;
    applyRoute({
      ...appRoute,
      draftView: getSleeperDraftStatus(selectedDraft) === 'complete' ? 'results' : 'war-room',
    }, { replace: true });
  }, [activeTab, appRoute, applyRoute, draftLeagueSelectionReady, draftNavMatchesSelection,
    draftNavState.loading, draftView, hasLeague, selectedDraft]);

  useEffect(() => {
    if (!tradeNavDisabled || activeTab !== 'trade') return;
    applyRoute({ activeTab: 'fantasy', companionView: 'rosters' }, { replace: true });
  }, [activeTab, applyRoute, tradeNavDisabled]);

  const navigateSeasonView = useCallback((view) => {
    applyRoute({ activeTab: 'predictions', seasonView: view });
  }, [applyRoute]);

  const navigatePredictionTeam = useCallback((team) => {
    if (!team?.id) return;
    applyRoute({ activeTab: 'predictions', seasonView: 'predictions', predictionsTeamId: team.id });
  }, [applyRoute]);

  const navigateCompanionView = useCallback((view) => {
    if (view === 'rankings') {
      const identity = rankingsFilterIdentityRef.current;
      if (rankingsFilterContextKey && identity.initialized && identity.key !== rankingsFilterContextKey) {
        identity.key = rankingsFilterContextKey;
        rankingsFilterSnapshotRef.current = normalizeAppRoute({ activeTab: 'fantasy', companionView: 'rankings' });
      } else if (rankingsFilterContextKey && !identity.initialized) {
        identity.key = rankingsFilterContextKey;
        identity.initialized = true;
      }
      applyRoute(rankingsFilterSnapshotRef.current);
      return;
    }
    const snapshots = fantasyViewSnapshotsRef.current;
    applyRoute((snapshots.scope === fantasyPanelScope && snapshots.routes[view])
      || { activeTab: 'fantasy', companionView: view });
  }, [applyRoute, fantasyPanelScope, rankingsFilterContextKey]);

  const updateRankingsRoute = useCallback((patch) => {
    const identity = rankingsFilterIdentityRef.current;
    let baseRoute = rankingsFilterSnapshotRef.current;
    if (rankingsFilterContextKey && identity.initialized && identity.key !== rankingsFilterContextKey) {
      identity.key = rankingsFilterContextKey;
      baseRoute = normalizeAppRoute({ activeTab: 'fantasy', companionView: 'rankings' });
    } else if (rankingsFilterContextKey && !identity.initialized) {
      identity.key = rankingsFilterContextKey;
      identity.initialized = true;
    }
    const nextRoute = normalizeAppRoute({
      ...baseRoute,
      activeTab: 'fantasy',
      companionView: 'rankings',
      ...patch,
    });
    rankingsFilterSnapshotRef.current = nextRoute;
    applyRoute(nextRoute, { replace: true });
  }, [applyRoute, rankingsFilterContextKey]);

  useEffect(() => {
    if (rankingsFilterContextKey) {
      const identity = rankingsFilterIdentityRef.current;
      if (!identity.initialized) {
        identity.key = rankingsFilterContextKey;
        identity.initialized = true;
      } else if (identity.key !== rankingsFilterContextKey) {
        identity.key = rankingsFilterContextKey;
        const defaultRoute = normalizeAppRoute({ activeTab: 'fantasy', companionView: 'rankings' });
        rankingsFilterSnapshotRef.current = defaultRoute;
        if (appRoute.activeTab === 'fantasy' && appRoute.companionView === 'rankings') {
          applyRoute(defaultRoute, { replace: true });
        }
      }
    }
  }, [appRoute, applyRoute, rankingsFilterContextKey]);

  const updateCompanionRoute = useCallback((patch, options = {}) => {
    applyRoute({ ...appRoute, activeTab: 'fantasy', ...patch }, options);
  }, [appRoute, applyRoute]);

  const openFantasyInjuriesPlayer = useCallback((playerId) => {
    if (playerId == null || playerId === '') return;
    applyRoute({
      activeTab: 'fantasy',
      companionView: 'injuries',
      injuriesPlayerId: String(playerId),
    });
  }, [applyRoute]);

  const navigateLeagueView = useCallback((view) => {
    applyRoute({ activeTab: 'league', leagueView: view });
  }, [applyRoute]);

  const scheduleHeatmapRouteUpdate = useCallback((nextState) => {
    pendingHeatmapRoutePatchRef.current = {
      companionView: 'heatmap',
      heatmapViewMode: nextState.viewMode,
      heatmapFutureOpponents: nextState.showFutureOpponents ? '1' : '0',
      heatmapPosition: nextState.position === 'ALL' ? null : nextState.position,
      heatmapDefensePosition: nextState.defensePosition === 'ALL' ? null : nextState.defensePosition,
      heatmapStatMode: nextState.statMode,
      heatmapDefenseStatMode: nextState.defenseStatMode,
      heatmapScope: nextState.scope,
      heatmapLocation: nextState.location,
      heatmapSortKey: nextState.sortKey,
      heatmapSortDir: nextState.sortDir,
      heatmapTeamSort: nextState.teamSort,
      heatmapUseTeamColors: nextState.useTeamColors ? '1' : '0',
      heatmapVegasView: nextState.vegasView,
    };

    if (heatmapRouteUpdateTimerRef.current) {
      window.clearTimeout(heatmapRouteUpdateTimerRef.current);
    }

    heatmapRouteUpdateTimerRef.current = window.setTimeout(() => {
      heatmapRouteUpdateTimerRef.current = null;
      const patch = pendingHeatmapRoutePatchRef.current;
      pendingHeatmapRoutePatchRef.current = null;
      if (!patch) return;

      const currentRoute = latestAppRouteRef.current;
      if (currentRoute.activeTab !== 'fantasy' || currentRoute.companionView !== 'heatmap') return;

      applyRoute({ ...currentRoute, activeTab: 'fantasy', ...patch }, { replace: true });
    }, 120);
  }, [applyRoute]);

  useEffect(() => () => {
    if (heatmapRouteUpdateTimerRef.current) {
      window.clearTimeout(heatmapRouteUpdateTimerRef.current);
      heatmapRouteUpdateTimerRef.current = null;
    }
    pendingHeatmapRoutePatchRef.current = null;
  }, []);

  useEffect(() => {
    if (activeTab === 'fantasy' && companionView === 'heatmap') return;
    if (heatmapRouteUpdateTimerRef.current) {
      window.clearTimeout(heatmapRouteUpdateTimerRef.current);
      heatmapRouteUpdateTimerRef.current = null;
    }
    pendingHeatmapRoutePatchRef.current = null;
  }, [activeTab, companionView]);

  const navigateTradeView = useCallback((view) => {
    if (tradeNavDisabled) return;
    applyRoute({ activeTab: 'trade', tradeView: view });
  }, [applyRoute, tradeNavDisabled]);

  const navigateScoutView = useCallback((view) => {
    applyRoute({ activeTab: 'scout', scoutView: view });
  }, [applyRoute]);

  const navigateDraftView = useCallback((view) => {
    applyRoute({
      activeTab: 'draft',
      draftView: view,
      sleeperDraftId: draftSleeperDraftId,
    });
  }, [applyRoute, draftSleeperDraftId]);

  const navigateToActiveDraft = useCallback(() => {
    applyRoute({
      activeTab: 'draft',
      draftView: isSleeperDraftLive(activeDraftNoticeDraft) ? 'war-room' : 'results',
      sleeperDraftId: activeDraftNoticeDraftId,
    });
  }, [activeDraftNoticeDraft, activeDraftNoticeDraftId, applyRoute]);

  useEffect(() => {
    if (!hasLeague || !selectedLeagueId || !league) {
      setDraftNavState({ loading: false, draft: null, error: '', leagueId: null, season: null, overrideId: '' });
      return undefined;
    }

    let cancelled = false;
    let timeoutId = null;
    let hasLoadedDraft = false;
    const selection = { leagueId: selectedLeagueId, season, overrideId: draftStatusOverrideId };

    const loadDraftStatus = async () => {
      const initialLoad = !hasLoadedDraft;
      if (initialLoad) {
        setDraftNavState({
          loading: true,
          draft: null,
          error: '',
          ...selection,
        });
      }

      try {
        const draftId = draftStatusOverrideId
          || resolveLeagueDraftId(league, await getLeagueDrafts(selectedLeagueId).catch(() => []));
        if (!draftId) {
          if (!cancelled) {
            setDraftNavState({ loading: false, draft: null, error: '', ...selection });
            hasLoadedDraft = true;
          }
          return;
        }

        const nextDraft = await getDraft(draftId);
        if (cancelled) return;

        setDraftNavState({ loading: false, draft: nextDraft, error: '', ...selection });
        hasLoadedDraft = true;

        if (isSleeperDraftPollable(nextDraft)) {
          timeoutId = window.setTimeout(loadDraftStatus, DRAFT_NAV_POLL_MS);
        }
      } catch (error) {
        if (!cancelled) {
          setDraftNavState({
            loading: false,
            draft: null,
            error: error?.message ?? 'Could not load draft status.',
            ...selection,
          });
          hasLoadedDraft = true;
        }
      }
    };

    loadDraftStatus();

    return () => {
      cancelled = true;
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, [hasLeague, selectedLeagueId, season, league, draftStatusOverrideId]);

  const prewarmTradeView = useCallback((view) => {
    if (view === 'intelligence' || view === 'upgrade') {
      setTradeAnalyticsPrewarmRequested(true);
    }
  }, []);

  const buildStatsBackContext = useCallback((label, backRoute, backContextIdentity = null) => {
    if (!label || !backRoute) return null;
    const normalizedBackRoute = normalizeAppRoute(backRoute);
    return {
      label,
      onBack: () => {
        const identity = rankingsFilterIdentityRef.current;
        const shouldResetRankings = normalizedBackRoute.activeTab === 'fantasy'
          && normalizedBackRoute.companionView === 'rankings'
          && identity.initialized
          && identity.key !== backContextIdentity;
        applyRoute(shouldResetRankings
          ? normalizeAppRoute({ activeTab: 'fantasy', companionView: 'rankings' })
          : normalizedBackRoute);
        setStatsNavBack(null);
      },
    };
  }, [applyRoute]);

  const navigateToStatisticsHome = useCallback(() => {
    applyRoute({ activeTab: 'statistics', statisticsView: 'browser' });
  }, [applyRoute]);

  const navigateStatisticsSubView = useCallback((view) => {
    if (view === 'schedule') {
      applyRoute({ activeTab: 'statistics', statisticsView: 'schedule' });
      return;
    }
    if (view === 'standings') {
      applyRoute({ activeTab: 'statistics', statisticsView: 'standings' });
      return;
    }
    if (view === 'playoffs') {
      applyRoute({ activeTab: 'statistics', statisticsView: 'playoffs' });
      return;
    }
    if (view === 'scores') {
      applyRoute({ activeTab: 'statistics', statisticsView: 'scores' });
      return;
    }
    applyRoute({ activeTab: 'statistics', statisticsView: 'browser' });
  }, [applyRoute]);

  const navigateToStatisticsTeam = useCallback((team, targetSeason = null) => {
    if (!team?.id) return;
    applyRoute({
      activeTab: 'statistics',
      statisticsView: 'team',
      statisticsTeamId: team.id,
      ...(targetSeason != null ? { statisticsSeason: targetSeason } : {}),
    });
  }, [applyRoute]);

  // An optional game id opens that matchup's drill-in on the team's schedule.
  const navigateToStatisticsScheduleTeam = useCallback((teamId, gameId = null) => {
    if (!teamId) return;
    applyRoute({
      activeTab: 'statistics',
      statisticsView: 'schedule',
      statisticsScheduleMode: 'team',
      statisticsScheduleTeamId: teamId,
      statisticsScheduleGameId: gameId,
    });
  }, [applyRoute]);

  // One NFL game's drill-in over its week on Schedule. Week mode matches the
  // game by a season-week-away-home id with team spellings normalized, so a
  // Sleeper's abbreviations (WAS, LAR) still find the ESPN row.
  const navigateToStatisticsScheduleGame = useCallback(({ week, gameId } = {}) => {
    if (week == null || !gameId) return;
    applyRoute({
      activeTab: 'statistics',
      statisticsView: 'schedule',
      statisticsScheduleMode: 'week',
      statisticsScheduleWeek: week,
      statisticsScheduleGameId: gameId,
    });
  }, [applyRoute]);

  const navigateToStatisticsGame = useCallback((game) => {
    const gameId = game?.espnEventId ?? game?.eventId ?? game?.id;
    if (!gameId) return;
    applyRoute({
      activeTab: 'statistics',
      statisticsView: 'scores',
      statisticsScoresSeason: game?.season ?? null,
      statisticsScoresPhase: game?.phase ?? null,
      statisticsScoresWeek: game?.week ?? null,
      statisticsScoresGameId: String(gameId),
      // The player dashboard opens a play's game on Play-by-Play; every other caller opens Team.
      statisticsScoresSection: game?.section ?? 'team',
      // A team dashboard chart bar opens one player's quarter split on Players.
      statisticsScoresPlayerGroup: game?.playerGroup ?? null,
      statisticsScoresPlayerId: game?.playerId ?? null,
      statisticsScoresAwayTeamId: game?.awayTeamId ?? null,
      statisticsScoresHomeTeamId: game?.homeTeamId ?? null,
    });
  }, [applyRoute]);

  const updateStatisticsScheduleRoute = useCallback((patch, options = {}) => {
    applyRoute({
      ...appRoute,
      activeTab: 'statistics',
      statisticsView: 'schedule',
      // An open matchup drill-in only survives changes that name it again.
      statisticsScheduleGameId: null,
      ...patch,
    }, options);
  }, [appRoute, applyRoute]);

  // Schedule NFL matchup drill-in → Fantasy › Defenses, pre-filtered to the
  // unit, with both teams pinned and a way back to the same matchup.
  const navigateToMatchupDefenses = useCallback(({
    position = 'ALL',
    stat = null,
    pinnedTeams = [],
    returnGameId = null,
    returnTeamId = null,
  } = {}) => {
    applyRoute({
      activeTab: 'fantasy',
      companionView: 'defenses',
      defenseMode: 'stats',
      defensePosition: position,
      defenseStat: stat,
      defenseSort: 'avg',
      defenseDir: 'desc',
      defenseQuery: null,
      defensePinnedTeams: pinnedTeams.join(','),
      defenseReturnGameId: returnGameId,
      defenseReturnTeamId: returnTeamId,
    });
  }, [applyRoute]);

  const returnToScheduleMatchup = useCallback(() => {
    if (!appRoute.defenseReturnGameId || !appRoute.defenseReturnTeamId) return;
    applyRoute({
      activeTab: 'statistics',
      statisticsView: 'schedule',
      statisticsScheduleMode: 'team',
      statisticsScheduleTeamId: appRoute.defenseReturnTeamId,
      statisticsScheduleGameId: appRoute.defenseReturnGameId,
    });
  }, [appRoute.defenseReturnGameId, appRoute.defenseReturnTeamId, applyRoute]);

  const updateStatisticsScoresRoute = useCallback((patch, options = {}) => {
    applyRoute({
      ...appRoute,
      activeTab: 'statistics',
      statisticsView: 'scores',
      ...patch,
    }, options);
  }, [appRoute, applyRoute]);

  const navigateToStatisticsPlayer = useCallback((player, {
    backLabel = null,
    backRoute = null,
    backContextIdentity = undefined,
    mode = STATISTICS_MODES.GAME,
  } = {}) => {
    if (!player?.id) return;

    const playerMeta = buildStatisticsPlayerMeta(player);
    if (!playerMeta?.id) return;
    let currentState = readHistoryState();
    if (currentState._sheet) {
      // A player selection can finish asynchronously while a modal is open.
      // Clear its history marker before pushing the player route so the modal's
      // deferred cleanup cannot pop back over the new destination.
      currentState = { ...currentState, _sheet: null };
      window.history.replaceState(currentState, '', window.location.href);
    }
    const resolvedBackContextIdentity = backContextIdentity !== undefined
      ? backContextIdentity
      : backRoute?.activeTab === 'fantasy' && backRoute.companionView === 'rankings'
        ? rankingsFilterIdentityRef.current.key
        : null;
    const nextBackContext = buildStatsBackContext(backLabel, backRoute, resolvedBackContextIdentity);

    setStatsDrilldownPending({
      playerId: playerMeta.id,
      label: `Opening ${playerMeta.displayName || 'player'}`,
    });
    setStatsNavBack(nextBackContext);
    const playerRoute = {
      activeTab: 'statistics',
      statisticsView: 'player',
      statisticsPlayerId: playerMeta.id,
      statisticsPlayerSlug: slugifyRouteSegment(playerMeta.displayName || playerMeta.id) || 'player',
      statisticsMode: mode,
    };
    applyRoute(playerRoute, {
      state: {
        statsBackLabel: backLabel ?? null,
        statsBackRoute: backRoute ? normalizeAppRoute(backRoute) : null,
        statsBackContextIdentity: resolvedBackContextIdentity,
        statsPlayerMeta: playerMeta,
      },
    });
  }, [applyRoute, buildStatsBackContext, readHistoryState]);

  const navigateToCompanionSleeperPlayer = useCallback(async (sleeperId, backLabel, resolvedPlayerMeta = null) => {
    const backRoute = appRoute.activeTab === 'fantasy' && appRoute.companionView === 'rankings'
      ? rankingsFilterSnapshotRef.current
      : appRoute;
    const backContextIdentity = backRoute.activeTab === 'fantasy' && backRoute.companionView === 'rankings'
      ? rankingsFilterIdentityRef.current.key
      : null;
    if (resolvedPlayerMeta?.id) {
      navigateToStatisticsPlayer(resolvedPlayerMeta, {
        backLabel,
        backRoute,
        backContextIdentity,
        mode: STATISTICS_MODES.FANTASY,
      });
      return;
    }

    const playerMeta = await resolveStatisticsPlayerMetaFromSleeperId(sleeperId, sleeperPlayers, espnIdOverrides);
    if (!playerMeta) return;

    navigateToStatisticsPlayer(playerMeta, {
      backLabel,
      backRoute,
      backContextIdentity,
      mode: STATISTICS_MODES.FANTASY,
    });
  }, [appRoute, espnIdOverrides, navigateToStatisticsPlayer, sleeperPlayers]);

  // Player dashboard rank strip → another player's statistics page. Back returns
  // to the player the dot was on.
  const navigateStatisticsPlayerBySleeperId = useCallback(async (sleeperId, backLabel) => {
    const playerMeta = await resolveStatisticsPlayerMetaFromSleeperId(sleeperId, sleeperPlayers, espnIdOverrides);
    if (!playerMeta) return false;
    navigateToStatisticsPlayer(playerMeta, { backLabel, backRoute: appRoute, mode: STATISTICS_MODES.GAME });
    return true;
  }, [appRoute, espnIdOverrides, navigateToStatisticsPlayer, sleeperPlayers]);

  // Schedule matchup drill-in → player statistics (NFL game stats, not fantasy).
  // Back returns to the schedule with the same matchup open.
  const navigateScheduleMatchupPlayer = useCallback(async (player) => {
    const backLabel = 'Matchup';
    if (player?.sleeperId) {
      const playerMeta = await resolveStatisticsPlayerMetaFromSleeperId(player.sleeperId, sleeperPlayers, espnIdOverrides);
      if (playerMeta) {
        navigateToStatisticsPlayer(playerMeta, { backLabel, backRoute: appRoute, mode: STATISTICS_MODES.GAME });
        return;
      }
    }
    if (player?.espnId) {
      navigateToStatisticsPlayer({
        id: String(player.espnId),
        espnId: String(player.espnId),
        displayName: player.name ?? '',
        position: player.position ?? '',
        teamId: player.team ?? null,
      }, { backLabel, backRoute: appRoute, mode: STATISTICS_MODES.GAME });
    }
  }, [appRoute, espnIdOverrides, navigateToStatisticsPlayer, sleeperPlayers]);

  const navigateDraftPlayerToStatistics = useCallback(async (sleeperId) => {
    if (!sleeperId) return;
    const token = draftPlayerOpenTokenRef.current + 1;
    draftPlayerOpenTokenRef.current = token;

    const sleeperPlayer = sleeperPlayers?.[sleeperId];
    const displayName = sleeperPlayer?.full_name
      || `${sleeperPlayer?.first_name ?? ''} ${sleeperPlayer?.last_name ?? ''}`.trim()
      || 'player';

    setStatsDrilldownPending({
      playerId: `draft:${sleeperId}`,
      label: `Opening ${displayName}`,
    });

    try {
      const playerMeta = await resolveStatisticsPlayerMetaFromSleeperId(sleeperId, sleeperPlayers, espnIdOverrides);
      if (draftPlayerOpenTokenRef.current !== token) return;
      if (!playerMeta) {
        setStatsDrilldownPending(null);
        return;
      }

      navigateToStatisticsPlayer(playerMeta, {
        backLabel: 'Draft',
        backRoute: appRoute,
        mode: STATISTICS_MODES.FANTASY,
      });
    } catch {
      if (draftPlayerOpenTokenRef.current === token) setStatsDrilldownPending(null);
    }
  }, [appRoute, espnIdOverrides, navigateToStatisticsPlayer, sleeperPlayers]);

  // Detach the palette's `_sheet` history entry before routing away from it.
  //
  // Modal's useSheetHistory consumes that entry with a deferred history.back()
  // when it unmounts. A search result resolves asynchronously, so without this
  // the deferred back fires *after* the new route is pushed and silently undoes
  // it. Same reason openHistoricalMatchup detaches before switching seasons.
  const detachSearchSheetEntry = useCallback(() => {
    const historyState = readHistoryState();
    if (!historyState._sheet) return;
    window.history.replaceState({ ...historyState, _sheet: null }, '', window.location.href);
  }, [readHistoryState]);

  // Search results navigate through applyRoute like everything else. Player
  // results may need a roster lookup first when Sleeper has no ESPN id for them,
  // which is the same fallback the Companion drilldowns use.
  // The index carries an ESPN id for only about a third of players, so the rest
  // need a roster lookup before they can be routed. The palette stays open while
  // that resolves: closing first made a slow or failed lookup look like the tap
  // did nothing at all.
  const handleSearchNavigate = useCallback(async (entry) => {
    if (!entry?.record) {
      closeSearch();
      return;
    }

    setSearchNotice(null);
    setSearchResolvingId(entry.record.id);

    const { route, playerMeta } = await resolveResultRoute(entry, {});

    setSearchResolvingId(null);

    if (!route) {
      // Never fail silently — say so, in the palette, with the result still up.
      setSearchNotice(
        entry.record.kind === 'player'
          ? `Couldn't open ${entry.record.label}. No stats page is available for them yet.`
          : "Couldn't open that result.",
      );
      return;
    }

    detachSearchSheetEntry();
    closeSearch();

    if (playerMeta) {
      navigateToStatisticsPlayer(playerMeta, { backLabel: 'Search', backRoute: appRoute });
      return;
    }
    applyRoute(route);
  }, [
    appRoute,
    applyRoute,
    closeSearch,
    detachSearchSheetEntry,
    navigateToStatisticsPlayer,
  ]);

  const handleSearchCommand = useCallback((commandId) => {
    if (commandId === 'league.connect') detachSearchSheetEntry();
    closeSearch();
    switch (commandId) {
      case 'theme.toggle': toggleDarkMode(); break;
      case 'display': setDisplaySettingsOpen(true); break;
      case 'guide': setGuideOpen(true); break;
      case 'league.switch': setLeagueSwitcherOpen(true); break;
      case 'league.connect': applyRoute({ activeTab: 'fantasy', companionView: 'rosters' }); break;
      case 'whatsNew': window.open(CURRENT_RELEASE_URL, '_blank', 'noopener,noreferrer'); break;
      case 'export': setGameWeekExportOpen(true); break;
      default: break;
    }
  }, [applyRoute, closeSearch, detachSearchSheetEntry, toggleDarkMode]);

  // The Statistics player header's ownership chip: open the team that rosters
  // this player, either at their roster or at the week's matchup.
  const openFantasyTeamFromStats = useCallback(({ rosterId, view } = {}) => {
    if (rosterId == null) return;
    applyRoute(view === 'matchup'
      ? {
        activeTab: 'fantasy',
        companionView: 'matchups',
        matchupRosterId: String(rosterId),
      }
      : {
        activeTab: 'fantasy',
        companionView: 'rosters',
        leagueSubview: 'roster',
        leagueRosterId: String(rosterId),
      });
  }, [applyRoute]);

  // A secondary destination offered by a result — a player's fantasy roster or
  // matchup, or the team behind a leaders card. These carry a complete route
  // already, so unlike a player result there is nothing to resolve first.
  const handleSearchRoute = useCallback((route) => {
    if (!route) return;
    detachSearchSheetEntry();
    closeSearch();
    applyRoute(route);
  }, [applyRoute, closeSearch, detachSearchSheetEntry]);

  // A row inside a leaders answer routes exactly like a player result would.
  const handleSearchSelectPlayerId = useCallback((sleeperId) => {
    if (!sleeperId) return;
    detachSearchSheetEntry();
    closeSearch();
    void navigateToCompanionSleeperPlayer(String(sleeperId), 'Search');
  }, [closeSearch, detachSearchSheetEntry, navigateToCompanionSleeperPlayer]);

  const openTradeProposalPlayer = useCallback((asset) => {
    if (!asset?.id) return;
    void navigateToCompanionSleeperPlayer(String(asset.id), 'Trade');
  }, [navigateToCompanionSleeperPlayer]);

  useEffect(() => {
    if (!statsDrilldownPending) return undefined;
    const routeHasOpenedPendingPlayer = activeTab === 'statistics'
      && statisticsView === 'player'
      && statisticsPlayerId === statsDrilldownPending.playerId;

    if (!routeHasOpenedPendingPlayer) return undefined;

    const frame = requestAnimationFrame(() => {
      setStatsDrilldownPending(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [activeTab, statisticsPlayerId, statisticsView, statsDrilldownPending]);

  useEffect(() => {
    if (!statsDrilldownPending) return undefined;
    const timeout = window.setTimeout(() => {
      setStatsDrilldownPending(null);
    }, 8000);
    return () => window.clearTimeout(timeout);
  }, [statsDrilldownPending]);

  const updateStatisticsMode = useCallback((mode) => {
    if (activeTab !== 'statistics' || statisticsView !== 'player' || !statisticsPlayerId) return;
    applyRoute({
      ...appRoute,
      activeTab: 'statistics',
      statisticsView: 'player',
      statisticsPlayerId,
      statisticsMode: mode,
    });
  }, [activeTab, appRoute, applyRoute, statisticsPlayerId, statisticsView]);

  useEffect(() => {
    const parsedRoute = parseAppRoute(window.location.pathname, window.location.search);
    const canonicalPath = buildAppPath(parsedRoute);
    const shareHash = /^#gs\d+\./.test(window.location.hash) ? window.location.hash : '';
    const canonicalUrl = `${canonicalPath}${shareHash}`;
    const currentState = readHistoryState();
    const currentPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;

    if (canonicalUrl !== currentPath || currentState._nav !== 'app') {
      window.history.replaceState({ ...currentState, _nav: 'app' }, '', canonicalUrl);
    }

    setAppRoute((prev) => (isSameAppRoute(prev, parsedRoute) ? prev : parsedRoute));
  }, [readHistoryState]);

  useEffect(() => {
    const onPopState = () => {
      let nextRoute = parseAppRoute(window.location.pathname, window.location.search);
      if (nextRoute.activeTab === 'fantasy' && nextRoute.companionView === 'rankings') {
        const identity = rankingsFilterIdentityRef.current;
        const savedIdentity = window.history.state?.rankingsContextIdentity;
        if (identity.initialized && savedIdentity && savedIdentity !== identity.key) {
          nextRoute = normalizeAppRoute({ activeTab: 'fantasy', companionView: 'rankings' });
          const currentState = window.history.state && typeof window.history.state === 'object'
            ? window.history.state
            : {};
          window.history.replaceState({
            ...currentState,
            rankingsContextIdentity: identity.key,
            _nav: 'app',
          }, '', buildAppPath(nextRoute));
        }
        rankingsFilterSnapshotRef.current = nextRoute;
      }
      setAppRoute(nextRoute);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (activeTab !== 'statistics' || statisticsView !== 'player') {
      setStatsNavBack(null);
      return;
    }

    const currentState = readHistoryState();
    if (currentState.statsBackLabel && currentState.statsBackRoute) {
      setStatsNavBack(buildStatsBackContext(
        currentState.statsBackLabel,
        currentState.statsBackRoute,
        currentState.statsBackContextIdentity,
      ));
      return;
    }

    setStatsNavBack(null);
  }, [activeTab, statisticsView, statisticsPlayerId, buildStatsBackContext, readHistoryState]);

  useEffect(() => {
    loadScheduleData()
      .then((data) => {
        setScheduleData(data);
        setLoading(false);
      })
      .catch(err => { setError(err.message); setLoading(false); });
  }, []);

  const handleExportJSON = () => {
    exportAsJSON({ predictions, playoffPicks, season: predictionSeason });
    setActionSheetOpen(false);
  };

  const handleImport = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const imported = await importFromJSON(file);
      const importedSeason = imported.season ?? predictionSeason;
      importPredictions(imported.predictions, {
        playoffPicks: imported.playoffPicks,
        season: importedSeason,
      });
      const bracketMessage = imported.legacy
        ? ' The older file did not contain a playoff bracket, so existing playoff picks were cleared.'
        : ' The saved playoff bracket was imported with them.';
      alert(`Imported ${importedSeason} predictions for ${Object.keys(imported.predictions).length} teams.${bracketMessage}`);
    } catch (err) {
      alert(`Import failed: ${err.message}`);
    }
    e.target.value = '';
  };

  const handleExportImage = () => { setExportPreviewOpen(true); setActionSheetOpen(false); };
  const handleRandom = () => {
    setActionSheetOpen(false);
    if (!window.confirm('This will replace all current predictions with random ones. Continue?')) return;
    if (predictionTeams.length) generateRandomPredictions(predictionTeams);
  };
  const handleReset = () => {
    setActionSheetOpen(false);
    if (!window.confirm('Are you sure you want to reset your predictions? Games already played keep their final results. This cannot be undone.')) return;
    resetAllPredictions(predictionTeams, predictionSchedule);
  };
  const handleInstall = () => { triggerInstall(); setActionSheetOpen(false); };
  const handleImportClick = () => { fileInputRef.current?.click(); setActionSheetOpen(false); };
  const handleMyTeam = () => { setTeamPickerOpen(true); setActionSheetOpen(false); };
  const handleDraftSync = () => { setDraftSyncOpen(true); setActionSheetOpen(false); };

  const prepareOnboardingLayout = useCallback(() => {
    setActionSheetOpen(false);
    setGuideOpen(false);
    setTourActive(false);
    setTourDemoMode(null);
    if (window.innerWidth >= 1024 && sidebarCollapsed) {
      onboardingRestoreSidebarRef.current = true;
      setSidebarCollapsed(false);
    }
  }, [sidebarCollapsed]);

  const restoreOnboardingLayout = useCallback(() => {
    if (onboardingRestoreSidebarRef.current) {
      onboardingRestoreSidebarRef.current = false;
      setSidebarCollapsed(true);
    }
  }, []);

  const handleStartAppTour = useCallback(() => {
    prepareOnboardingLayout();
    startManualOnboarding();
  }, [prepareOnboardingLayout, startManualOnboarding]);

  const handleBeginOnboarding = useCallback(() => {
    prepareOnboardingLayout();
    beginOnboarding();
  }, [beginOnboarding, prepareOnboardingLayout]);

  const handleCompleteOnboarding = useCallback(() => {
    completeOnboarding();
    restoreOnboardingLayout();
  }, [completeOnboarding, restoreOnboardingLayout]);

  // The league-less tour ends back on the initial screen with the connect prompt.
  const handleFinishPreviewTour = useCallback(() => {
    finishPreviewOnboarding();
    restoreOnboardingLayout();
    applyRoute({ activeTab: 'fantasy', companionView: 'rosters' });
  }, [applyRoute, finishPreviewOnboarding, restoreOnboardingLayout]);

  const handleConnectAfterTour = useCallback(() => {
    handleCompleteOnboarding();
    setLeagueSwitcherOpen(true);
  }, [handleCompleteOnboarding]);

  // Leaving the connect page without a league: end any setup handoff and land
  // on Statistics, which needs no league. Connect League stays in the header.
  const handleContinueWithoutLeague = useCallback(() => {
    if (onboardingPhase !== ONBOARDING_PHASE.idle) handleCompleteOnboarding();
    applyRoute({ activeTab: 'statistics', statisticsView: 'browser' });
  }, [applyRoute, handleCompleteOnboarding, onboardingPhase]);

  // season-schedule.json ships without scores; hydrate it with live ESPN results
  // so Standings, Schedule, and the Game view all read real outcomes.
  const hydratedSeasonSchedule = useSeasonScheduleResults(seasonSchedule);
  const predictionScheduleModel = useMemo(
    () => buildPredictionScheduleModel(hydratedSeasonSchedule, scheduleData?.teams ?? []),
    [hydratedSeasonSchedule, scheduleData],
  );
  const predictionTeams = predictionScheduleModel.teams;
  const predictionSchedule = predictionScheduleModel.schedule;
  // Final games are fixed: Reset seeds them and no prediction can contradict them.
  const completedGameResults = useMemo(
    () => buildCompletedGameResults(predictionSchedule),
    [predictionSchedule],
  );
  const completedRecordBounds = useMemo(
    () => buildCompletedRecordBoundsByTeam(predictionTeams, completedGameResults),
    [predictionTeams, completedGameResults],
  );

  // Data the inline answer resolvers may read. Every field is something the app
  // already holds; a missing one makes the relevant resolver return null and the
  // result falls back to a plain navigation row.
  //
  // Declared here rather than beside the rest of the search state because it
  // depends on the hydrated prediction schedule built just above — referencing
  // that earlier would hit the temporal dead zone on every render.
  const searchLeagueHistory = useMemo(() => {
    if (!hasLeague || !linkedLeagueHistory?.length) return null;
    return {
      entries: linkedLeagueHistory.filter((entry) => Number(entry.season) <= Number(season)),
      players: sleeperPlayers ?? {},
    };
  }, [hasLeague, linkedLeagueHistory, season, sleeperPlayers]);

  const searchAnswerData = useMemo(() => ({
    weeklyStats,
    players: sleeperPlayers,
    scoring: activeScoringSettings,
    fantasyOwnership: searchFantasyOwnership,
    // Team identity (division, conference) and the hydrated schedule, which is
    // everything the standings, scope and team-stat resolvers need. Both are
    // already built for the Statistics and Predictions views; search reads
    // them, and the resolvers derive their own numbers without fetching.
    nflTeams: predictionTeams.length ? predictionTeams : (scheduleData?.teams ?? []),
    nflSchedule: predictionSchedule,
    fantasyLeague: hasLeague
      ? { league, rosters, leagueUsers, getUserDisplayName, myRosterId: myRoster()?.roster_id ?? null }
      : null,
    // The league's own active week, so "last week" means the most recently
    // completed one rather than a calendar guess.
    currentWeek: currentFantasyWeek,
    // Result actions offer Trade only where the Trade tab itself works.
    tradeAvailable: hasLeague && !tradeDisabled,
    // The league's linked seasons, for history answers read from what League
    // History already stored — search never loads history itself.
    leagueHistory: searchLeagueHistory,
  }), [
    activeScoringSettings,
    currentFantasyWeek,
    getUserDisplayName,
    hasLeague,
    league,
    leagueUsers,
    myRoster,
    predictionSchedule,
    predictionTeams,
    rosters,
    scheduleData?.teams,
    searchFantasyOwnership,
    searchLeagueHistory,
    sleeperPlayers,
    tradeDisabled,
    weeklyStats,
  ]);

  useEffect(() => {
    setPredictionSyncActive(activeTab === 'predictions');
  }, [activeTab, setPredictionSyncActive]);

  useEffect(() => {
    if (!predictionSchedule) return;
    setPredictionSyncScheduleFingerprint(predictionSchedule.season, createScheduleFingerprint(predictionSchedule));
  }, [predictionSchedule, setPredictionSyncScheduleFingerprint]);
  const predictionShareState = useMemo(() => {
    const recordCompletion = validatePredictionCompletion({
      records: predictions,
      teams: predictionTeams,
      mode: 'record',
    });
    let advancedGamePicks = {};
    try {
      advancedGamePicks = buildCanonicalGamePicks({ predictions, schedule: predictionSchedule });
    } catch { advancedGamePicks = {}; }
    const advancedCompletion = validatePredictionCompletion({
      records: predictions,
      teams: predictionTeams,
      mode: 'advanced',
      gamePicks: advancedGamePicks,
      schedule: predictionSchedule,
    });
    const playoffs = validatePlayoffPicks({
      playoffPicks,
      records: recordCompletion.records,
      teams: predictionTeams,
    });
    const scheduleReady = Boolean(predictionSchedule) && Number(predictionSeason) === Number(predictionSchedule.season);
    const errors = [...recordCompletion.errors];
    if (!scheduleReady) {
      errors.push(`The ${predictionSeason} schedule is not available yet.`);
    }
    const guidance = recordCompletion.errors[0]
      || (!playoffs.isComplete ? 'Complete all 13 playoff outcomes in Playoffs before creating a share card.' : '')
      || (!scheduleReady ? `The ${predictionSeason} schedule is not available yet.` : '');
    const missingShareCardRequirements = [
      !recordCompletion.isComplete && (recordCompletion.errors[0] || 'Complete all 32 team records in Records.'),
      !playoffs.isComplete && 'Complete all 13 playoff outcomes in Playoffs.',
      !scheduleReady && `Wait for the ${predictionSeason} schedule to be available.`,
    ].filter(Boolean);
    const mode = advancedCompletion.isComplete ? 'advanced' : 'record';
    return {
      mode,
      ready: errors.length === 0,
      shareCardReady: recordCompletion.isComplete && playoffs.isComplete && errors.length === 0,
      missingShareCardRequirements,
      errors,
      guidance,
      capabilities: {
        regularSeasonReady: recordCompletion.isComplete,
        playoffReady: playoffs.isComplete,
        advancedReady: advancedCompletion.isComplete,
        snapshotMode: mode,
      },
    };
  }, [playoffPicks, predictionSchedule, predictionSeason, predictionTeams, predictions]);
  const predictionFlowCapabilities = sharedPredictionEnvelope
    ? { regularSeasonReady: true, playoffReady: true }
    : predictionShareState.capabilities;

  const handlePredictionSeasonView = useCallback((view) => {
    if (view === 'playoffs' && !predictionFlowCapabilities.regularSeasonReady && !sharedPredictionEnvelope && !pendingPredictionShare) {
      setPredictionNavigationNotice('Complete all 32 team records in Records before opening Playoffs.');
      return;
    }
    setPredictionNavigationNotice('');
    navigateSeasonView(view);
  }, [navigateSeasonView, pendingPredictionShare, predictionFlowCapabilities.regularSeasonReady, sharedPredictionEnvelope]);

  useEffect(() => {
    if (!predictionNavigationNotice) return undefined;
    const timeoutId = window.setTimeout(() => setPredictionNavigationNotice(''), 5_000);
    return () => window.clearTimeout(timeoutId);
  }, [predictionNavigationNotice]);

  useEffect(() => {
    const token = pendingPredictionShare;
    if (!token || !predictionTeams.length || !predictionSchedule) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const envelope = await decodePredictionShareUrl(token, {
          scheduleGameIds: getCanonicalScheduleGameIds(predictionSchedule),
          scheduleFingerprint: createScheduleFingerprint(predictionSchedule),
        });
        const sameSchedule = Number(envelope.snapshot.season) === Number(predictionSchedule.season);
        const validation = validatePredictionSnapshot(envelope.snapshot, {
          teams: predictionTeams,
          ...(sameSchedule ? { schedule: predictionSchedule } : {}),
        });
        if (!validation.valid && sameSchedule) throw new Error(validation.errors[0]);
        const sharedPredictions = materializePredictionsFromSnapshot(envelope.snapshot, {
          teams: predictionTeams,
          schedule: sameSchedule ? predictionSchedule : null,
        });
        if (!cancelled) {
          setSharedPredictionEnvelope({
            ...envelope,
            predictions: sharedPredictions,
            historical: !sameSchedule,
          });
          setSharedPredictionError('');
          setPendingPredictionShare('');
        }
      } catch (error) {
        if (!cancelled) {
          setSharedPredictionError(error?.message ?? 'This prediction share link could not be opened.');
          setPendingPredictionShare('');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [pendingPredictionShare, predictionSchedule, predictionTeams]);

  const displayedPredictions = sharedPredictionEnvelope?.predictions ?? predictions;
  const displayedPlayoffPicks = sharedPredictionEnvelope?.snapshot?.playoffPicks ?? playoffPicks;
  const displayedPickMap = useMemo(
    () => buildPredictionPickMap(predictionSchedule?.weeks ?? [], displayedPredictions),
    [displayedPredictions, predictionSchedule],
  );

  const handlePredictionRecordChange = useCallback(({ teamId, record }) => {
    if (!teamId || !record) return;
    const bounds = completedRecordBounds[teamId];
    setManualTeamRecord(
      teamId,
      clampRecordToCompletedResults(record, bounds),
      predictionTeams,
      { lockedGameResults: bounds ? completedGameResults[teamId] : null },
    );
  }, [completedGameResults, completedRecordBounds, predictionTeams, setManualTeamRecord]);

  const handlePredictionGameResultsSave = useCallback(({ teamId, gameResults }) => {
    if (!teamId) return false;
    return setTeamGameResults(teamId, gameResults, predictionTeams);
  }, [predictionTeams, setTeamGameResults]);

  const handlePlayoffPick = useCallback(({ matchupId, winnerId }) => {
    if (!matchupId || !winnerId) return;
    setPlayoffPicks((prev) => {
      const next = prunePlayoffPicksAfterChange(prev, matchupId);
      if (prev[matchupId] === winnerId) {
        delete next[matchupId];
      } else {
        next[matchupId] = winnerId;
      }
      return next;
    });
  }, [setPlayoffPicks]);

  const handleOpenPredictionTeam = useCallback((team) => {
    navigatePredictionTeam(team);
  }, [navigatePredictionTeam]);

  const handleOpenTeamAdvanced = useCallback((teamOrId) => {
    const teamId = typeof teamOrId === 'object' ? teamOrId?.id : teamOrId;
    const team = predictionTeams.find((candidate) => candidate.id === String(teamId ?? '').toUpperCase());
    if (!team) return;
    setExportPreviewOpen(false);
    setPredictionPickMode('advanced');
    navigatePredictionTeam(team);
  }, [navigatePredictionTeam, predictionTeams]);

  const handleBackToAdvancedMode = useCallback(() => {
    setPredictionPickMode('advanced');
    applyRoute({ activeTab: 'predictions', seasonView: 'predictions' });
  }, [applyRoute]);

  const statsRoutePlayerMeta = activeTab === 'statistics' && statisticsView === 'player'
    ? (readHistoryState().statsPlayerMeta ?? null)
    : null;
  const pageShareMetadata = useMemo(() => getPageShareMetadata({
    route: appRoute,
    season: season ?? predictionSeason,
    teams: predictionTeams.length ? predictionTeams : (scheduleData?.teams ?? []),
    playerMeta: statsRoutePlayerMeta,
  }), [appRoute, predictionSeason, predictionTeams, scheduleData?.teams, season, statsRoutePlayerMeta]);

  useEffect(() => {
    applyPageShareMetadata(pageShareMetadata);
  }, [pageShareMetadata]);

  if (loading || !seasonSchedule) {
    return (
      <div className="flex items-center justify-center min-h-screen" style={{ background: 'var(--color-bg)' }}>
        <span className="text-sm" style={{ color: 'var(--color-label-secondary)' }}>Loading…</span>
      </div>
    );
  }

  if (error || !scheduleData) {
    return (
      <div className="flex items-center justify-center min-h-screen" style={{ background: 'var(--color-bg)' }}>
        <span className="text-sm" style={{ color: 'var(--color-accent-red)' }}>{error || 'No data available'}</span>
      </div>
    );
  }

  const predictionCount = getPredictionCount();
  // Reset is useful with no picks once games are final: it fills in real results.
  const canResetPredictions = predictionCount > 0 || Object.keys(completedGameResults).length > 0;
  const progressSummary = getPredictionProgressSummary({
    teams: predictionTeams,
    predictions,
    gameCounts: getGamePredictionCounts(predictionTeams),
    mode: predictionPickMode,
  });
  const completedTeamCount = progressSummary.completedTeams;
  const totalTeams = progressSummary.totalTeams || scheduleData.teams.length;
  const pickedGameCount = progressSummary.pickedGames;
  const totalGames = progressSummary.totalGames;
  const isSeasonComplete = totalTeams > 0 && completedTeamCount === totalTeams;
  const mobileProgressMetric = progressSummary.primary;
  const mobileProgressHasError = mobileProgressMetric.status === 'invalid' || mobileProgressMetric.status === 'excess';
  const shareCardEntryReady = Boolean(sharedPredictionEnvelope) || predictionShareState.shareCardReady;
  const shareCardMissingRequirements = sharedPredictionEnvelope ? [] : predictionShareState.missingShareCardRequirements;

  return (
    <div className={`app-shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      <PushContextSync />
      <a href="#main-content" className="skip-to-content">
        Skip to main content
      </a>

      {/* ── Desktop Sidebar (lg+) ─────────────────────────────── */}
      <Sidebar
        activeTab={activeTab}
        onTabChange={navigateToTab}
        predictionCount={predictionCount}
        canResetPredictions={canResetPredictions}
        completedTeamCount={completedTeamCount}
        totalTeams={totalTeams}
        pickedGameCount={pickedGameCount}
        totalGames={totalGames}
        isSeasonComplete={isSeasonComplete}
        predictionProgress={progressSummary}
        darkMode={darkMode}
        onToggleDarkMode={toggleDarkMode}
        onDisplay={() => setDisplaySettingsOpen(true)}
        onLegal={() => setLegalOpen(true)}
        onNotifications={pushOffered ? () => setNotificationsOpen(true) : null}
        onGuide={() => setGuideOpen(true)}
        onSearchOpen={openSearch}
        onStatsExport={() => setGameWeekExportOpen(true)}
        canExportStats={hasLeague}
        onExportJSON={handleExportJSON}
        onImportJSON={handleImportClick}
        onRandom={handleRandom}
        onAppTour={handleStartAppTour}
        onReset={handleReset}
        onDraftSync={(activeTab === 'draft' || activeTab === 'predictions') && draftSyncEnabled ? handleDraftSync : null}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        onInstall={handleInstall}
        favoriteTeam={favoriteTeam}
        onMyTeam={handleMyTeam}
        onFavoriteTeamClick={favoriteTeam ? () => navigateToStatisticsTeam({ id: favoriteTeam }) : undefined}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapsed}
        leagueDisabled={leagueDisabledForPlatform}
        hiddenTabs={leagueDependentHiddenTabs}
        tradeDisabled={tradeNavDisabled}
        tradeUnreadCount={tradeProposalActions.unreadCount}
      />

      {/* ── Main panel ───────────────────────────────────────── */}
      <div className="app-main">

        {/* Top nav bar — mobile/tablet only, hidden lg+ via CSS */}
        <NavBar
          darkMode={darkMode}
          onToggleDarkMode={toggleDarkMode}
          onMenuOpen={() => setActionSheetOpen(true)}
          onSearchOpen={openSearch}
          seasonSelector={hasLeague && (activeTab === 'fantasy' || activeTab === 'league' || activeTab === 'trade' || activeTab === 'draft') ? (
            <SeasonChip
              season={season}
              seasons={linkedLeagueSeasonOptions}
              seasonSwitching={seasonSwitching}
              onChange={changeSeason}
              compact
            />
          ) : null}
          onConnectLeague={!hasLeague && !LEAGUE_DEPENDENT_TABS.includes(activeTab) ? () => setLeagueSwitcherOpen(true) : null}
          scrolled={contentScrolled}
        />

        {showDraftActivityNotice && (
          <DraftActivityMiniBanner
            draft={activeDraftNoticeDraft}
            leagueName={league?.name}
            leagueId={selectedLeagueId}
            onOpenDraft={navigateToActiveDraft}
          />
        )}

        {/* Season sub-navigation */}
        {activeTab === 'predictions' && (
          <div className="season-subnav">
            {/* Title + progress — shown on mobile (lg+ has this in sidebar) */}
            <div className="season-subnav-header lg:hidden">
              <h1
                className="font-display font-bold"
                style={{ fontSize: '20px', color: 'var(--color-label)', letterSpacing: '0.08em' }}
              >
                {predictionSeason} SEASON
              </h1>
              <span
                className="text-xs font-bold tabular-nums px-2 py-0.5 rounded"
                style={{
                  background: mobileProgressMetric.status === 'complete' ? 'rgba(46,213,120,0.12)' : 'var(--color-fill)',
                  color: mobileProgressHasError
                    ? 'var(--color-accent-red)'
                    : mobileProgressMetric.status === 'complete'
                      ? 'var(--color-accent-green)'
                      : 'var(--color-label-secondary)',
                }}
              >
                {mobileProgressMetric.label} {mobileProgressMetric.value}/{mobileProgressMetric.total}
                {mobileProgressMetric.status === 'complete' && ' ✓'}
                {mobileProgressMetric.status === 'invalid' && ' · Invalid'}
              </span>
            </div>
            <div className="companion-subnav-row">
              <div className="min-w-0 flex-1">
                <SeasonSubNav
                  activeView={seasonView}
                  onViewChange={handlePredictionSeasonView}
                  playoffsEnabled={predictionFlowCapabilities.regularSeasonReady}
                />
              </div>
              {!hasLeague && (
                <div className="hidden lg:flex items-center shrink-0 pb-[9px]">
                  <LeagueContextHeader
                    league={null}
                    season={season}
                    onSwitchLeague={() => setLeagueSwitcherOpen(true)}
                    className="flex items-center gap-2"
                  />
                </div>
              )}
            </div>
            {predictionNavigationNotice && <p className="predictions-navigation-notice" role="status" aria-live="polite">{predictionNavigationNotice}</p>}
          </div>
        )}

        {/* Fantasy sub-navigation */}
        {activeTab === 'fantasy' && (hasLeague || liveSandboxRoute) && (
          <div className="season-subnav league-subnav">
            <div className="companion-subnav-row">
              <div className="min-w-0 flex-1">
                <CompanionSubNav activeView={companionView} onViewChange={navigateCompanionView} />
              </div>
              {/* Desktop: shares the row with the tabs, aligned with tab text */}
              <div className="hidden lg:flex items-center shrink-0 pb-[9px]">
                <LeagueContextHeader
                  league={league}
                  season={season}
                  changeSeason={changeSeason}
                  seasonSwitching={seasonSwitching}
                  seasonOptions={linkedLeagueSeasonOptions}
                  onSwitchLeague={() => setLeagueSwitcherOpen(true)}
                  className="flex items-center gap-2"
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'league' && hasLeague && (
          <div className="season-subnav league-subnav">
            <div className="companion-subnav-row">
              <div className="min-w-0 flex-1">
                <LeagueSubNav activeView={leagueView} onViewChange={navigateLeagueView} />
              </div>
              <div className="hidden lg:flex items-center shrink-0 pb-[9px]">
                <LeagueContextHeader
                  league={league}
                  season={season}
                  changeSeason={changeSeason}
                  seasonSwitching={seasonSwitching}
                  seasonOptions={linkedLeagueSeasonOptions}
                  onSwitchLeague={() => setLeagueSwitcherOpen(true)}
                  className="flex items-center gap-2"
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'trade' && hasLeague && !tradeNavDisabled && (
          <div className="season-subnav league-subnav">
            <div className="companion-subnav-row">
              <div className="min-w-0 flex-1">
                <TradeSubNav activeView={tradeView} onViewChange={navigateTradeView} onViewIntent={prewarmTradeView} unreadCount={tradeProposalActions.unreadCount} />
              </div>
              {/* Desktop: shares the row with the tabs, aligned with tab text */}
              <div className="hidden lg:flex items-center shrink-0 pb-[9px]">
                <LeagueContextHeader
                  league={league}
                  season={season}
                  changeSeason={changeSeason}
                  seasonSwitching={seasonSwitching}
                  seasonOptions={linkedLeagueSeasonOptions}
                  onSwitchLeague={() => setLeagueSwitcherOpen(true)}
                  className="flex items-center gap-2"
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'scout' && (
          <div className="season-subnav">
            <div className="companion-subnav-row">
              <div className="min-w-0 flex-1">
                <ScoutSubNav activeView={scoutView} onViewChange={navigateScoutView} />
              </div>
              {!hasLeague && (
                <div className="hidden lg:flex items-center shrink-0 pb-[9px]">
                  <LeagueContextHeader
                    league={null}
                    season={season}
                    onSwitchLeague={() => setLeagueSwitcherOpen(true)}
                    className="flex items-center gap-2"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'draft' && hasLeague && draftView && (
          <div className="season-subnav league-subnav">
            <div className="companion-subnav-row">
              <div className="min-w-0 flex-1">
                <DraftSubNav
                  activeView={draftView}
                  onViewChange={navigateDraftView}
                  resultsLabel={draftResultsPresentation.label}
                />
              </div>
              <div className="hidden lg:flex items-center shrink-0 pb-[9px]">
                <LeagueContextHeader
                  league={league}
                  season={season}
                  changeSeason={changeSeason}
                  seasonSwitching={seasonSwitching}
                  seasonOptions={linkedLeagueSeasonOptions}
                  onSwitchLeague={() => setLeagueSwitcherOpen(true)}
                  className="flex items-center gap-2"
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'statistics' && (
          <div className="season-subnav">
            <div className="companion-subnav-row">
              <div className="min-w-0 flex-1">
                <StatisticsSubNav
                  activeView={['schedule', 'scores', 'standings', 'playoffs'].includes(statisticsView) ? statisticsView : 'stats'}
                  onViewChange={navigateStatisticsSubView}
                />
              </div>
              {!hasLeague && (
                <div className="hidden lg:flex items-center shrink-0 pb-[9px]">
                  <LeagueContextHeader
                    league={null}
                    season={season}
                    onSwitchLeague={() => setLeagueSwitcherOpen(true)}
                    className="flex items-center gap-2"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Scoring override banner — frozen above scroll area */}
        {activeTab === 'fantasy' && hasLeague && companionView !== 'scoring' && (
          <ScoringOverrideBanner preserveContentScrollDuringUpdate={preserveContentScrollDuringUpdate} />
        )}

        {/* ── Content area ─────────────────────────────────── */}
        <main
          id="main-content"
          tabIndex={-1}
          ref={contentAreaRef}
          className={[
            'content-area lg:px-8 pt-4 lg:pt-6',
            activeTab === 'draft' ? 'content-area--draft' : '',
            activeTab === 'draft' && draftView === 'war-room' ? 'content-area--draft-war-room' : '',
            activeTab === 'draft' && draftView === 'results' ? 'content-area--draft-results' : '',
            activeTab === 'draft' && draftView === 'my-board' ? 'content-area--draft-board' : '',
          ].filter(Boolean).join(' ')}
          onScroll={(e) => setContentScrolled(e.currentTarget.scrollTop > 2)}
        >

          {activeTab === 'predictions' && (
            <Suspense fallback={<SectionLoading label="Loading predictions" />}>
              <PredictionSyncNotice
                status={predictionSyncStatus}
                conflict={predictionSyncConflict}
                onResolve={resolvePredictionSyncConflict}
              />
              {(sharedPredictionEnvelope || sharedPredictionError || predictionImportBackup) && (
                <div className="page-frame-data mb-4 px-1">
                  {sharedPredictionEnvelope && (
                    <div className="rounded-lg px-4 py-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center" style={{ background: 'var(--color-fill-tertiary)', border: '1px solid var(--color-separator)' }}>
                      <div className="min-w-0 w-full sm:flex-1">
                        <strong className="block text-sm" style={{ color: 'var(--color-label)' }}>
                          Shared by {sharedPredictionEnvelope.snapshot.manager.displayName} · @{sharedPredictionEnvelope.snapshot.manager.username}
                        </strong>
                        <span className="text-xs" style={{ color: 'var(--color-label-secondary)' }}>
                          {sharedPredictionEnvelope.snapshot.season} season · {sharedPredictionEnvelope.historical ? 'Read-only historical snapshot' : 'Your local picks are unchanged'}
                        </span>
                      </div>
                      <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-3">
                        {!sharedPredictionEnvelope.historical && (
                          <button
                            type="button"
                            className="col-span-2 inline-flex min-h-11 items-center justify-center rounded px-3 py-2 text-xs font-bold sm:col-auto sm:min-h-0"
                            style={{ background: 'var(--color-signature)', color: 'var(--color-signature-fg)' }}
                            onClick={() => {
                              if (!window.confirm('Replace your current predictions with this shared snapshot? Your current picks will be available to restore.')) return;
                              importPredictions(sharedPredictionEnvelope.predictions, {
                                season: sharedPredictionEnvelope.snapshot.season,
                                playoffPicks: sharedPredictionEnvelope.snapshot.playoffPicks,
                              });
                              setSharedPredictionEnvelope(null);
                              window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
                            }}
                          >
                            Save as my predictions
                          </button>
                        )}
                        {!sharedPredictionEnvelope.historical && <button type="button" className="inline-flex min-h-11 items-center justify-center px-3 py-2 text-xs font-bold sm:min-h-0" style={{ color: 'var(--color-accent)' }} onClick={() => setExportPreviewOpen(true)}>Open share card</button>}
                        <button type="button" className={`${sharedPredictionEnvelope.historical ? 'col-span-2' : ''} inline-flex min-h-11 items-center justify-center px-3 py-2 text-xs font-bold sm:min-h-0`} style={{ color: 'var(--color-accent)' }} onClick={() => {
                          setSharedPredictionEnvelope(null);
                          window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
                        }}>Dismiss</button>
                      </div>
                    </div>
                  )}
                  {sharedPredictionError && <p className="m-0 text-center text-sm" role="alert" style={{ color: 'var(--color-accent-red)' }}>{sharedPredictionError}</p>}
                  {!sharedPredictionEnvelope && predictionImportBackup && (
                    <div className="mt-2 flex items-center justify-center gap-3 text-sm" style={{ color: 'var(--color-label-secondary)' }}>
                      <span>Previous predictions are available to restore.</span>
                      <button type="button" className="font-bold" style={{ color: 'var(--color-accent)' }} onClick={restorePredictionImportBackup}>Restore previous picks</button>
                    </div>
                  )}
                </div>
              )}
              {!sharedPredictionEnvelope?.historical && (
                <div className="predictions-share-entry page-frame-data">
                  <div className="predictions-share-entry__copy">
                    <p className="predictions-eyebrow">Prediction cards</p>
                    <strong>Turn your season call into a share card</strong>
                    <span id="prediction-share-card-requirements">{shareCardEntryReady
                      ? 'Your Records and playoff bracket are ready to share.'
                      : `Still needed: ${shareCardMissingRequirements.join(' · ') || 'Complete your Records and playoff bracket.'}`}</span>
                  </div>
                  <button
                    type="button"
                    data-tour="prediction-share-card"
                    onClick={handleExportImage}
                    disabled={!shareCardEntryReady}
                    aria-describedby={!shareCardEntryReady ? 'prediction-share-card-requirements' : undefined}
                  >
                    Create Share Card
                  </button>
                </div>
              )}
              <PredictionsRedesign
                teams={predictionTeams}
                scheduleData={predictionSchedule}
                seasonView={seasonView}
                pickMode={sharedPredictionEnvelope?.snapshot?.mode ?? predictionPickMode}
                onPickModeChange={sharedPredictionEnvelope ? undefined : setPredictionPickMode}
                selectedTeamId={predictionsTeamId}
                picks={displayedPickMap}
                predictions={displayedPredictions}
                onRecordChange={sharedPredictionEnvelope ? undefined : handlePredictionRecordChange}
                recordBounds={completedRecordBounds}
                onSaveTeamGameResults={sharedPredictionEnvelope ? undefined : handlePredictionGameResultsSave}
                playoffPicks={displayedPlayoffPicks}
                onPlayoffPick={sharedPredictionEnvelope ? undefined : handlePlayoffPick}
                onOpenTeam={sharedPredictionEnvelope ? undefined : handleOpenPredictionTeam}
                onBackToAdvancedMode={sharedPredictionEnvelope ? undefined : handleBackToAdvancedMode}
                regularSeasonReady={predictionFlowCapabilities.regularSeasonReady}
                playoffReady={predictionFlowCapabilities.playoffReady}
                onOpenPlayoffs={() => handlePredictionSeasonView('playoffs')}
                onBackToPicks={() => handlePredictionSeasonView('predictions')}
              />
            </Suspense>
          )}

          {activeTab === 'statistics' && statisticsView === 'schedule' && (
            <Suspense fallback={<SectionLoading label="Loading schedule" />}>
              <StatisticsSchedule
                teams={predictionTeams}
                scheduleData={predictionSchedule}
                mode={statisticsScheduleMode}
                week={statisticsScheduleWeek}
                teamId={statisticsScheduleTeamId}
                filter={statisticsScheduleFilter}
                gameId={appRoute.statisticsScheduleGameId}
                onRouteChange={updateStatisticsScheduleRoute}
                onViewGameStats={navigateToStatisticsGame}
                onOpenDefenses={hasLeague ? navigateToMatchupDefenses : null}
                onOpenPlayer={navigateScheduleMatchupPlayer}
              />
            </Suspense>
          )}

          {activeTab === 'statistics' && statisticsView === 'scores' && (
            <Suspense fallback={<SectionLoading label="Loading scores" />}>
              <StatisticsScores
                leagueId={selectedLeagueId}
                tourDemoMode={tourDemoMode}
                routeSeason={statisticsScoresSeason}
                routePhase={statisticsScoresPhase}
                routeWeek={statisticsScoresWeek}
                routeGameId={statisticsScoresGameId}
                routeSection={statisticsScoresSection}
                routePlayerGroup={statisticsScoresPlayerGroup}
                routePlayerId={statisticsScoresPlayerId}
                routeAwayTeamId={statisticsScoresAwayTeamId}
                routeHomeTeamId={statisticsScoresHomeTeamId}
                onRouteChange={updateStatisticsScoresRoute}
                onOpenPlayer={(player) => navigateToStatisticsPlayer(player, { backLabel: 'Game', backRoute: appRoute })}
                onOpenTeam={navigateToStatisticsTeam}
              />
            </Suspense>
          )}

          {activeTab === 'statistics' && statisticsView === 'standings' && (
            <Suspense fallback={<SectionLoading label="Loading standings" />}>
              <StatisticsStandings
                teams={predictionTeams}
                scheduleData={predictionSchedule}
                routeSeason={statisticsStandingsSeason}
                onSeasonChange={(nextSeason) => applyRoute({ ...appRoute, statisticsStandingsSeason: nextSeason })}
                onOpenSchedule={navigateToStatisticsScheduleTeam}
                onOpenTeam={navigateToStatisticsTeam}
              />
            </Suspense>
          )}

          {activeTab === 'statistics' && statisticsView === 'playoffs' && (
            <Suspense fallback={<SectionLoading label="Loading playoff picture" />}>
              <StatisticsPlayoffPicture
                teams={predictionTeams}
                scheduleData={predictionSchedule}
                onOpenSchedule={navigateToStatisticsScheduleTeam}
              />
            </Suspense>
          )}

          {activeTab === 'statistics' && !['schedule', 'scores', 'standings', 'playoffs'].includes(statisticsView) && (
            <Suspense fallback={<SectionLoading label="Loading statistics" />}>
            <PlayerBrowser
              teams={scheduleData.teams}
              darkMode={darkMode}
              statsView={statisticsView}
              selectedTeamId={statisticsTeamId}
              selectedPlayerId={statisticsPlayerId}
              selectedPlayerMeta={statsRoutePlayerMeta}
              selectedPlayerMode={statisticsMode}
              routeSeason={statisticsSeason}
              onSeasonChange={(nextSeason) => applyRoute({ ...appRoute, statisticsSeason: nextSeason })}
              leagueSeason={season}
              navBack={statsNavBack}
              onNavigateHome={navigateToStatisticsHome}
              onNavigateTeam={navigateToStatisticsTeam}
              onNavigatePlayer={navigateToStatisticsPlayer}
              onOpenPlayerBySleeperId={navigateStatisticsPlayerBySleeperId}
              onViewSchedule={navigateToStatisticsScheduleTeam}
              onViewGameStats={navigateToStatisticsGame}
              onPlayerModeChange={updateStatisticsMode}
              onOpenFantasyTeam={openFantasyTeamFromStats}
              tradeDisabled={tradeDisabled}
              tradeDisabledTitle={tradeDisabledTitle}
              onBuildTrade={(initialTrade) => {
                if (tradeDisabled) return;
                applyRoute({
                  activeTab: 'trade',
                  tradeView: initialTrade?.view ?? 'agent',
                  tradePlayerId: initialTrade?.sleeperId,
                  tradeSide: initialTrade?.side,
                  tradePartnerRosterId: initialTrade?.partnerRosterId,
                  tradeOtherPlayerId: initialTrade?.otherSleeperId,
                });
              }}
            />
            </Suspense>
          )}

          {activeTab === 'scout' && (
            <Suspense fallback={<SectionLoading label="Loading scout" />}>
              <ScoutTab view={scoutView} onViewChange={navigateScoutView} />
            </Suspense>
          )}

          {tourPreviewActive && LEAGUE_DEPENDENT_TABS.includes(activeTab) && (
            <Suspense fallback={<SectionLoading label="Loading preview" />}>
              <TourFantasyPreview tab={activeTab} />
            </Suspense>
          )}

          {(activeTab === 'fantasy' || activeTab === 'league') && !hasLeague && !tourPreviewActive && !liveSandboxRoute && (
            <Suspense fallback={<SectionLoading label="Loading connect" />}>
              <CompanionConnect onContinueWithoutLeague={handleContinueWithoutLeague} />
            </Suspense>
          )}

          {activeTab === 'trade' && !hasLeague && !tourPreviewActive && !tradeShareToken && (
            <Suspense fallback={<SectionLoading label="Loading connect" />}>
              <CompanionConnect onContinueWithoutLeague={handleContinueWithoutLeague} />
            </Suspense>
          )}

          {activeTab === 'draft' && !hasLeague && !tourPreviewActive && (
            <Suspense fallback={<SectionLoading label="Loading connect" />}>
              <CompanionConnect onContinueWithoutLeague={handleContinueWithoutLeague} />
            </Suspense>
          )}

          {activeTab === 'trade' && !tradeNavDisabled && tradeSeasonUnavailable && tradeView !== 'history' && (
            <SeasonHintBanner
              capability="current-only"
              feature="Trade"
              currentSeason={currentLeagueSeason}
              className="mx-4 mb-3"
            />
          )}

          {activeTab === 'trade' && !tradeNavDisabled && !tradeSeasonUnavailable && tradeShareToken && (
            <Suspense fallback={<SectionLoading label="Loading shared trade" />}>
              <TradeShareLanding
                shareToken={tradeShareToken}
                sharedData={sharedTradeData}
                loading={sharedTradeLoading}
                error={sharedTradeError}
                canClaim={sharedTradeParticipant}
                claimLoading={sharedTradeClaimLoading}
                onClaim={claimSharedTrade}
                onOpenProposals={openTradeProposals}
                viewerUserId={sleeperUser?.user_id}
                onOpenPlayer={openTradeProposalPlayer}
              />
            </Suspense>
          )}

          {activeTab === 'trade' && hasLeague && !tradeNavDisabled && (!tradeSeasonUnavailable || tradeView === 'history') && !tradeShareToken && (
            <Suspense fallback={<SectionLoading label="Loading Trade" />}>
              {tradeView === 'inbox' ? (
                <TradeInbox
                  inbox={tradeProposalActions.inbox}
                  userId={sleeperUser?.user_id}
                  onAccept={(proposal) => handleTradeAction(tradeProposalActions.accept, proposal.id)}
                  onCounter={startTradeCounter}
                  onDecline={(proposal) => handleTradeAction(tradeProposalActions.decline, proposal.id)}
                  onWithdraw={(proposal) => handleTradeAction(tradeProposalActions.withdraw, proposal.id)}
                  onReconcile={(proposal) => handleTradeAction(tradeProposalActions.reconcile, proposal.id)}
                  onMarkDone={(proposal) => handleTradeAction(tradeProposalActions.markDone, proposal.id)}
                  onMarkRead={(event) => handleTradeAction(tradeProposalActions.markRead, event.id)}
                  busyProposalId={tradeCounterLoading ? tradeCounterProposalId : null}
                  loading={tradeProposalActions.loading}
                  error={tradeCounterError || tradeProposalActions.error}
                  onOpenPlayer={openTradeProposalPlayer}
                />
              ) : tradeView === 'history' ? (
                <TradeHistory
                  onViewPlayer={(sleeperId) => {
                    void navigateToCompanionSleeperPlayer(sleeperId, 'Trade History');
                  }}
                />
              ) : (
                <CompanionTrade
                initialPlayer={tradeInitPlayer}
                initialTradeProposal={pendingTradeProposal}
                onConsumeInitialTradeProposal={() => setPendingTradeProposal(null)}
                tradeProposalActions={tradeProposalActions}
                onConsumeInitialPlayer={() => applyRoute({
                  activeTab: 'trade',
                  tradeView,
                }, { replace: true })}
                onViewPlayer={(id, meta) => {
                  navigateToStatisticsPlayer({ id, ...meta }, {
                    backLabel: 'Trade',
                    backRoute: {
                      activeTab: 'trade',
                      tradeView,
                    },
                  });
                }}
                onOpenWaiver={(position) => {
                  if (!position) return;
                  applyRoute({
                    activeTab: 'fantasy',
                    companionView: 'rankings',
                    rankingsPosition: position,
                    rankingsSort: 'projected',
                    rankingsUnrosteredOnly: true,
                  });
                }}
                prewarmAnalytics={tradeAnalyticsPrewarmRequested}
                view={tradeView}
                onViewChange={navigateTradeView}
              />
              )}
            </Suspense>
          )}

          {(hasLeague || liveSandboxRoute) && (
            <>
              <FantasyTabPanel key={`${fantasyPanelScope}:rosters`} active={activeTab === 'fantasy' && companionView === 'rosters'}>
                <Suspense fallback={<SectionLoading label="Loading Rosters" />}>
                  <CompanionLeague
                    routeState={leagueRouteState}
                    onRouteStateChange={(nextState) => updateCompanionRoute({
                      companionView: 'rosters',
                      leagueSubview: nextState.subView ?? 'roster',
                      leagueRosterId: nextState.rosterId ?? null,
                    }, { replace: true })}
                    onViewPlayer={(playerOrMeta, playerMeta) => {
                      const resolvedMeta = playerMeta ?? (typeof playerOrMeta === 'object' ? playerOrMeta : null);
                      const sleeperId = resolvedMeta?.sleeperId ?? playerOrMeta;
                      navigateToCompanionSleeperPlayer(sleeperId, 'Rosters', resolvedMeta);
                    }}
                    onTradePlayer={(sleeperId, partnerRosterId, side = 'get') => {
                      if (tradeDisabled) return;
                      applyRoute({
                        activeTab: 'trade',
                        tradeView: 'agent',
                        tradePlayerId: sleeperId,
                        tradeSide: side,
                        tradePartnerRosterId: partnerRosterId,
                      });
                    }}
                    tradeDisabled={tradeDisabled}
                    tradeDisabledTitle={tradeDisabledTitle}
                  />
                </Suspense>
              </FantasyTabPanel>
              <FantasyTabPanel key={`${fantasyPanelScope}:rankings`} active={activeTab === 'fantasy' && companionView === 'rankings'}>
                <Suspense fallback={<SectionLoading label="Loading Rankings" />}>
                  <CompanionRankings
                    positionFilter={rankingsPosition}
                    rosterFilter={rankingsRosterId}
                    queryFilter={appRoute.rankingsQuery}
                    nflTeamFilter={appRoute.rankingsNflTeams}
                    sortFilter={appRoute.rankingsSort ?? 'season'}
                    sortDirFilter={appRoute.rankingsSortDir ?? 'desc'}
                    valueModeFilter={appRoute.rankingsValueMode ?? 'fantasy'}
                    rankScopeFilter={appRoute.rankingsRankScope ?? 'overall'}
                    unrosteredOnlyFilter={appRoute.rankingsUnrosteredOnly ?? false}
                    onRouteStateChange={updateRankingsRoute}
                    onViewPlayer={(playerOrMeta, playerMeta) => {
                      const resolvedMeta = playerMeta ?? (typeof playerOrMeta === 'object' ? playerOrMeta : null);
                      const sleeperId = resolvedMeta?.sleeperId ?? playerOrMeta;
                      navigateToCompanionSleeperPlayer(sleeperId, 'Rankings', resolvedMeta);
                    }}
                  />
                </Suspense>
              </FantasyTabPanel>
              <FantasyTabPanel key={`${fantasyPanelScope}:matchups`} active={activeTab === 'fantasy' && companionView === 'matchups'}>
                  <Suspense fallback={<SectionLoading label="Loading Matchup" />}>
                    <CompanionMatchup
                      isActive={activeTab === 'fantasy' && companionView === 'matchups'}
                      onOpenHistoricalMatchup={openHistoricalMatchup}
                      initialWeekRequest={matchupInitRequest}
                      seasonSchedule={hydratedSeasonSchedule}
                      selectedWeek={appRoute.matchupWeek ?? null}
                      onWeekChange={(week) => updateCompanionRoute({
                        companionView: 'matchups',
                        matchupWeek: week,
                      }, { replace: true })}
                      selectedRosterId={appRoute.matchupRosterId ?? null}
                      onSelectedRosterChange={(rosterId) => updateCompanionRoute({
                        companionView: 'matchups',
                        matchupRosterId: rosterId ?? null,
                      }, { replace: true })}
                      onConsumeInitialWeekRequest={() => updateCompanionRoute({
                        companionView: 'matchups',
                        matchupWeek: appRoute.matchupWeek ?? null,
                        matchupPlayerId: null,
                      }, { replace: true })}
                      onOpenInjuries={openFantasyInjuriesPlayer}
                      onViewScheduleGame={navigateToStatisticsScheduleGame}
                      onViewScoresGame={navigateToStatisticsGame}
                      onViewPlayer={(id, meta, options = {}) => {
                        navigateToStatisticsPlayer({ id, ...meta }, {
                          backLabel: 'Matchups',
                          backRoute: appRoute,
                          mode: options.mode ?? STATISTICS_MODES.FANTASY,
                        });
                      }}
                    />
                  </Suspense>
              </FantasyTabPanel>
              <FantasyTabPanel key={`${fantasyPanelScope}:schedule`} active={activeTab === 'fantasy' && companionView === 'schedule'}>
                <Suspense fallback={<SectionLoading label="Loading Schedule" />}>
                  <CompanionSchedule
                    key={`${selectedLeagueId ?? 'none'}:${season ?? 'none'}`}
                    mode={appRoute.scheduleMode ?? 'season'}
                    week={appRoute.scheduleWeek}
                    rosterId={appRoute.scheduleRosterId}
                    onModeChange={(mode) => updateCompanionRoute({
                      companionView: 'schedule',
                      scheduleMode: mode,
                      scheduleWeek: null,
                    }, { replace: true })}
                    onWeekChange={(week) => updateCompanionRoute({
                      companionView: 'schedule',
                      scheduleWeek: week,
                    }, { replace: true })}
                    onRosterChange={(rosterId) => updateCompanionRoute({
                      companionView: 'schedule',
                      scheduleRosterId: rosterId,
                    }, { replace: true })}
                    onOpenWeek={(week, rosterId = null) => applyRoute({
                      activeTab: 'fantasy',
                      companionView: 'matchups',
                      matchupWeek: week,
                      matchupRosterId: rosterId != null ? String(rosterId) : null,
                    })}
                  />
                </Suspense>
              </FantasyTabPanel>
              <FantasyTabPanel key={`${fantasyPanelScope}:injuries`} active={activeTab === 'fantasy' && companionView === 'injuries'}>
                <Suspense fallback={<SectionLoading label="Loading Injuries" />}>
                  <CompanionInjuries
                    key={`${selectedLeagueId ?? 'none'}:${season ?? 'none'}`}
                    initialPlayerId={appRoute.injuriesPlayerId}
                    onClearPlayerTarget={() => updateCompanionRoute({
                      companionView: 'injuries',
                      injuriesPlayerId: null,
                    }, { replace: true })}
                  />
                </Suspense>
              </FantasyTabPanel>
              <FantasyTabPanel key={`${fantasyPanelScope}:heatmap`} active={activeTab === 'fantasy' && companionView === 'heatmap'}>
                <Suspense fallback={<SectionLoading label="Loading Heatmap" />}>
                  <CompanionHeatmap
                    routeState={heatmapRouteState}
                    onRouteStateChange={scheduleHeatmapRouteUpdate}
                    onViewPlayer={(id, meta) => {
                      rememberPlayerDashboardTab('seasons');
                      navigateToStatisticsPlayer({ id, ...meta }, {
                        backLabel: 'Heatmap',
                        backRoute: appRoute,
                        mode: STATISTICS_MODES.FANTASY,
                      });
                    }}
                  />
                </Suspense>
              </FantasyTabPanel>
              <FantasyTabPanel key={`${fantasyPanelScope}:defenses`} active={activeTab === 'fantasy' && companionView === 'defenses'}>
                <Suspense fallback={<SectionLoading label="Loading Defense" />}>
                  <CompanionDefense
                    routeState={defenseRouteState}
                    pinnedTeams={appRoute.defensePinnedTeams ? appRoute.defensePinnedTeams.split(',') : []}
                    returnMatchup={appRoute.defenseReturnGameId && appRoute.defenseReturnTeamId
                      ? { teamId: appRoute.defenseReturnTeamId, gameId: appRoute.defenseReturnGameId }
                      : null}
                    onReturnToMatchup={returnToScheduleMatchup}
                    onOpenTeamSchedule={navigateToStatisticsScheduleTeam}
                    onViewPlayer={(sleeperId) => {
                      void navigateToCompanionSleeperPlayer(sleeperId, 'Defenses');
                    }}
                    onClearMatchup={() => updateCompanionRoute({
                      companionView: 'defenses',
                      defensePinnedTeams: null,
                      defenseReturnGameId: null,
                      defenseReturnTeamId: null,
                    }, { replace: true })}
                    onRouteStateChange={(nextState) => updateCompanionRoute({
                      companionView: 'defenses',
                      defenseMode: nextState.mode,
                      defensePosition: nextState.position,
                      defenseStat: nextState.stat,
                      defenseSort: nextState.sort,
                      defenseDir: nextState.dir,
                      defenseQuery: nextState.query || null,
                    }, { replace: true })}
                  />
                </Suspense>
              </FantasyTabPanel>
              <FantasyTabPanel key={`${fantasyPanelScope}:scoring`} active={activeTab === 'fantasy' && companionView === 'scoring'}>
                <Suspense fallback={<SectionLoading label="Loading Scoring" />}>
                  <CompanionScoring />
                </Suspense>
              </FantasyTabPanel>
            </>
          )}

          {activeTab === 'league' && hasLeague && (
            <>
              {leagueView === 'standings' && (
                <Suspense fallback={<SectionLoading label="Loading Standings" />}>
                  <CompanionStandings
                    onOpenRoster={(rosterId) => openFantasyTeamFromStats({ rosterId })}
                    onOpenMatchup={(rosterId) => openFantasyTeamFromStats({ rosterId, view: 'matchup' })}
                  />
                </Suspense>
              )}
              {leagueView === 'history' && (
                <Suspense fallback={<SectionLoading label="Loading League History" />}>
                  <CompanionHistory
                    onOpenMatchup={openHistoricalMatchup}
                  />
                </Suspense>
              )}
              {leagueView === 'activity' && (
                <Suspense fallback={<SectionLoading label="Loading League Activity" />}>
                  <CompanionActivity
                    onViewPlayer={(sleeperId) => {
                      void navigateToCompanionSleeperPlayer(sleeperId, 'League Activity');
                    }}
                  />
                </Suspense>
              )}
            </>
          )}

          {activeTab === 'draft' && hasLeague && (
            draftLeagueSelectionReady ? (
              draftView ? (
                <Suspense fallback={<SectionLoading label="Loading Draft" />}>
                  <DraftAssistant
                    key={`${selectedLeagueId}:${season}`}
                    view={draftView}
                    sleeperDraftId={draftSleeperDraftId}
                    onViewPlayer={navigateDraftPlayerToStatistics}
                    tourDemoMode={tourDemoMode}
                  />
                </Suspense>
              ) : <SectionLoading label="Loading Draft" />
            ) : (
              <SectionLoading label={`Switching to ${seasonSwitching ?? season} league year`} />
            )
          )}
        </main>

        {/* Bottom tab bar — mobile/tablet only, hidden lg+ via CSS */}
        <BottomTabBar
          activeTab={activeTab}
          onTabChange={navigateToTab}
          tradeDisabled={tradeNavDisabled}
          tradeUnreadCount={tradeProposalActions.unreadCount}
          leagueDisabled={leagueDisabledForPlatform}
          hiddenTabs={leagueDependentHiddenTabs}
        />
      </div>

      {statsDrilldownPending && (
        <RouteLoadingOverlay label={statsDrilldownPending.label} />
      )}

      {/* ── Global search palette (Cmd/Ctrl+K) ───────────────── */}
      {searchOpen && (
        <Suspense fallback={<ModalLoading label="Loading search" />}>
          <GlobalSearchPalette
            index={searchIndex}
            status={searchStatus}
            darkMode={darkMode}
            onClose={closeSearch}
            onNavigate={handleSearchNavigate}
            onCommand={handleSearchCommand}
            onSelectPlayerId={handleSearchSelectPlayerId}
            onRoute={handleSearchRoute}
            answerData={searchAnswerData}
            notice={searchNotice}
            onClearNotice={() => setSearchNotice(null)}
            resolvingId={searchResolvingId}
            recents={searchRecents}
            onRecordSearch={recordSearch}
            onClearRecents={clearSearchRecents}
            liveLeagueId={hasLeague ? selectedLeagueId : null}
          />
        </Suspense>
      )}

      {/* ── Action Sheet (mobile menu) ───────────────────────── */}
      {actionSheetOpen && (
        <ActionSheet
          onClose={() => setActionSheetOpen(false)}
          predictionCount={predictionCount}
          canResetPredictions={canResetPredictions}
          predictionProgress={progressSummary}
          activeTab={activeTab}
          onGuide={() => { setGuideOpen(true); setActionSheetOpen(false); }}
          onDisplay={() => {
            setActionSheetOpen(false);
            setDisplaySettingsOpen(true);
          }}
          onLegal={() => {
            setActionSheetOpen(false);
            setLegalOpen(true);
          }}
          onNotifications={pushOffered ? () => {
            setActionSheetOpen(false);
            setNotificationsOpen(true);
          } : null}
          onExportJSON={handleExportJSON}
          onImportJSON={handleImportClick}
          onAppTour={handleStartAppTour}
          onStatsExport={() => {
            setActionSheetOpen(false);
            setGameWeekExportOpen(true);
          }}
          canExportStats={hasLeague}
          onRandom={handleRandom}
          onReset={handleReset}
          onInstall={isInstallable && !isInstalled ? handleInstall : null}
          onMyTeam={handleMyTeam}
          favoriteTeam={favoriteTeam}
          league={hasLeague && (activeTab === 'fantasy' || activeTab === 'league' || activeTab === 'trade' || activeTab === 'draft') ? league : null}
          leagueSeason={season}
          leagueSeasonOptions={linkedLeagueSeasonOptions}
          leagueSeasonSwitching={seasonSwitching}
          onLeagueSeasonChange={changeSeason}
          hasLeague={hasLeague}
          onSwitchLeague={() => {
            setActionSheetOpen(false);
            setLeagueSwitcherOpen(true);
          }}
          onDraftSync={draftSyncEnabled ? handleDraftSync : null}
        />
      )}

      {/* ── Update banner + What's New tour ───────────────────── */}
      {needRefresh && <UpdateBanner onInstall={applyUpdate} />}
      {!needRefresh && onboardingPhase === ONBOARDING_PHASE.welcome && !tourActive && (
        <Suspense fallback={null}>
          <OnboardingWelcomeModal
            hasLeague={hasLeague}
            onBegin={handleBeginOnboarding}
            onDismiss={handleCompleteOnboarding}
          />
        </Suspense>
      )}
      {!needRefresh && onboardingPhase === ONBOARDING_PHASE.tour && (
        <Suspense fallback={null}>
          <TourOverlay
            key={hasLeague ? 'league' : 'preview'}
            entries={hasLeague ? ONBOARDING_TOUR : ONBOARDING_PREVIEW_TOUR}
            navigate={applyRoute}
            currentRoute={appRoute}
            context={{ tourViewport: window.innerWidth < 1024 ? 'mobile' : 'desktop' }}
            onFinish={hasLeague ? handleCompleteOnboarding : handleFinishPreviewTour}
          />
        </Suspense>
      )}
      {!needRefresh && onboardingPhase === ONBOARDING_PHASE.connect && !hasLeague && (
        <Suspense fallback={null}>
          <OnboardingConnectModal
            onConnect={handleConnectAfterTour}
            onContinue={handleContinueWithoutLeague}
            onDismiss={handleCompleteOnboarding}
          />
        </Suspense>
      )}
      {hasLeague && !needRefresh && onboardingPhase === ONBOARDING_PHASE.idle && whatsNewEntries.length > 0 && !tourActive && (
        <Suspense fallback={null}>
          <WhatsNewModal
            entries={whatsNewEntries}
            tier={whatsNewTier}
            baselineVersion={whatsNewBaseline}
            hasTour={whatsNewTourEntries.length > 0}
            onStartTour={() => {
              setTourDemoMode(null);
              setTourActive(true);
            }}
            onDismiss={markWhatsNewSeen}
          />
        </Suspense>
      )}
      {hasLeague && !needRefresh && onboardingPhase === ONBOARDING_PHASE.idle && tourActive && whatsNewTourEntries.length > 0 && (
        <Suspense fallback={null}>
          <TourOverlay
            entries={whatsNewTourEntries}
            navigate={applyRoute}
            currentRoute={appRoute}
            context={{ draftPhase: draftResultsPresentation.phase, ...draftTourContext }}
            onStepChange={(step) => setTourDemoMode(step?.demoMode ?? null)}
            onFinish={() => {
              setTourDemoMode(null);
              setTourActive(false);
              markWhatsNewSeen();
            }}
          />
        </Suspense>
      )}

      {/* ── Modals ────────────────────────────────────────────── */}
      {guideOpen && (
        <Suspense fallback={<ModalLoading label="Loading guide" />}>
          <Guide
            onClose={() => setGuideOpen(false)}
            activeTab={activeTab}
            seasonView={seasonView}
            statisticsView={statisticsView}
            companionView={companionView}
            leagueView={leagueView}
            tradeView={tradeView}
            scoutView={scoutView}
            draftView={draftView ?? undefined}
          />
        </Suspense>
      )}
      {teamPickerOpen && (
        <Suspense fallback={<ModalLoading label="Loading team picker" />}>
          <FavoriteTeamPicker onClose={() => setTeamPickerOpen(false)} />
        </Suspense>
      )}
      {displaySettingsOpen && (
        <Suspense fallback={<ModalLoading label="Loading display settings" />}>
          <DisplaySettingsModal
            onClose={() => setDisplaySettingsOpen(false)}
          />
        </Suspense>
      )}
      {notificationsOpen && pushOffered && (
        <Suspense fallback={<ModalLoading label="Loading notifications" />}>
          <NotificationsModal onClose={() => setNotificationsOpen(false)} />
        </Suspense>
      )}
      {legalOpen && (
        <Suspense fallback={<ModalLoading label="Loading legal information" />}>
          <LegalModal onClose={() => setLegalOpen(false)} />
        </Suspense>
      )}

      {gameWeekExportOpen && (
        <Suspense fallback={<ModalLoading label="Preparing stats export" />}>
          <GameWeekExportModal
            initialWeek={appRoute.matchupWeek ?? null}
            onClose={() => setGameWeekExportOpen(false)}
          />
        </Suspense>
      )}

      {draftSyncOpen && draftSyncEnabled && (
        <DraftSyncModal onClose={() => setDraftSyncOpen(false)} />
      )}

      {leagueSwitcherOpen && (
        <div
          className="league-switcher-modal"
          style={{ background: 'rgba(0,0,0,0.5)' }}
          onClick={() => setLeagueSwitcherOpen(false)}
        >
          <div
            className="modal-panel league-switcher-modal__panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="league-switcher-title"
            aria-describedby="league-switcher-description"
            style={{
              background: 'var(--color-bg-secondary)',
              border: '1px solid var(--color-separator)',
              boxShadow: '0 12px 40px rgba(0,0,0,0.12), 0 4px 12px rgba(0,0,0,0.06)',
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="league-switcher-modal__header">
              <div>
                <span className="league-switcher-modal__eyebrow">{hasLeague ? 'Switch league' : 'Connect league'}</span>
                <h2 id="league-switcher-title">{hasLeague ? 'Choose your league' : 'Connect your league'}</h2>
                <p id="league-switcher-description">{hasLeague ? 'Pick a league year, then choose where you want to go.' : 'Add a league to unlock rosters, trades, and draft tools.'}</p>
              </div>
              <button
                type="button"
                onClick={() => setLeagueSwitcherOpen(false)}
                className="league-switcher-modal__close"
                aria-label="Close league switcher"
              >
                <span aria-hidden="true">×</span>
              </button>
            </div>
            <div className="league-switcher-modal__body overflow-y-auto">
              <Suspense fallback={<SectionLoading label="Loading leagues" />}>
                <CompanionConnect
                  forceLeaguePicker
                  onLeagueSelected={() => setLeagueSwitcherOpen(false)}
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      {exportPreviewOpen && (
        <Suspense fallback={<ModalLoading label="Preparing export" />}>
          <ExportPreview
            teams={predictionTeams}
            schedule={predictionSchedule}
            predictions={sharedPredictionEnvelope?.predictions ?? predictions}
            playoffPicks={sharedPredictionEnvelope?.snapshot?.playoffPicks ?? playoffPicks}
            predictionMode={sharedPredictionEnvelope?.snapshot?.mode ?? predictionShareState.mode}
            predictionShareReady={predictionShareState.ready}
            predictionShareReason={predictionShareState.guidance}
            predictionShareCapabilities={predictionShareState.capabilities}
            predictionSeason={sharedPredictionEnvelope?.snapshot?.season ?? predictionSeason}
            sleeperUser={sharedPredictionEnvelope ? {
              user_id: sharedPredictionEnvelope.snapshot.manager.userId,
              username: sharedPredictionEnvelope.snapshot.manager.username,
              display_name: sharedPredictionEnvelope.snapshot.manager.displayName,
            } : sleeperUser}
            sourceSnapshot={sharedPredictionEnvelope?.snapshot ?? null}
            initialPresentation={sharedPredictionEnvelope?.presentation ?? null}
            initialTeamId={predictionsTeamId}
            onOpenTeamAdvanced={sharedPredictionEnvelope ? undefined : handleOpenTeamAdvanced}
            onOpenPlayoffs={() => {
              setExportPreviewOpen(false);
              handlePredictionSeasonView('playoffs');
            }}
            onClose={() => setExportPreviewOpen(false)}
          />
        </Suspense>
      )}

      <input ref={fileInputRef} type="file" accept=".json" onChange={handleImport} className="hidden" />
    </div>
  );
}

function App() {
  return (
    <PublishedScheduleProvider>
      <FantasyProvider>
        <DraftSyncProvider>
          <PredictionProvider>
            <AppInner />
          </PredictionProvider>
        </DraftSyncProvider>
      </FantasyProvider>
    </PublishedScheduleProvider>
  );
}

export default App;
