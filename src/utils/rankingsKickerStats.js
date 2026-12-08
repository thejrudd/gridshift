export const KICKER_DERIVED_SORT_OPTIONS = Object.freeze([
  {
    id: 'fg_pct',
    label: 'Field Goal %',
    shortLabel: 'FG %',
    positions: ['K'],
    rawOnly: true,
    format: 'percent',
    secondaryLabel: 'FG',
    secondaryExportLabel: 'FG Made/Att',
    secondaryUnit: 'FG',
  },
  {
    id: 'fg_long',
    label: 'Longest Field Goal',
    shortLabel: 'FG Long',
    positions: ['K'],
    rawOnly: true,
    format: 'yards',
    secondaryLabel: 'FG',
    secondaryExportLabel: 'FG Made/Att',
    secondaryUnit: 'FG',
  },
  {
    id: 'xp_pct',
    label: 'Extra Point %',
    shortLabel: 'XP %',
    positions: ['K'],
    rawOnly: true,
    format: 'percent',
    secondaryLabel: 'XP',
    secondaryExportLabel: 'XP Made/Att',
    secondaryUnit: 'XP',
  },
  {
    id: 'overall_pct',
    label: 'Overall Kick %',
    shortLabel: 'Overall %',
    positions: ['K'],
    rawOnly: true,
    format: 'percent',
    secondaryLabel: 'Kicks',
    secondaryExportLabel: 'Kicks Made/Att',
    secondaryUnit: 'kicks',
  },
]);

export const KICKER_DERIVED_SORT_ID_SET = new Set(KICKER_DERIVED_SORT_OPTIONS.map((option) => option.id));

const EMPTY_KICKER_CONTRIBUTION = Object.freeze({
  points: null,
  raw: null,
  made: null,
  attempts: null,
  secondaryText: null,
});

function toNonNegativeFinite(value) {
  if (value == null || value === '' || typeof value === 'boolean') return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function getWeeklyMaxFgLong(weeklyRows) {
  if (!Array.isArray(weeklyRows) || !weeklyRows.length) return null;
  let maxLong = 0;
  let foundPositive = false;
  for (const row of weeklyRows) {
    const value = toNonNegativeFinite(row?.fgm_lng);
    if (value != null && value > 0) {
      foundPositive = true;
      if (value > maxLong) maxLong = value;
    }
  }
  return foundPositive ? maxLong : null;
}

export function getKickerDerivedSortContribution(stats, weeklyRows, optionId) {
  if (!stats && !Array.isArray(weeklyRows)) return { ...EMPTY_KICKER_CONTRIBUTION };

  const fgm = toNonNegativeFinite(stats?.fgm) ?? 0;
  const fgmiss = toNonNegativeFinite(stats?.fgmiss) ?? 0;
  const rawFga = toNonNegativeFinite(stats?.fga);
  const hasFgData = rawFga != null || toNonNegativeFinite(stats?.fgm) != null || toNonNegativeFinite(stats?.fgmiss) != null;
  const fga = rawFga != null ? Math.max(rawFga, fgm) : (hasFgData ? fgm + fgmiss : 0);

  const xpm = toNonNegativeFinite(stats?.xpm) ?? 0;
  const xpmiss = toNonNegativeFinite(stats?.xpmiss) ?? 0;
  const rawXpa = toNonNegativeFinite(stats?.xpa);
  const hasXpData = rawXpa != null || toNonNegativeFinite(stats?.xpm) != null || toNonNegativeFinite(stats?.xpmiss) != null;
  const xpa = rawXpa != null ? Math.max(rawXpa, xpm) : (hasXpData ? xpm + xpmiss : 0);

  if (optionId === 'fg_pct') {
    if (fga <= 0) return { ...EMPTY_KICKER_CONTRIBUTION };
    return {
      points: null,
      raw: (fgm / fga) * 100,
      made: fgm,
      attempts: fga,
      secondaryText: `${fgm}/${fga}`,
    };
  }

  if (optionId === 'xp_pct') {
    if (xpa <= 0) return { ...EMPTY_KICKER_CONTRIBUTION };
    return {
      points: null,
      raw: (xpm / xpa) * 100,
      made: xpm,
      attempts: xpa,
      secondaryText: `${xpm}/${xpa}`,
    };
  }

  if (optionId === 'overall_pct') {
    const totalMade = fgm + xpm;
    const totalAttempts = fga + xpa;
    if (totalAttempts <= 0) return { ...EMPTY_KICKER_CONTRIBUTION };
    return {
      points: null,
      raw: (totalMade / totalAttempts) * 100,
      made: totalMade,
      attempts: totalAttempts,
      secondaryText: `${totalMade}/${totalAttempts}`,
    };
  }

  if (optionId === 'fg_long') {
    const weeklyLong = getWeeklyMaxFgLong(weeklyRows);
    const fgLong = weeklyLong ?? toNonNegativeFinite(stats?.fgm_lng);
    if (!(fgLong > 0)) return { ...EMPTY_KICKER_CONTRIBUTION };
    return {
      points: null,
      raw: fgLong,
      made: fga > 0 ? fgm : null,
      attempts: fga > 0 ? fga : null,
      secondaryText: fga > 0 ? `${fgm}/${fga}` : null,
    };
  }

  return { ...EMPTY_KICKER_CONTRIBUTION };
}

export function formatKickerSortValue(value, option) {
  if (!Number.isFinite(value)) return '—';
  if (option?.format === 'percent') {
    const rounded = Math.round(value * 10) / 10;
    return `${rounded.toFixed(1).replace(/\.0$/, '')}%`;
  }
  if (option?.format === 'yards') {
    return `${Math.round(value)} yd`;
  }
  return String(value);
}

export function compareKickerDerivedTieBreaker(aContribution, bContribution, option) {
  if (option?.format === 'percent') {
    const attemptsDiff = (bContribution?.attempts ?? 0) - (aContribution?.attempts ?? 0);
    if (attemptsDiff !== 0) return attemptsDiff;
    return (bContribution?.made ?? 0) - (aContribution?.made ?? 0);
  }
  if (option?.format === 'yards') {
    const madeDiff = (bContribution?.made ?? 0) - (aContribution?.made ?? 0);
    if (madeDiff !== 0) return madeDiff;
    return (bContribution?.attempts ?? 0) - (aContribution?.attempts ?? 0);
  }
  return 0;
}

export function isRawOnlySortAvailable(option, expandedFilters, availablePositions) {
  const leaguePositions = (availablePositions ?? []).filter((pos) => pos !== 'ALL');
  const activePositions = expandedFilters?.length ? expandedFilters : leaguePositions;
  return Boolean(
    option?.positions?.some((pos) => leaguePositions.includes(pos) && activePositions.includes(pos)),
  );
}
