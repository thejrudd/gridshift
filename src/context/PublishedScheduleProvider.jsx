import { useEffect, useState } from 'react';
import { PublishedScheduleContext } from './PublishedScheduleContext.js';
import { createScheduleBrowserBackup } from '../utils/scheduleBrowserBackup.js';
import { loadSeasonSchedule, normalizeSeasonSchedule, SCHEDULE_STATE_HEADER } from '../utils/seasonSchedule.js';
import { createVisiblePoller, isPageActive } from '../utils/visiblePolling.js';

const CHECK_MS = 60_000;
const SCHEDULE_ENDPOINT = '/api/statistics/scores/season-schedule';

export default function PublishedScheduleProvider({ children }) {
  const [schedule, setSchedule] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const applyBrowserTimes = createScheduleBrowserBackup();
    let etag = null;
    let base = null;
    // True until the server confirms that its kickoff times are current.
    let needsBackup = true;
    let loading = false;

    async function readServer() {
      try {
        const response = await fetch(SCHEDULE_ENDPOINT, {
          cache: 'no-store',
          headers: etag ? { 'If-None-Match': etag } : {},
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
        });
        if (!response.ok && response.status !== 304) return;
        if (response.ok) {
          const published = normalizeSeasonSchedule(await response.json());
          if (!published.metadata.hasSchedule || controller.signal.aborted) return;
          etag = response.headers.get('etag');
          base = { ...published, publishedByServer: true };
          setSchedule(base);
        }
        // A 304 that lost the header on the way keeps the last known state.
        const state = response.headers.get(SCHEDULE_STATE_HEADER);
        if (state || response.ok) needsBackup = state === 'stale';
      } catch {
        // A failed refresh keeps the most recent schedule already in use.
      }
    }

    async function readBundle() {
      const bundled = await loadSeasonSchedule({
        fetcher: (url) => fetch(url, { signal: controller.signal }),
      });
      if (controller.signal.aborted) return;
      if (bundled.metadata.hasSchedule) base = bundled;
      setSchedule(bundled);
    }

    async function refresh() {
      if (loading) return;
      loading = true;
      try {
        if (isPageActive()) await readServer();
        if (!base && !controller.signal.aborted) await readBundle();
        if (!base || !isPageActive() || controller.signal.aborted) return;
        const current = needsBackup ? await applyBrowserTimes(base) : base;
        if (!controller.signal.aborted) setSchedule(current);
      } finally {
        loading = false;
      }
    }

    const poller = createVisiblePoller({ run: refresh, getDelay: () => CHECK_MS });
    void refresh();
    poller.start();
    return () => {
      controller.abort();
      poller.stop();
    };
  }, []);

  return <PublishedScheduleContext.Provider value={schedule}>{children}</PublishedScheduleContext.Provider>;
}
