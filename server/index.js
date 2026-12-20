import express from 'express';
import process from 'node:process';
import { createBalldontlieGateway } from './balldontlieGateway.js';
import { createFantasyAdpRouter } from './fantasyAdpHandlers.js';
import { createFantasyProjectionsRouter } from './fantasyProjectionHandlers.js';
import { createPlayerDesignationsRouter } from './playerDesignationHandlers.js';
import { getPlayerDataConfig } from './playerDataConfig.js';
import { createPlayerDataRouter, createPlayerDataService } from './playerDataHandlers.js';
import { createPlayerDataStore } from './playerDataStore.js';
import { createUpstreamClient } from './playerDataUpstream.js';
import { createLiveGameSnapshotStore } from './liveGameSnapshots.js';
import { createLivePlaysArchive, getLivePlaysArchiveConfig } from './livePlaysArchive.js';
import { createLiveDataReader, createLiveRouter, getLiveConfigStatus } from './liveHandlers.js';
import { createSeasonScheduleService } from './seasonScheduleService.js';
import { createLiteScoresRouter } from './liteScoresHandlers.js';
import { createLiteLeagueRouter } from './liteLeagueHandlers.js';
import { createStatisticsScoresRouter } from './statisticsScoresHandlers.js';
import { createFinishedGameDetailStore } from './finishedGameDetails.js';
import { createPlayerSeasonRouter, createPlayerSeasonService } from './playerSeasonHandlers.js';
import { createTeamSeasonRouter, createTeamSeasonService } from './teamSeasonHandlers.js';
import { createNflTeamStatsRouter } from './nflTeamStatsHandlers.js';
import { createNflStatsStore, getNflStatsStoreConfig } from './nflStatsStore.js';
import { createHistoryRouter } from './historyHandlers.js';
import { createSeasonSyncWorker } from './seasonSyncWorker.js';
import { getDraftSyncConfig } from './draftSyncConfig.js';
import { createDraftSyncStore } from './draftSyncStore.js';
import { createDraftSyncRouter } from './draftSyncHandlers.js';
import { createPredictionsSyncRouter } from './predictionsSyncHandlers.js';
import { getTradeProposalConfig } from './tradeProposalConfig.js';
import { createTradeProposalStore } from './tradeProposalStore.js';
import { createTradeProposalRouter, createTradeShareApiRouter, createTradeShareRouter } from './tradeProposalHandlers.js';
import { createV1ServiceRouter } from './v1Router.js';
import { fetchPlayerDesignations } from './playerDesignationHandlers.js';
import { getPushAvailability, getPushConfig } from './pushConfig.js';
import { createPushDispatcher } from './pushDispatcher.js';
import { createPushRouter } from './pushHandlers.js';
import { createPushSleeperSource } from './pushSleeper.js';
import { createPushStore } from './pushStore.js';
import { createPushWatcher } from './pushWatcher.js';

