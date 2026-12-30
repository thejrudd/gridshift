import { getHeatmapPlayerGameTeam, isHeatmapInactiveWeek } from './fantasyHeatmapData.js';
import { normalizeIDPPos } from './idpEngine.js';
import { isTeamDefensePosition } from './nflPlays/playerNameIndex.js';
import { isFinalScheduleEntry } from './matchupTaleOfTape.js';
import { getCompletedWeeks } from './playerDefensePerformance.js';
import { calcPoints, getPositionScoringSettings, STAT_TO_SCORING_KEY } from './scoringEngine.js';

/*
 * Weekly points of a team defense or IDP player by scoring group, and how much
 * each opponent allows in the same groups (docs/Player Matchup Drilldown.md).
 *
 * The player's weeks are the drilldown's own breakdown rows, and opponent totals
 * come from calcPoints(), so the groups follow the league's rules and always add
 * up to the displayed total. A rule no group names lands in "Other" rather than
 * disappearing.
 */

const GROUPS = {
  tackles: { label: 'Tackles', color: 'var(--color-scoring-passing)' },
  line: { label: 'Behind the line', color: 'var(--color-scoring-receiving)' },
  sacks: { label: 'Sacks', color: 'var(--color-scoring-receiving)' },
  coverage: { label: 'Coverage', color: 'var(--color-scoring-special)' },
  takeaways: { label: 'Takeaways & scores', color: 'var(--color-scoring-bonus)' },
  points: { label: 'Low score bonus', color: 'var(--color-scoring-rushing)' },
  yards: { label: 'Yards allowed', color: 'var(--color-scoring-idp)' },
  stops: { label: 'Stops', color: 'var(--color-scoring-negative)' },
  kickReturns: { label: 'Kick returns', color: 'var(--color-scoring-special)' },
  puntReturns: { label: 'Punt returns', color: 'var(--color-scoring-kicking)' },
  special: { label: 'Special teams plays', color: 'var(--color-scoring-dst)' },
  other: { label: 'Other', color: 'var(--color-scoring-other)' },
};

// Coverage already holds the kick return color for IDP players.
const groupInfo = (id, pool) => (id === 'kickReturns' && pool !== 'DEF' ? { ...GROUPS[id], color: 'var(--color-scoring-rushing)' } : GROUPS[id]);

const SPECIAL = /^(def_st_|st_|blk_kick|idp_blk_kick|fg_ret_)|^(kr|pr|ret)_td$/;
const KICK_RETURNS = /^(def_)?kr_yd/;
const PUNT_RETURNS = /^(def_)?pr_yd/;
const TAKEAWAYS = /^(idp_)?(int|ff|fr|fum_rec|fum_ret|def_td|safe|safety)(_|$)|^def_(td|2pt|1pt_safe|int_td|fum_td|ff)$|^bonus_def_/;

const DST_RULES = [
  ['special', SPECIAL],
  ['kickReturns', KICK_RETURNS],
  ['puntReturns', PUNT_RETURNS],
  ['points', /^pts_allow/],
  ['yards', /^yds_allow/],
  ['takeaways', TAKEAWAYS],
  ['sacks', /^(sack|qb_hit)/],
  ['tackles', /^tkl/],
  ['stops', /^def_(3_and_out|4_and_stop|forced_punts|pass_def)/],
];
const IDP_RULES = [
  ['special', SPECIAL],
  ['kickReturns', KICK_RETURNS],
  ['puntReturns', PUNT_RETURNS],
  ['line', /^(idp_(sack|qb_?hit|tkl_loss)|bonus_sack)/],
  ['tackles', /^(idp_tkl|bonus_tkl)/],
  ['coverage', /^idp_(pd|pass_def)/],
  ['takeaways', TAKEAWAYS],
];
// The groups every player at the position can score in. The rest (a cornerback
// who returns punts) show only for a player who has scored there.
const CORE_IDP_GROUPS = new Set(['tackles', 'line', 'coverage', 'takeaways']);

// A group most team-games score nothing in has no meaningful order of teams.
const RARE_ZERO_SHARE = 0.5;
const TIERS = [
  { id: 'strong', label: 'Stingy' },
  { id: 'middle', label: 'Average' },
  { id: 'weak', label: 'Generous' },
];

const ROUNDING_GAP = 0.05;

const round2 = value => Math.round(value * 100) / 100;
const mean = values => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

