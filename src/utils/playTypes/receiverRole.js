// receiverRole.js — slot or outside receiver, from Sleeper's depth chart.
//
// Sleeper lists the current role only, so a receiver's past games count under
// the role he has today. Players with no depth chart spot have no role.

import { getCachedOffenseAllowedTable, getHeatmapCompletedGameWeeks } from '../fantasyHeatmapData.js';

export const RECEIVER_ROLE_LABELS = Object.freeze({ slot: 'Slot', outside: 'Outside' });

const ROLES = { SWR: 'slot', LWR: 'outside', RWR: 'outside' };
const byRole = new WeakMap(); // players -> { slot, outside }

export function receiverRole(player) {
  return player?.position === 'WR' ? ROLES[String(player.depth_chart_position ?? '').toUpperCase()] ?? null : null;
}

/** Only the receivers in one role. The same `players` object always returns the same result, so table caches hold. */
export function playersInReceiverRole(players, role) {
  if (!players || !RECEIVER_ROLE_LABELS[role]) return players;
  if (!byRole.has(players)) {
    const roles = { slot: {}, outside: {} };
    for (const [id, player] of Object.entries(players)) {
      const own = receiverRole(player);
      if (own) roles[own][id] = player;
    }
    byRole.set(players, roles);
  }
  return byRole.get(players)[role];
}

/** `Map(team -> { average, rank })` of points each defense allowed to one receiver role before `beforeWeek`; 1st allows the fewest. */
export function rankAllowedToReceiverRole({ role, weeklyStats, players, scheduleMap, scoring, beforeWeek = Infinity }) {
  if (!weeklyStats || !players || !scheduleMap) return new Map();
  const table = getCachedOffenseAllowedTable(weeklyStats, playersInReceiverRole(players, role), scheduleMap, scoring, 'pts');
  if (!Object.keys(table).length) return new Map();
  const weeks = Object.keys(scheduleMap).map(Number).filter((week) => week < Number(beforeWeek));
  const teams = new Set(weeks.flatMap((week) => Object.keys(scheduleMap[week] ?? {})));
  const rows = [...teams].flatMap((team) => {
    const played = getHeatmapCompletedGameWeeks(scheduleMap, team, weeks);
    if (!played.length) return [];
    const total = played.reduce((sum, week) => sum + (table[scheduleMap[week][team].opp?.toUpperCase()]?.WR?.[week] ?? 0), 0);
    return [{ team, average: total / played.length }];
  }).sort((a, b) => a.average - b.average);
  let rank = 0;
  return new Map(rows.map((row, index) => {
    if (index === 0 || row.average !== rows[index - 1].average) rank = index + 1;
    return [row.team, { average: row.average, rank }];
  }));
}
