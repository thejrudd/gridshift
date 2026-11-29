/** Sleeper stores reserve capacity separately from roster_positions. */
export function getReserveSlotCount(league) {
  const count = Number(league?.settings?.reserve_slots);
  return Number.isInteger(count) && count > 0 ? count : 0;
}

function normalizeUniqueRosterIds(list) {
  return [...new Set((list ?? []).map((id) => String(id ?? '').trim()))]
    .filter((id) => id && id !== '0');
}

export function getReservePlayerIds(roster) {
  return normalizeUniqueRosterIds(roster?.reserve);
}

export function getTaxiPlayerIds(roster) {
  return normalizeUniqueRosterIds(roster?.taxi);
}

export function getEmptyReserveSlotCount(league, filledReserveCount = 0) {
  const capacity = getReserveSlotCount(league);
  const filled = Math.max(0, Number(filledReserveCount) || 0);
  return Math.max(0, capacity - filled);
}

export function getReserveSlotSummary(league, roster) {
  const reserveIds = getReservePlayerIds(roster);
  const capacity = getReserveSlotCount(league);
  const slotCount = Math.max(capacity, reserveIds.length);
  const emptySlotCount = Math.max(0, slotCount - reserveIds.length);
  return { capacity, slotCount, reserveIds, emptySlotCount };
}

/** Reserve and taxi assignments are roster snapshots, not weekly matchup history. */
export function splitMatchupReserve({ roster, matchup, useRosterReserve }) {
  if (!roster || !matchup) return { bench: [], reserve: [], taxi: [] };
  const starters = new Set((matchup.starters ?? []).map(String));
  const reserve = useRosterReserve
    ? getReservePlayerIds(roster).filter((id) => !starters.has(id))
    : [];
  const reserveSet = new Set(reserve);
  const taxi = useRosterReserve
    ? getTaxiPlayerIds(roster).filter((id) => !starters.has(id) && !reserveSet.has(id))
    : [];
  const taxiSet = new Set(taxi);
  const source = matchup.players?.length ? matchup.players : (roster.players ?? []);
  const bench = [...new Set(source.map(String))]
    .filter((id) => id && id !== '0' && !starters.has(id) && !reserveSet.has(id) && !taxiSet.has(id));
  return { bench, reserve, taxi };
}
