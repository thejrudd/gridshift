// Sleeper fantasy playoff seeding. Shared by finished-season standings and the
// current-season playoff picture, so both number seeds the same way.
//
// Order: winning percentage, then points for, then team name (a stable
// stand-in for Sleeper's last resort). When the league plays divisions, each
// division winner takes one of the top seeds (ordered the same way) and every
// other team follows. Verified against completed Sleeper leagues with
// divisions: a 10-4 second-place team seeds below a 10-4 division winner with
// fewer points, and the division winners hold the byes.

export function standingWinPct(row) {
  const games = (row?.wins ?? 0) + (row?.losses ?? 0) + (row?.ties ?? 0);
  return games ? ((row.wins ?? 0) + (row.ties ?? 0) * 0.5) / games : 0;
}

export function standingComparator(left, right) {
  return standingWinPct(right) - standingWinPct(left)
    || (right.pointsFor ?? 0) - (left.pointsFor ?? 0)
    || String(left.teamName ?? '').localeCompare(String(right.teamName ?? ''));
}

/**
 * Divisions count only when every team has one and there are at least two.
 * Sleeper keeps `settings.divisions` on leagues whose rosters carry no
 * division, and those leagues seed by record alone.
 */
export function getActiveDivisionIds(rows = []) {
  if (!rows.length) return [];
  const ids = rows.map((row) => (row?.division == null || row.division === '' ? null : String(row.division)));
  if (ids.some((id) => id == null)) return [];
  const unique = [...new Set(ids)];
  return unique.length >= 2 ? unique : [];
}

/**
 * Returns the rows in seed order with `seed` (1-based) and `divisionWinner`.
 */
export function assignFantasyPlayoffSeeds(rows = []) {
  const ordered = [...rows].sort(standingComparator);
  const divisionIds = getActiveDivisionIds(ordered);
  if (divisionIds.length === 0) {
    return ordered.map((row, index) => ({ ...row, seed: index + 1, divisionWinner: false }));
  }
  const winners = new Set();
  divisionIds.forEach((divisionId) => {
    const leader = ordered.find((row) => String(row.division) === divisionId);
    if (leader) winners.add(leader);
  });
  return [
    ...ordered.filter((row) => winners.has(row)),
    ...ordered.filter((row) => !winners.has(row)),
  ].map((row, index) => ({ ...row, seed: index + 1, divisionWinner: winners.has(row) }));
}