const app = express();
const seasonSchedule = createSeasonScheduleService();
const port = Number(process.env.PORT ?? process.env.GRIDSHIFT_API_PORT ?? 3001);
const host = process.env.HOST ?? process.env.GRIDSHIFT_API_HOST ?? '0.0.0.0';
const trustProxyHops = Math.max(0, Number.parseInt(process.env.GRIDSHIFT_TRUST_PROXY_HOPS ?? '0', 10) || 0);
const balldontlieGateway = createBalldontlieGateway();
// Finished games' play-by-play is archived on disk and shared by every league,
// matchup and Statistics Scores view. A store that cannot open (unwritable
// volume) must not take the API down; plays then follow the short-lived
// provider cache as before.
const livePlaysArchiveConfig = getLivePlaysArchiveConfig();
let livePlaysArchive = null;
if (livePlaysArchiveConfig.enabled) {
  try {
    livePlaysArchive = createLivePlaysArchive({ config: livePlaysArchiveConfig });
  } catch (error) {
    console.error('Play-by-play archive disabled:', error?.message ?? error);
  }
}
const nflStatsStoreConfig = getNflStatsStoreConfig();
let nflStatsStore = null;
if (nflStatsStoreConfig.enabled) {
  try {
    nflStatsStore = createNflStatsStore({ config: nflStatsStoreConfig });
  } catch (error) {
    console.error('NFL stats store disabled:', error?.message ?? error);
  }
}
const liveGameSnapshotStore = createLiveGameSnapshotStore({ gateway: balldontlieGateway, archive: livePlaysArchive });
// ESPN player payload cache. A store that cannot open (unwritable volume) must
// not take the API down; the browser falls back to ESPN directly without it.
const playerDataConfig = getPlayerDataConfig();
let playerDataService = null;
if (playerDataConfig.enabled) {
  try {
    playerDataService = createPlayerDataService({
      config: playerDataConfig,
      store: createPlayerDataStore({ config: playerDataConfig }),
      upstream: createUpstreamClient(playerDataConfig.upstream),
    });
  } catch (error) {
    console.error('Player data cache disabled:', error?.message ?? error);
  }
}
// One shared SQLite handle for Draft Sync and Predictions Sync.
const draftSyncConfig = getDraftSyncConfig();
let draftSyncStore = null;
if (draftSyncConfig.enabled && draftSyncConfig.ready) {
  try {
    draftSyncStore = createDraftSyncStore({ config: draftSyncConfig });
  } catch (error) {
    console.error('Draft Sync storage disabled:', error?.message ?? error);
  }
}
// One shared SQLite handle for Trade Proposals and Trade Share routes.
const tradeProposalConfig = getTradeProposalConfig();
let tradeProposalStore = null;
if (tradeProposalConfig.enabled && tradeProposalConfig.ready) {
  try {
    tradeProposalStore = createTradeProposalStore({ config: tradeProposalConfig });
  } catch (error) {
    console.error('Trade proposal storage disabled:', error?.message ?? error);
  }
}

// Push notifications. A store that cannot open must not take the API down;
// the feature then reports itself unavailable and the client hides it.
const pushConfig = getPushConfig();
let pushStore = null;
if (pushConfig.enabled) {
  try {
    pushStore = createPushStore({ config: pushConfig });
  } catch (error) {
    console.error('Push notifications disabled:', error?.message ?? error);
  }
}
const pushDispatcher = pushStore ? createPushDispatcher({ store: pushStore, config: pushConfig }) : null;
const pushWatcher = pushStore ? createPushWatcher({
  store: pushStore,
  dispatcher: pushDispatcher,
  // The same cached provider reads as Fantasy Live, so the watcher and
  // viewers share one cache entry per game.
  reader: createLiveDataReader({
    gateway: balldontlieGateway,
    snapshotStore: liveGameSnapshotStore,
    archive: livePlaysArchive,
    applyScheduleKickoffs: seasonSchedule.applyKickoffs,
  }),
  gateway: balldontlieGateway,
  sleeper: createPushSleeperSource(),
  config: pushConfig,
  fetchDesignations: fetchPlayerDesignations,
}) : null;

app.set('trust proxy', trustProxyHops);
// Draft Sync owns its parser so its configured payload limit produces a
// consistent 413 response. It is mounted before the app-wide parser below.
app.use('/api/draft-sync', createDraftSyncRouter({ config: draftSyncConfig, store: draftSyncStore }));
app.use('/api/predictions-sync', createPredictionsSyncRouter({ config: draftSyncConfig, store: draftSyncStore }));
app.use('/api/trade-proposals', createTradeProposalRouter({ injectedConfig: tradeProposalConfig, store: tradeProposalStore }));
app.use('/api/trade-proposals/share', createTradeShareApiRouter({ injectedConfig: tradeProposalConfig, store: tradeProposalStore }));
app.use('/trade/share', createTradeShareRouter({ injectedConfig: tradeProposalConfig, store: tradeProposalStore }));
app.use(express.json({ limit: '64kb' }));
app.use('/api/v1', createV1ServiceRouter({
  seasonSchedule,
  balldontlieGateway,
  playerDataService,
}));

app.use('/api/push', createPushRouter({
  config: pushConfig,
  store: pushStore,
  dispatcher: pushDispatcher,
  gateway: balldontlieGateway,
  onSubscriptionsChanged: () => pushWatcher?.refreshLeagues(),
}));