/** 'DEF', 'DL', 'LB' or 'DB'; null for every other position. */
export function getDefensivePool(position) {
  if (isTeamDefensePosition(position)) return 'DEF';
  return normalizeIDPPos(String(position ?? '').toUpperCase());
}

export function getDefensiveScoringGroupId(key, pool) {
  const rule = (pool === 'DEF' ? DST_RULES : IDP_RULES).find(([, pattern]) => pattern.test(String(key ?? '')));
  return rule?.[0] ?? 'other';
}

// A bracket ("14-20 Points Allowed") or bonus is earned once, so no count.
const hasCount = key => !/^(pts_allow_|yds_allow_|bonus_)|_\dp$/.test(key);

/** Breakdown rows folded into ordered groups that sum to `total`. */
export function groupDefensiveRows(rows = [], pool, total = null) {
  const groups = new Map();
  const add = (id, row) => {
    const group = groups.get(id) ?? { id, ...groupInfo(id, pool), pts: 0, rows: [] };
    group.pts = round2(group.pts + row.pts);
    group.rows.push(row);
    groups.set(id, group);
  };
  let sum = 0;
  (rows ?? []).forEach((row) => {
    const key = String(row.key ?? row.statKey ?? '');
    // The breakdown rounds row by row and books the leftover cents as a row.
    if (key === 'scoring_adjustment' && Math.abs(row.pts) < ROUNDING_GAP) return;
    sum += row.pts;
    add(getDefensiveScoringGroupId(key, pool), {
      key,
      label: String(row.label ?? key).replace(/^DST /, '').replace(/^ST /, 'Special Teams '),
      count: hasCount(key) && row.statVal != null ? row.statVal : null,
      pts: row.pts,
    });
  });
  const gap = total == null ? 0 : round2(total - sum);
  if (Math.abs(gap) >= ROUNDING_GAP) add('other', { key: 'scoring_adjustment', label: 'Scoring Adjustment', count: null, pts: gap });
  return Object.keys(GROUPS).map(id => groups.get(id)).filter(Boolean);
}

/* One stat line's points by group, for the league-wide pool: the full breakdown
   rows cost too much across every defender and week on a phone. */
function scoreGroups(entry, settings, total, pool) {
  const groups = {};
  let sum = 0;
  for (const [statKey, value] of Object.entries(entry)) {
    const scoringKey = STAT_TO_SCORING_KEY[statKey];
    const pts = scoringKey ? (Number(value) || 0) * (settings[scoringKey] || 0) : 0;
    if (!pts) continue;
    const id = getDefensiveScoringGroupId(scoringKey, pool);
    groups[id] = (groups[id] ?? 0) + pts;
    sum += pts;
  }
  if (Math.abs(total - sum) >= ROUNDING_GAP) groups.other = (groups.other ?? 0) + total - sum;
  return groups;
}

/* Every opponent-week in the pool: { opponent → week → { total, groups } }. */
function buildAllowed({ pool, weeklyStats, players, scheduleMap, scoringSettings, weeks }) {
  const allowed = new Map();
  const settingsByPosition = {};
  for (const [playerId, entries] of Object.entries(weeklyStats ?? {})) {
    const player = players?.[playerId];
    if (!player || !Array.isArray(entries) || getDefensivePool(player.position) !== pool) continue;
    const settings = settingsByPosition[player.position] ??= getPositionScoringSettings(scoringSettings, player.position);
    for (const entry of entries) {
      const week = Number(entry?.week);
      if (!weeks.has(week) || isHeatmapInactiveWeek(entry)) continue;
      const team = getHeatmapPlayerGameTeam(entry, player, entries);
      const scheduleEntry = scheduleMap?.[week]?.[team];
      const opponent = scheduleEntry?.opp;
      // A week in progress counts only its finished games.
      if (!opponent || opponent === team || !isFinalScheduleEntry(scheduleEntry)) continue;
      const total = calcPoints(entry, scoringSettings, player.position);
      if (!allowed.has(opponent)) allowed.set(opponent, new Map());
      const byWeek = allowed.get(opponent);
      if (!byWeek.has(week)) byWeek.set(week, { total: 0, groups: {} });
      const game = byWeek.get(week);
      game.total += total;
      Object.entries(scoreGroups(entry, settings, total, pool)).forEach(([id, pts]) => { game.groups[id] = (game.groups[id] ?? 0) + pts; });
    }
  }
  return allowed;
}

