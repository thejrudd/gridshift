import { useEffect, useState } from 'react';
import { PublishedScheduleContext } from './PublishedScheduleContext.js';
import { loadSeasonSchedule, normalizeSeasonSchedule } from '../utils/seasonSchedule.js';
import { createVisiblePoller, isPageActive } from '../utils/visiblePolling.js';

const CHECK_MS = 60_000;
const SCHEDULE_ENDPOINT = '/api/statistics/scores/season-schedule';

export default function PublishedScheduleProvider({ children }) {
  const [schedule, setSchedule] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    let etag = null;
    let hasSchedule = false;
    let loading = false;

    async function refresh() {
      if (loading) return;
      loading = true;
      try {
        if (isPageActive()) {
          const response = await fetch(SCHEDULE_ENDPOINT, {
            cache: 'no-store',
            headers: etag ? { 'If-None-Match': etag } : {},
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
          });
          if (response.status === 304) return;
          if (response.ok) {
            const published = normalizeSeasonSchedule(await response.json());
            if (published.metadata.hasSchedule && !controller.signal.aborted) {
              etag = response.headers.get('etag');
              hasSchedule = true;
              setSchedule({ ...published, publishedByServer: true });
              return;
            }
          }
        }
      } catch {
        // A failed refresh keeps the most recent schedule already in use.
      } finally {
        try {
          if (!hasSchedule && !controller.signal.aborted) {
            const bundled = await loadSeasonSchedule({
              fetcher: (url) => fetch(url, { signal: controller.signal }),
            });
            if (!controller.signal.aborted) {
              hasSchedule = bundled.metadata.hasSchedule;
              setSchedule(bundled);
            }
          }
        } finally {
          loading = false;
        }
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
