import process from 'node:process';
import { createBalldontlieGateway } from '../server/balldontlieGateway.js';
import { createLivePlaysArchive, getLivePlaysArchiveConfig } from '../server/livePlaysArchive.js';
import { createLiveGameSnapshotStore } from '../server/liveGameSnapshots.js';
import { createFinishedGameDetailStore } from '../server/finishedGameDetails.js';
import { createNflStatsStore, getNflStatsStoreConfig } from '../server/nflStatsStore.js';
import { createTeamSeasonService } from '../server/teamSeasonHandlers.js';
import { parseBackfillArgs, runHistoryBackfill } from '../server/backfillHistoryCli.js';

async function main() {
  const args = parseBackfillArgs(process.argv.slice(2));
  const gateway = createBalldontlieGateway({ env: process.env });
  if (!args.dryRun && !gateway.supports('games')) {
    console.error('GRIDSHIFT_BDL_API_KEY is not configured or cannot access NFL games.');
    process.exitCode = 1;
    return;
  }

  const archiveConfig = getLivePlaysArchiveConfig({ env: process.env });
  const archive = archiveConfig.enabled ? createLivePlaysArchive({ config: archiveConfig }) : null;
  const statsConfig = getNflStatsStoreConfig({ env: process.env });
  const statsStore = createNflStatsStore({ config: statsConfig });
  const snapshotStore = createLiveGameSnapshotStore({ gateway, archive, env: process.env });
  const gameDetails = createFinishedGameDetailStore({ gateway, snapshotStore, archive, env: process.env });
  const teamSeasonService = createTeamSeasonService({
    gateway,
    snapshotStore,
    archive,
    statsStore,
    gameDetails,
    env: process.env,
  });

  const controller = new AbortController();
  const stop = () => {
    console.log('\nStopping backfill cleanly after current step...');
    controller.abort();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  try {
    const result = await runHistoryBackfill({
      args,
      gateway,
      archive,
      statsStore,
      gameDetails,
      teamSeasonService,
      signal: controller.signal,
    });
    console.log('History backfill finished:', result);
  } finally {
    archive?.close?.();
    statsStore.close();
  }
}

main().catch((error) => {
  console.error('History backfill failed:', error?.message ?? error);
  process.exitCode = 1;
});