/* Rank 1 allows the fewest points. Equal averages share a rank. */
function rankAllowed(allowed, read) {
  const values = [];
  const teams = [...allowed].map(([team, byWeek]) => {
    const games = [...byWeek.values()].map(read);
    values.push(...games);
    return { team, perGame: round2(mean(games)) };
  }).sort((left, right) => left.perGame - right.perGame || left.team.localeCompare(right.team));
  let rank = 0;
  const ranks = new Map(teams.map((row, index) => {
    if (!index || row.perGame !== teams[index - 1].perGame) rank = index + 1;
    return [row.team, rank];
  }));
  const zeroShare = values.length ? values.filter(value => Math.abs(value) < 0.005).length / values.length : 1;
  return { ranks, teamCount: teams.length, rare: zeroShare > RARE_ZERO_SHARE };
}

/** "the 3rd most", "the fewest": where a rank sits, from the nearer end. */
export function describeAllowedRank(rank, teamCount) {
  if (rank == null || !teamCount) return null;
  const fewest = rank <= teamCount / 2;
  const place = fewest ? rank : teamCount + 1 - rank;
  const suffix = place % 100 > 10 && place % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][place % 10] ?? 'th';
  return `${place === 1 ? '' : `${place}${suffix} `}${fewest ? 'fewest' : 'most'}`;
}

/**
 * @param {object} options
 * @param {Array} options.playerWeeks  the drilldown's own week rows
 *   ({ week, opponent, isHome, points, rows }), so averages match the dialog.
 * @returns null for a position that is not defensive.
 */
export function buildDefensiveMatchup({
  position,
  oppTeam = null,
  playerWeeks = [],
  weeklyStats = {},
  players = {},
  scheduleMap = {},
  scoringSettings = {},
  currentWeek = null,
} = {}) {
  const pool = getDefensivePool(position);
  if (!pool) return null;
  const weeks = new Set(getCompletedWeeks(scheduleMap, undefined, currentWeek));
  const allowed = buildAllowed({ pool, weeklyStats, players, scheduleMap, scoringSettings, weeks });
  const overall = rankAllowed(allowed, game => game.total);
  const { ranks, teamCount } = overall;

  const games = playerWeeks.map(row => ({ ...row, groups: groupDefensiveRows(row.rows, pool, row.points) }));
  const pointsIn = (game, id) => game.groups.find(group => group.id === id)?.pts ?? 0;
  const scoredByPool = new Set([...allowed.values()].flatMap(byWeek => [...byWeek.values()])
    .flatMap(game => Object.entries(game.groups).filter(([, pts]) => Math.abs(pts) >= 0.005).map(([id]) => id)));
  const scoredByPlayer = new Set(games.flatMap(game => game.groups.map(group => group.id)));
  const isShown = id => scoredByPlayer.has(id)
    || (id !== 'other' && scoredByPool.has(id) && (pool === 'DEF' || CORE_IDP_GROUPS.has(id)));

  const groups = Object.keys(GROUPS).filter(isShown).map((id) => {
    const ranking = id === 'other' ? null : rankAllowed(allowed, game => game.groups[id] ?? 0);
    return {
      id,
      ...groupInfo(id, pool),
      average: mean(games.map(game => pointsIn(game, id))),
      rank: ranking && !ranking.rare ? ranking.ranks.get(oppTeam) ?? null : null,
      rare: Boolean(ranking?.rare),
    };
  });

  const edge = Math.ceil(teamCount / 4);
  const tierOf = (team) => {
    const rank = ranks.get(team);
    if (rank == null) return null;
    return rank <= edge ? 'strong' : rank > teamCount - edge ? 'weak' : 'middle';
  };
  const mostlyZero = games.filter(game => Math.abs(game.points) < 0.005).length > games.length * RARE_ZERO_SHARE;
  const tiers = pool !== 'DEF' || overall.rare || mostlyZero || !games.some(game => tierOf(game.opponent)) ? null
    : TIERS.map((tier) => {
      const gameRows = games.filter(game => tierOf(game.opponent) === tier.id);
      return { ...tier, games: gameRows.length, ppg: mean(gameRows.map(game => game.points)), gameRows };
    });

  return {
    pool,
    poolLabel: pool === 'DEF' ? 'D/STs' : `${pool}s`,
    groups,
    ranks,
    teamCount,
    rare: overall.rare,
    tiers,
    tierOf,
  };
}
