import { useMemo } from 'react';
import { usePublishedSchedule } from '../context/PublishedScheduleContext.js';
import { buildUpcomingScheduleMap } from '../utils/draftAssistant/scheduleStrength.js';
import { buildByeWeekScheduleBundle } from '../utils/draftAssistant/byeWeeks.js';

/** Upcoming NFL matchups for War Room and Draft Results. */
export function useUpcomingScheduleBundle(expectedSeason = null) {
  const schedule = usePublishedSchedule();
  return useMemo(() => {
    const rawMap = buildUpcomingScheduleMap(schedule);
    const scheduleMap = Object.keys(rawMap).length ? rawMap : null;
    return buildByeWeekScheduleBundle(schedule, { expectedSeason, scheduleMap });
  }, [expectedSeason, schedule]);
}