app.use('/api/lite/scores', createLiteScoresRouter());
app.use('/api/lite/leagues', createLiteLeagueRouter());

app.get('/api/statistics/scores/season-schedule', seasonSchedule.send);

app.use('/api/live', createLiveRouter({
  applyScheduleKickoffs: seasonSchedule.applyKickoffs,
  gateway: balldontlieGateway,
  snapshotStore: liveGameSnapshotStore,
  // Also escrows finished weeks' game lists and finished games' player stats.
  archive: livePlaysArchive,
}));
// Mounted before the Scores router so `/team-stats` never reaches its handlers.
app.use('/api/statistics/scores/team-stats', createNflTeamStatsRouter());
app.use('/api/statistics/scores', createStatisticsScoresRouter({
  applyScheduleKickoffs: seasonSchedule.applyKickoffs,
  gateway: balldontlieGateway,
  snapshotStore: liveGameSnapshotStore,
  // Escrows finished games' detail (game, player stats, team stats).
  archive: livePlaysArchive,
  statsStore: nflStatsStore,
}));
// One copy of each finished game's detail, shared by the player and team
// season dashboards and read through the same archive.
const finishedGameDetails = createFinishedGameDetailStore({
  gateway: balldontlieGateway,
  snapshotStore: liveGameSnapshotStore,
  archive: livePlaysArchive,
});
const playerSeasonService = createPlayerSeasonService({
  gateway: balldontlieGateway,
  snapshotStore: liveGameSnapshotStore,
  archive: livePlaysArchive,
  statsStore: nflStatsStore,
  gameDetails: finishedGameDetails,
});
const teamSeasonService = createTeamSeasonService({
  gateway: balldontlieGateway,
  snapshotStore: liveGameSnapshotStore,
  archive: livePlaysArchive,
  statsStore: nflStatsStore,
  gameDetails: finishedGameDetails,
});
const seasonSyncWorker = createSeasonSyncWorker({
  gateway: balldontlieGateway,
  archive: livePlaysArchive,
  statsStore: nflStatsStore,
  gameDetails: finishedGameDetails,
  teamSeasonService,
  playerSeasonService,
  seasonSchedule,
});
app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({
    ok: true,
    live: getLiveConfigStatus(),
    balldontlie: balldontlieGateway.getStatus(),
    playerData: playerDataService ? playerDataService.getStatus() : { enabled: false },
    statsStore: nflStatsStore ? { enabled: true, ...nflStatsStore.getStats() } : { enabled: false },
    seasonSync: seasonSyncWorker.getStatus(),
    push: {
      ...getPushAvailability({ config: pushConfig, gateway: balldontlieGateway, store: pushStore }),
      ...(pushStore ? pushStore.getStats() : {}),
      watcher: pushWatcher ? pushWatcher.getStatus() : null,
      delivery: pushDispatcher ? pushDispatcher.getStats() : null,
    },
  });
});
app.use('/api/statistics/players', createPlayerSeasonRouter({
  service: playerSeasonService,
}));
app.use('/api/statistics/teams', createTeamSeasonRouter({
  service: teamSeasonService,
}));
app.use('/api/statistics/history', createHistoryRouter({
  statsStore: nflStatsStore,
  gateway: balldontlieGateway,
}));
app.use('/api/fantasy', createFantasyAdpRouter({ gateway: balldontlieGateway }));
app.use('/api/fantasy', createFantasyProjectionsRouter({ gateway: balldontlieGateway }));
app.use('/api/fantasy', createPlayerDesignationsRouter({ gateway: balldontlieGateway }));
if (playerDataService) {
  app.use('/api/players', createPlayerDataRouter({ service: playerDataService, config: playerDataConfig }));
}

app.listen(port, host, () => {
  seasonSchedule.start();
  seasonSyncWorker.start();
  if (getPushAvailability({ config: pushConfig, gateway: balldontlieGateway, store: pushStore }).ready) pushWatcher.start();
  console.log(`GridShift API listening on ${host}:${port}`);
});
