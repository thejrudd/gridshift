import { useState } from 'react';
import { TEAM_COLORS } from '../data/teamColors';
import { normalizeAppearance, persistAppearance, readAppearance } from '../utils/displayPreferences';

export function useAppearance() {
  const [appearance, setAppearance] = useState(() => readAppearance(TEAM_COLORS));
  function updateAppearance(patch) {
    const next = normalizeAppearance({ ...appearance, ...patch }, TEAM_COLORS);
    persistAppearance(next);
    setAppearance(next);
  }
  return { appearance, updateAppearance };
}
