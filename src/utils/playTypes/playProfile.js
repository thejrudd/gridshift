// playProfile.js — turns the season's play insights into what one player, one
// opponent, and one league's scoring rules need.

import { ordinal } from '../playerSeason/dashboardModel.js';
import { calcPoints } from '../scoringEngine.js';
import { nameKey } from '../teamSeason/teamDashboardModel.js';
import { PLAY_LOOKS, PLAY_TYPES, PROFILE_CELLS } from './playTypeModel.js';

const MIN_PLAYER_PLAYS = 20;

/** `[{ team, value, rank }]` for one adjusted rating. The best defense is the lowest; the best offense the highest. */
export function rankAdjusted(insights, side = 'defense', kind = 'all') {
  const direction = side === 'defense' ? 1 : -1;
  const rows = Object.entries(insights?.teams ?? {})
    .filter(([, entry]) => entry[side]?.[kind] != null)
    .map(([team, entry]) => ({ team, value: entry[side][kind] }))
    .sort((a, b) => (a.value - b.value) * direction || a.team.localeCompare(b.team));
  let rank = 0;
  return rows.map((row, index) => {
    if (index === 0 || row.value !== rows[index - 1].value) rank = index + 1;
    return { ...row, rank };
  });
}

/** The opponent's adjusted rating against what a position does most: runs for a back, passes for the rest. */
export function adjustedDefenseFor(insights, team, position) {
  if (!PROFILE_CELLS[position]) return null;
  const kind = position === 'RB' ? 'run' : 'pass';
  const rows = rankAdjusted(insights, 'defense', kind);
  const row = rows.find((entry) => entry.team === team);
  return row ? { ...row, kind, label: `${kind} defense`, count: rows.length } : null;
}

export function formatAdjusted(value) {
  if (value == null) return '–';
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}%`;
}

/** "Best", "8th best", "3rd worst", "Worst". */
export function describeDefenseRank(rank, count) {
  if (!rank || !count) return null;
  const best = rank <= count / 2;
  const place = best ? rank : count + 1 - rank;
  const word = best ? 'best' : 'worst';
  return place === 1 ? word[0].toUpperCase() + word.slice(1) : `${ordinal(place)} ${word}`;
}

/** The provider entry for a Sleeper player: same position and name, then same team when a name repeats. */
export function findPlayProfilePlayer(insights, { name, team, position } = {}) {
  const key = nameKey(name);
  if (!key) return null;
  const matches = (insights?.players ?? []).filter((entry) => entry.position === position && nameKey(entry.name) === key);
  return matches.find((entry) => entry.team === team) ?? (matches.length === 1 ? matches[0] : null);
}

/**
 * How a player is used by play type, beside what the opponent allows on the
 * same plays. Null when the player has too few plays or no opponent.
 */
export function buildPlayProfile({ insights, name, team, position, opponent, scoring }) {
  const cells = PROFILE_CELLS[position];
  const player = cells ? findPlayProfilePlayer(insights, { name, team, position }) : null;
  if (!player || player.n < MIN_PLAYER_PLAYS || !insights.teams[opponent]) return null;
  const points = (stats) => calcPoints(stats, scoring, position);
  const each = (cell) => (cell?.n ? points(cell.stats) / cell.n : null);
  const rows = cells.map((cell) => {
    const own = player.cells[cell.id];
    const allowed = Object.entries(insights.teams)
      .map(([abbr, entry]) => ({ team: abbr, value: each(entry.allowed[position]?.[cell.id]) }))
      .filter((entry) => entry.value != null)
      .sort((a, b) => a.value - b.value);
    const theirs = allowed.find((entry) => entry.team === opponent) ?? null;
    return {
      id: cell.id,
      label: cell.label,
      look: Boolean(cell.look),
      share: (own?.n ?? 0) / player.n,
      n: own?.n ?? 0,
      each: each(own),
      allowed: theirs?.value ?? null,
      rank: theirs ? allowed.filter((entry) => entry.value < theirs.value).length + 1 : null,
      teamCount: allowed.length,
    };
  });
  // Expected points cover catches and carries, so the average beside them does too.
  const base = position === 'QB' ? null : cells.reduce((sum, cell) => sum + points(player.cells[cell.id]?.stats ?? {}), 0) / player.games;
  return {
    rows: rows.filter((row) => !row.look),
    looks: rows.filter((row) => row.look),
    points: base,
    expected: position === 'QB' ? null : points(player.expected) / player.games,
  };
}

const share = (part, whole) => (whole > 0 ? part / whole : null);
const total = (rows, valueOf) => rows.reduce((sum, row) => sum + (Number(valueOf(row)) || 0), 0);

/** Snap share, target share, and red zone chances per game, from the league's weekly stats before `beforeWeek`. */
export function buildUsageFacts({ playerId, position, weeklyStats, beforeWeek = Infinity }) {
  const played = (weeklyStats?.[playerId] ?? [])
    .filter((entry) => Number(entry.week) < Number(beforeWeek) && Number(entry.off_snp) > 0);
  if (!played.length) return { snapShare: null, targetShare: null, redZone: null };
  let targetShare = null;
  if (position !== 'QB') {
    const games = new Set(played.filter((entry) => entry.team).map((entry) => `${entry.week}:${entry.team.toUpperCase()}`));
    let teamTargets = 0;
    for (const [id, entries] of Object.entries(weeklyStats)) {
      if (id.startsWith('TEAM_')) continue; // Sleeper's own team total row
      for (const entry of entries) {
        if (entry.rec_tgt && entry.team && games.has(`${entry.week}:${entry.team.toUpperCase()}`)) teamTargets += Number(entry.rec_tgt);
      }
    }
    targetShare = share(total(played.filter((entry) => entry.team), (entry) => entry.rec_tgt), teamTargets);
  }
  const redZoneKeys = position === 'QB' ? ['pass_rz_att', 'rush_rz_att'] : ['rec_rz_tgt', 'rush_rz_att'];
  const hasRedZone = weeklyStats[playerId].some((entry) => redZoneKeys.some((key) => entry[key] != null));
  const withTeam = played.filter((entry) => Number(entry.tm_off_snp) > 0);
  return {
    snapShare: position === 'QB' ? null : share(total(withTeam, (entry) => entry.off_snp), total(withTeam, (entry) => entry.tm_off_snp)),
    targetShare,
    redZone: hasRedZone ? total(played, (entry) => total(redZoneKeys, (key) => entry[key])) / played.length : null,
  };
}

/** Rows for PlayMix: each side's share of plays and success rate, by type and by look. */
export function playMixRows(sides) {
  const read = (group, id) => sides.map(({ mix }) => {
    const [n, good] = mix[group][id];
    // A sack can never succeed, so its rate would say nothing.
    return { n, share: share(n, mix.n) ?? 0, success: id === 'sack' ? null : share(good, n) };
  });
  return {
    types: PLAY_TYPES.map((type) => ({ ...type, values: read('types', type.id) })),
    looks: PLAY_LOOKS.map((look) => ({ ...look, values: read('looks', look.id) })),
  };
}
