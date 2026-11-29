// ── Extra Matchup vs. League Median ─────────────────────────────────────────
// Sleeper enables the weekly extra game against the league median via
// `league.settings.league_average_match === 1`.

export function hasLeagueMedianMatch(league) {
  return Number(league?.settings?.league_average_match) === 1;
}

export function roundMedianScore(value) {
  if (value == null || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100) / 100;
}

/**
 * Compute the weekly league median from team scores:
 * - Odd team count: the middle score.
 * - Even team count: average of the two middle scores.
 */
export function computeLeagueMedianScore(scores = []) {
  const numeric = (scores ?? [])
    .map((score) => Number(score))
    .filter((score) => Number.isFinite(score))
    .sort((a, b) => a - b);
  if (!numeric.length) return null;
  const mid = Math.floor(numeric.length / 2);
  if (numeric.length % 2 === 1) {
    return roundMedianScore(numeric[mid]);
  }
  return roundMedianScore((numeric[mid - 1] + numeric[mid]) / 2);
}

/**
 * Compare a team's weekly score against the league median.
 * Returns 'W', 'L', 'T', or null if either value is unavailable.
 */
export function evaluateScoreAgainstMedian(score, median) {
  const teamScore = roundMedianScore(score);
  const medianScore = roundMedianScore(median);
  if (teamScore == null || medianScore == null) return null;
  if (teamScore > medianScore) return 'W';
  if (teamScore < medianScore) return 'L';
  return 'T';
}

/**
 * Extract the effective score for a Sleeper weekly matchup row.
 */
export function getMatchupRowEffectivePoints(row) {
  if (!row || typeof row !== 'object') return null;
  if (row.custom_points != null && Number.isFinite(Number(row.custom_points))) {
    return roundMedianScore(row.custom_points);
  }
  if (row.points != null && Number.isFinite(Number(row.points))) {
    return roundMedianScore(row.points);
  }
  return null;
}

/**
 * Compute the league median for a Sleeper weekly matchups array.
 * Returns null if fewer than 2 teams are present or no team has scored yet.
 */
export function computeMatchupWeekMedian(matchups = []) {
  if (!Array.isArray(matchups) || matchups.length < 2) return null;
  const scoresByRosterId = new Map();
  const scores = [];
  let hasNonZero = false;
  for (const row of matchups) {
    const pts = getMatchupRowEffectivePoints(row);
    if (pts == null) continue;
    if (pts !== 0) hasNonZero = true;
    scores.push(pts);
    if (row.roster_id != null) {
      scoresByRosterId.set(String(row.roster_id), pts);
    }
  }
  if (scores.length < 2 || !hasNonZero) return null;
  const median = computeLeagueMedianScore(scores);
  if (median == null) return null;
  return {
    median,
    teamCount: scores.length,
    scoresByRosterId,
  };
}
