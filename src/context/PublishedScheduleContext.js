import { createContext, useContext } from 'react';

export const PublishedScheduleContext = createContext(null);

export function usePublishedSchedule() {
  return useContext(PublishedScheduleContext);
}
