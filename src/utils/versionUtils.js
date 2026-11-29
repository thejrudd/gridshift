// Semver helpers for the What's New / feature-tour system.
// Kept React-free so node unit tests can import directly.

export function parseVersion(version) {
  if (typeof version !== 'string') return null;
  const match = version.trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2] ?? 0),
    patch: Number(match[3] ?? 0),
  };
}

// Returns negative if a < b, 0 if equal, positive if a > b. Unparseable versions sort lowest.
export function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  return (pa.major - pb.major) || (pa.minor - pb.minor) || (pa.patch - pb.patch);
}

// Removes older features replaced by later features in the same upgrade range.
// Entries without feature arrays are preserved for generic version utilities.
export function collapseSupersededFeatures(entries) {
  if (Array.isArray(entries) === false) return [];

  const supersededIds = new Set(entries.flatMap((entry) =>
    Array.isArray(entry.features)
      ? entry.features.flatMap((feature) => Array.isArray(feature.supersedes) ? feature.supersedes : [])
      : []));

  return entries
    .map((entry) => {
      if (Array.isArray(entry.features) === false) return entry;
      return {
        ...entry,
        features: entry.features.filter((feature) => supersededIds.has(feature.id) === false),
      };
    })
    .filter((entry) => Array.isArray(entry.features) === false || entry.features.length > 0);
}

// All effective entries with lastSeen < entry.version <= current, oldest first.
// Later features can supersede obsolete features from earlier crossed versions.
export function collectWhatsNew(entries, lastSeen, current) {
  if (Array.isArray(entries) === false || parseVersion(lastSeen) === null || parseVersion(current) === null) return [];
  const crossedEntries = entries
    .filter((entry) =>
      compareVersions(entry.version, lastSeen) > 0 &&
      compareVersions(entry.version, current) <= 0)
    .sort((a, b) => compareVersions(a.version, b.version));
  return collapseSupersededFeatures(crossedEntries);
}

const DEFAULT_MAX_TOUR_STEPS = 6;

/**
 * Cap the total number of interactive tour steps across a set of release
 * entries while preserving at least one step per included feature until the
 * budget is reached.
 */
export function capTourEntriesSteps(entries, maxSteps = DEFAULT_MAX_TOUR_STEPS) {
  if (!Array.isArray(entries) || !entries.length) return [];
  const budget = Math.max(1, Math.floor(Number(maxSteps) || DEFAULT_MAX_TOUR_STEPS));
  let remaining = budget;
  const result = [];

  for (const entry of entries) {
    if (remaining <= 0) break;
    const features = [];
    for (const feature of entry.features ?? []) {
      if (remaining <= 0) break;
      const steps = Array.isArray(feature.steps) ? feature.steps.slice(0, remaining) : [];
      if (!steps.length) continue;
      features.push({ ...feature, steps });
      remaining -= steps.length;
    }
    if (features.length) result.push({ ...entry, features });
  }
  return result;
}

/**
 * Dynamically scale the What's New experience based on upgrade distance:
 * - 1 crossed feature version (same major): full interactive tour ('full')
 * - 2–3 crossed feature versions (same major): digest of all crossed versions,
 *   interactive tour scoped to the latest release and capped at maxTourSteps ('latest')
 * - 4+ crossed feature versions or major-version jump: welcome-back digest only,
 *   no forced multi-version tour ('digest')
 */
export function buildWhatsNewPlan(entries, lastSeen, current, { maxTourSteps = DEFAULT_MAX_TOUR_STEPS } = {}) {
  const modalEntries = collectWhatsNew(entries, lastSeen, current);
  if (!modalEntries.length) {
    return { tier: 'none', modalEntries: [], tourEntries: [] };
  }
  const fromVer = parseVersion(lastSeen);
  const toVer = parseVersion(current);
  const majorJump = Boolean(fromVer && toVer && toVer.major > fromVer.major);

  if (majorJump || modalEntries.length >= 4) {
    return { tier: 'digest', modalEntries, tourEntries: [] };
  }
  if (modalEntries.length >= 2) {
    const latestOnly = [modalEntries[modalEntries.length - 1]];
    return {
      tier: 'latest',
      modalEntries,
      tourEntries: capTourEntriesSteps(latestOnly, maxTourSteps),
    };
  }
  return {
    tier: 'full',
    modalEntries,
    tourEntries: modalEntries,
  };
}
