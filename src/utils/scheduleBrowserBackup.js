// Kickoff times read by the browser when the server cannot confirm its own
// (PublishedScheduleProvider.jsx). Each device asks ESPN for a few weeks at most
// once per interval, and the answer stays on the device, so a reload reuses it.
// Nothing is sent to the server: it could not tell a real report from a false one.
import { fetchEspnScoreboardWeek, NFL_SEASON_PHASES } from './espnNflScoreboard.js';
import { cachedPlayerData } from './playerDataCache.js';
import { getScheduleRefreshWeeks, mergeSeasonScheduleResults } from './seasonScheduleResults.js';

export const SCHEDULE_BACKUP_INTERVAL_MS = 30 * 60_000;
// Shorter than the interval, so the stored answer is always due when asked again.
const STORED_TTL_MS = SCHEDULE_BACKUP_INTERVAL_MS - 60_000;
// Past this age an answer is no better than the server's schedule.
const MAX_ANSWER_AGE_MS = 2 * 60 * 60_000;

// A refused request is stored too, with the last answer it had, so reloads and
// other tabs also wait for the next interval.
function loadBrowserWeek({ season, week }) {
  return cachedPlayerData(
    `schedule-times:v1:${season}:regular:${week}`,
    async (stored) => {
      const checkedAt = Date.now();
      try {
        const scoreboard = await fetchEspnScoreboardWeek({
          season, week, phase: NFL_SEASON_PHASES.REGULAR, signal: AbortSignal.timeout(10_000),
        });
        return { data: { scoreboard, answeredAt: checkedAt, checkedAt } };
      } catch {
        return { data: { scoreboard: null, answeredAt: null, ...stored, checkedAt } };
      }
    },
    { ttl: STORED_TTL_MS },
  );
}

/** Returns `(schedule) => Promise<schedule>` with the browser's times applied. */
export function createScheduleBrowserBackup({ loadWeek = loadBrowserWeek, now = Date.now } = {}) {
  let checkedAt = null;
  let answers = new Map();
  let last = { schedule: null, merged: null };

  return async function applyBrowserTimes(schedule) {
    const timestamp = now();
    if (checkedAt == null || timestamp - checkedAt >= SCHEDULE_BACKUP_INTERVAL_MS) {
      const weeks = getScheduleRefreshWeeks(schedule, timestamp);
      const loaded = await Promise.all(weeks.map((week) => loadWeek({ season: schedule.season, week })));
      // A reload can read an answer stored earlier; the interval runs from then.
      checkedAt = Math.min(timestamp, ...loaded.map((answer) => answer.checkedAt));
      answers = new Map(weeks.map((week, index) => [
        week,
        // Without device storage, a failed check has only this page's last answer.
        loaded[index].scoreboard ? loaded[index] : answers.get(week),
      ]).filter(([, answer]) => answer && timestamp - answer.answeredAt < MAX_ANSWER_AGE_MS));
      last = { schedule: null, merged: null };
    }
    // The same answer keeps its identity, so an unchanged check renders nothing.
    if (last.schedule !== schedule) {
      const scoreboards = new Map([...answers].map(([week, { scoreboard }]) => [week, scoreboard]));
      last = { schedule, merged: mergeSeasonScheduleResults(schedule, scoreboards, { mode: 'schedule' }) };
    }
    return last.merged;
  };
}
