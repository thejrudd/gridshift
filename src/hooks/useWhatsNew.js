import { useCallback, useEffect, useMemo, useState } from 'react';
import { WHATS_NEW } from '../data/whatsNew';
import { buildWhatsNewPlan, collapseSupersededFeatures, collectWhatsNew, compareVersions, parseVersion } from '../utils/versionUtils';

const STORAGE_KEY = 'gridshift:installedVersion';
const DEV_REPLAY = import.meta.env.DEV && import.meta.env.VITE_WHATS_NEW_REPLAY === 'true';
const DEV_BASELINE = import.meta.env.DEV ? import.meta.env.VITE_WHATS_NEW_BASELINE_OVERRIDE : null;

function readInstalledVersion() {
  try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
}

function writeInstalledVersion(version) {
  try { localStorage.setItem(STORAGE_KEY, version); } catch { /* ignore */ }
}

// Tracks which app version this browser last ran. Exposes the What's New
// entries the user crossed since then, dynamically scaling the interactive
// tour by upgrade distance (full for 1 release, latest-only capped for 2–3
// releases, and welcome-back digest-only for 4+ releases or a major jump).
export default function useWhatsNew({ enabled = true } = {}) {
  const [plan, setPlan] = useState({ pending: [], tourEntries: [], tier: 'none', baselineVersion: null });
  const [initialInstalledVersion] = useState(readInstalledVersion);
  const isFirstRun = initialInstalledVersion === null;

  useEffect(() => {
    const current = __APP_VERSION__;

    // Local-only upgrade simulator: calculate the exact feature-version
    // entries crossed by the requested baseline and keep them replayable.
    if (parseVersion(DEV_BASELINE)) {
      const entries = collectWhatsNew(WHATS_NEW, DEV_BASELINE, current);
      setPlan({ pending: entries, tourEntries: entries, tier: 'full', baselineVersion: DEV_BASELINE });
      return;
    }

    // Local-only test harness: keep the tour available across reloads so it
    // can be replayed on a phone without changing the installed-version key.
    if (DEV_REPLAY) {
      const entries = collapseSupersededFeatures(WHATS_NEW);
      setPlan({ pending: entries, tourEntries: entries, tier: 'full', baselineVersion: null });
      return;
    }

    const lastSeen = initialInstalledVersion;

    // A missing key is a first run, not evidence that the user upgraded from
    // every historical version. Establish the current build as the baseline
    // without showing a tour for a fresh install.
    if (!parseVersion(lastSeen)) {
      writeInstalledVersion(current);
      return;
    }

    const baseline = lastSeen;

    if (compareVersions(baseline, current) >= 0) return;

    const nextPlan = buildWhatsNewPlan(WHATS_NEW, baseline, current);
    if (nextPlan.modalEntries.length === 0) {
      // Patch-only jump — silently mark as seen.
      writeInstalledVersion(current);
      return;
    }

    // Feature versions crossed: leave the stored version untouched until the
    // user dismisses or finishes the tour, so a mid-tour reload re-offers it.
    setPlan({
      pending: nextPlan.modalEntries,
      tourEntries: nextPlan.tourEntries,
      tier: nextPlan.tier,
      baselineVersion: baseline,
    });
  }, []);

  const markSeen = useCallback(() => {
    if (!enabled) return;
    if (!parseVersion(DEV_BASELINE) && !DEV_REPLAY) {
      writeInstalledVersion(__APP_VERSION__);
    }
    setPlan({ pending: [], tourEntries: [], tier: 'none', baselineVersion: null });
  }, [enabled]);

  return useMemo(() => ({
    pending: plan.pending,
    tourEntries: plan.tourEntries,
    tier: plan.tier,
    baselineVersion: plan.baselineVersion,
    markSeen,
    isFirstRun,
  }), [plan, markSeen, isFirstRun]);
}
