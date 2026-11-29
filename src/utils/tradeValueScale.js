import { calcPointsFromTotals } from './scoringEngine.js';
import { getProviderIdentityKey, getProviderPlayerIdentity } from './providerPlayerIdentity.js';

export const LEGACY_TRADE_VALUE_SCALE_IDS = Object.freeze([
  'league-utility-0-100-v1',
  'fantasy-viability-0-100-v2',
  'fantasy-baseline-0-100-v3',
]);
export const TRADE_VALUE_SCALE_ID = 'fantasy-baseline-0-100-v4';
export const TRADE_VALUE_SCALE_MIN = 0;
export const TRADE_VALUE_SCALE_MAX = 100;

export function fmtTradeValue(value) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return Math.round(Number(value)).toLocaleString();
}

// Partial side totals read "62+" with this count beside them.
export function formatUnvaluedCount(count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  return `${n} without a value`;
}

const POSITION_GROUPS = ['QB', 'RB', 'WR', 'TE', 'K', 'DL', 'LB', 'DB', 'DEF'];
const GROUP_ALIASES = {
  QB: 'QB', RB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE', K: 'K', PK: 'K', KICKER: 'K',
  DL: 'DL', DE: 'DL', DT: 'DL', EDG: 'DL', EDGE: 'DL', NT: 'DL',
  LB: 'LB', ILB: 'LB', OLB: 'LB', MLB: 'LB',
  DB: 'DB', CB: 'DB', S: 'DB', SS: 'DB', FS: 'DB',
  DEF: 'DEF', DST: 'DEF', 'D/ST': 'DEF',
};
const SLOT_GROUPS = {
  QB: ['QB'], RB: ['RB'], WR: ['WR'], TE: ['TE'], K: ['K'], PK: ['K'], KICKER: ['K'],
  DEF: ['DEF'], DST: ['DEF'], 'D/ST': ['DEF'],
  DL: ['DL'], DE: ['DL'], DT: ['DL'], EDG: ['DL'], EDGE: ['DL'],
  LB: ['LB'], ILB: ['LB'], OLB: ['LB'], MLB: ['LB'],
  DB: ['DB'], CB: ['DB'], S: ['DB'], SS: ['DB'], FS: ['DB'],
  FLEX: ['RB', 'WR', 'TE'], REC_FLEX: ['RB', 'WR', 'TE'], WRT_FLEX: ['RB', 'WR', 'TE'],
  WRRB_FLEX: ['RB', 'WR'], RBWR_FLEX: ['RB', 'WR'], RB_WR: ['RB', 'WR'],
  WR_TE: ['WR', 'TE'], WRTE_FLEX: ['WR', 'TE'], 'WR/TE': ['WR', 'TE'],
  'RB/WR': ['RB', 'WR'], 'WR/RB': ['RB', 'WR'],
  'RB/WR/TE': ['RB', 'WR', 'TE'], 'WR/RB/TE': ['RB', 'WR', 'TE'], 'WR/TE/RB': ['RB', 'WR', 'TE'],
  SUPER_FLEX: ['QB', 'RB', 'WR', 'TE'], SUPERFLEX: ['QB', 'RB', 'WR', 'TE'], OP: ['QB', 'RB', 'WR', 'TE'],
  IDP: ['DL', 'LB', 'DB'], IDP_FLEX: ['DL', 'LB', 'DB'], FLEX_IDP: ['DL', 'LB', 'DB'], DP: ['DL', 'LB', 'DB'],
};

const BENCH_SLOT_NAMES = new Set(['BN', 'BENCH']);
const NON_STARTER_SLOT_NAMES = new Set(['BN', 'BENCH', 'IR', 'INJ', 'TAXI', 'RES', 'RESERVE']);
const SLOT_FILLER_TOKENS = new Set(['FLEX', 'SLOT', 'CUSTOM', 'UTIL', 'UTILITY', 'ANY', 'STARTER', 'PLAYER', 'POS', 'POSITION']);
const SPECIAL_FLEX_ALIASES = {
  OFF: ['QB', 'RB', 'WR', 'TE'],
  OFFENSE: ['QB', 'RB', 'WR', 'TE'],
  OFF_FLEX: ['QB', 'RB', 'WR', 'TE'],
  OFFENSE_FLEX: ['QB', 'RB', 'WR', 'TE'],
  DEFENSE: ['DL', 'LB', 'DB'],
  DEF_FLEX: ['DL', 'LB', 'DB'],
  DEFENSE_FLEX: ['DL', 'LB', 'DB'],
  IDP_ANY: ['DL', 'LB', 'DB'],
};

function dedupePositionGroups(rawList) {
  const seen = new Set();
  for (const raw of rawList) {
    const group = normalizeTradePositionGroup(raw);
    if (group) seen.add(group);
  }
  if (!seen.size) return null;
  return POSITION_GROUPS.filter((group) => seen.has(group));
}

function isBenchSlot(rawSlot) {
  if (rawSlot && typeof rawSlot === 'object' && !Array.isArray(rawSlot)) {
    const type = String(rawSlot.type ?? rawSlot.slotType ?? rawSlot.kind ?? rawSlot.name ?? rawSlot.code ?? '').trim().toUpperCase();
    return BENCH_SLOT_NAMES.has(type) || rawSlot.isBench === true;
  }
  return BENCH_SLOT_NAMES.has(String(rawSlot ?? '').trim().toUpperCase());
}

/**
 * Resolve any roster slot into canonical eligible position groups.
 * Supports:
 * - Standard Sleeper/ESPN slot strings (`RB`, `FLEX`, `SUPER_FLEX`, `IDP_FLEX`)
 * - Arbitrary custom flex strings (`RB/TE`, `QB_WR`, `DL-LB`, `RB_TE_FLEX`)
 * - Structured GridShift Fantasy slot definitions (`{ eligible: ['RB', 'TE'] }`,
 *   `{ positions: [...] }`, `{ groups: [...] }`, or a raw position array)
 * Returns null for bench, IR, taxi, or unrecognized non-starter slots.
 */
export function resolveTradeSlotGroups(rawSlot) {
  if (rawSlot == null) return null;
  if (Array.isArray(rawSlot)) return dedupePositionGroups(rawSlot);
  if (typeof rawSlot === 'object') {
    if (rawSlot.isBench === true || rawSlot.isReserve === true || rawSlot.isTaxi === true) return null;
    const explicitList = rawSlot.eligible ?? rawSlot.eligiblePositions ?? rawSlot.positions ?? rawSlot.groups;
    if (Array.isArray(explicitList) && explicitList.length) {
      return dedupePositionGroups(explicitList);
    }
    const fallbackName = rawSlot.code ?? rawSlot.slot ?? rawSlot.name ?? rawSlot.type;
    return fallbackName != null ? resolveTradeSlotGroups(fallbackName) : null;
  }

  const slot = String(rawSlot).trim().toUpperCase();
  if (!slot || NON_STARTER_SLOT_NAMES.has(slot)) return null;
  if (SLOT_GROUPS[slot]) return SLOT_GROUPS[slot];
  if (SPECIAL_FLEX_ALIASES[slot]) return SPECIAL_FLEX_ALIASES[slot];

  // Dynamic parse for custom delimited flex strings like `RB/TE`, `QB_WR`, `DL-LB-FLEX`.
  const tokens = slot.split(/[/_\-,|+:\s]+/).filter(Boolean);
  if (!tokens.length) return null;
  const groups = [];
  for (const token of tokens) {
    if (SLOT_FILLER_TOKENS.has(token)) continue;
    if (SLOT_GROUPS[token]) {
      groups.push(...SLOT_GROUPS[token]);
      continue;
    }
    if (SPECIAL_FLEX_ALIASES[token]) {
      groups.push(...SPECIAL_FLEX_ALIASES[token]);
      continue;
    }
    const normalized = normalizeTradePositionGroup(token);
    if (normalized) groups.push(normalized);
    else return null;
  }
  return dedupePositionGroups(groups);
}

export function normalizeTradePositionGroup(position) {
  return GROUP_ALIASES[String(position ?? '').trim().toUpperCase()] ?? null;
}

export function getTradeCurrentContextLabels(context) {
  if (!context) return [];
  const injury = String(context.injury ?? '').trim();
  const practiceStatus = context.practiceReports?.at(-1)?.status;
  return [
    Number.isFinite(context.weeklyProjection) ? `BDL ${context.weeklyProjection.toFixed(1)} proj` : null,
    context.gameStatus ? `BDL ${context.gameStatus}` : null,
    injury ? `Injury: ${injury.slice(0, 30)}` : null,
    practiceStatus ? `Practice ${practiceStatus}` : null,
    context.active === false ? 'BDL inactive' : null,
  ].filter(Boolean);
}

/** Join optional, fresh BDL context by exact name/team/position identity. */
export function buildTradeCurrentContextMap({
  players,
  projections = new Map(),
  projectionFresh = false,
  designations = [],
  designationsFresh = false,
} = {}) {
  const result = new Map();
  const playerIdsByKey = new Map();
  Object.entries(players ?? {}).forEach(([id, player]) => {
    const key = getProviderIdentityKey(getProviderPlayerIdentity({
      name: player?.full_name || [player?.first_name, player?.last_name].filter(Boolean).join(' '),
      team: player?.team,
      position: player?.position,
    }));
    if (!key) return;
    const ids = playerIdsByKey.get(key) ?? [];
    ids.push(String(id));
    playerIdsByKey.set(key, ids);
  });

  const designationsByKey = new Map();
  if (designationsFresh) {
    (designations ?? []).forEach((row) => {
      const name = [row?.player?.first_name, row?.player?.last_name].filter(Boolean).join(' ');
      const key = getProviderIdentityKey(getProviderPlayerIdentity({
        name,
        team: row?.team?.abbreviation,
        position: row?.position ?? row?.player?.position_abbreviation ?? row?.player?.position,
      }));
      if (!key) return;
      const matches = designationsByKey.get(key) ?? [];
      matches.push(row);
      designationsByKey.set(key, matches);
    });
  }

  const ids = new Set([
    ...(projectionFresh ? projections.keys() : []),
    ...(designationsFresh ? [...designationsByKey.keys()].flatMap((key) => playerIdsByKey.get(key) ?? []) : []),
  ]);
  ids.forEach((id) => {
    const context = {};
    const projection = projectionFresh ? projections.get(String(id)) : null;
    if (Number.isFinite(projection?.projected)) {
      context.weeklyProjection = projection.projected;
      context.projectionUpdatedAt = projection?.factors?.providerCollectedAt ?? null;
    }
    if (designationsFresh) {
      const player = players?.[id];
      const key = getProviderIdentityKey(getProviderPlayerIdentity({
        name: player?.full_name || [player?.first_name, player?.last_name].filter(Boolean).join(' '),
        team: player?.team,
        position: player?.position,
      }));
      const matchingPlayerIds = key ? playerIdsByKey.get(key) ?? [] : [];
      const matches = key ? designationsByKey.get(key) ?? [] : [];
      if (matchingPlayerIds.length === 1 && matches.length === 1) {
        const row = matches[0];
        context.injury = row.injury ?? null;
        context.gameStatus = row.game_status ?? null;
        context.active = typeof row.active === 'boolean' ? row.active : null;
        context.practiceReports = (row.practice_reports ?? [])
          .filter((report) => report?.status)
          .map((report) => ({ date: report.date ?? null, status: report.status }));
        context.designationUpdatedAt = row.updated_at ?? null;
        // BDL's starter/did_not_play fields are postgame facts, so we
        // intentionally omit them from current/future Trade context.
      }
    }
    if (Object.values(context).some((value) => value != null && value !== '' && (!Array.isArray(value) || value.length))) {
      result.set(String(id), context);
    }
  });
  return result;
}

function getStarterEquivalents(rosterPositions = []) {
  const counts = Object.fromEntries(POSITION_GROUPS.map((group) => [group, 0]));
  const slots = Array.isArray(rosterPositions) ? rosterPositions : [];
  for (const rawSlot of slots) {
    const groups = resolveTradeSlotGroups(rawSlot);
    if (!groups?.length) continue;
    const share = 1 / groups.length;
    for (const group of groups) counts[group] += share;
  }
  return counts;
}

function numericStat(stats, keys) {
  for (const key of keys) {
    const value = Number(stats?.[key]);
    if (stats?.[key] != null && Number.isFinite(value)) return value;
  }
  return null;
}

function gamesPlayed(stats, rows = []) {
  const explicit = Number(stats?.gp ?? stats?.games_played ?? stats?.gamesPlayed);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  return rows.filter((row) => Number(row?.gp ?? row?.games_played ?? row?.gamesPlayed ?? 0) > 0
    || Object.entries(row ?? {}).some(([key, value]) => (
      !key.startsWith('_') && key !== 'week' && Number.isFinite(Number(value)) && Number(value) !== 0
    ))).length;
}

function roleVolume(position, stats) {
  const group = normalizeTradePositionGroup(position);
  if (!group || !stats) return null;
  if (group === 'QB') return (numericStat(stats, ['pass_att']) ?? 0) + (numericStat(stats, ['rush_att']) ?? 0);
  if (group === 'RB') {
    const attempts = numericStat(stats, ['rush_att']);
    const targets = numericStat(stats, ['rec_tgt', 'targets', 'tgt']);
    const receptions = numericStat(stats, ['rec']);
    return (attempts ?? 0) + (targets ?? receptions ?? 0);
  }
  if (group === 'WR' || group === 'TE') return numericStat(stats, ['rec_tgt', 'targets', 'tgt']) ?? numericStat(stats, ['rec']);
  if (group === 'K') {
    return ['fgm', 'fgmiss', 'xpm', 'xpmiss'].reduce((sum, key) => sum + (numericStat(stats, [key]) ?? 0), 0);
  }
  if (group === 'DL' || group === 'LB' || group === 'DB') {
    const tackles = numericStat(stats, ['idp_tkl'])
      ?? (numericStat(stats, ['idp_tkl_solo']) ?? 0) + (numericStat(stats, ['idp_tkl_ast']) ?? 0);
    return tackles
      + (numericStat(stats, ['idp_sack']) ?? 0)
      + (numericStat(stats, ['idp_int']) ?? 0)
      + (numericStat(stats, ['idp_pd', 'idp_pass_def']) ?? 0)
      + (numericStat(stats, ['idp_ff']) ?? 0)
      + (numericStat(stats, ['idp_fr', 'idp_fum_rec']) ?? 0)
      + (numericStat(stats, ['idp_qbhit', 'idp_qb_hit']) ?? 0);
  }
  if (group === 'DEF') {
    return (numericStat(stats, ['sack']) ?? 0)
      + (numericStat(stats, ['int']) ?? 0)
      + (numericStat(stats, ['def_ff']) ?? 0)
      + (numericStat(stats, ['def_td']) ?? 0)
      + (numericStat(stats, ['def_pass_def']) ?? 0);
  }
  return null;
}

const SNAP_FIELDS = {
  QB: ['off_snp', 'tm_off_snp'], RB: ['off_snp', 'tm_off_snp'], WR: ['off_snp', 'tm_off_snp'], TE: ['off_snp', 'tm_off_snp'],
  DL: ['def_snp', 'tm_def_snp'], LB: ['def_snp', 'tm_def_snp'], DB: ['def_snp', 'tm_def_snp'],
};
const RECENT_ROLE_WEEKS = 4;

/**
 * Share of team snaps over the team's most recent games, with the number of
 * team games observed, or null when snaps are not reported. Games the player
 * sat out still count, so an inactive player shows a zero share.
 */
function snapShare(position, rows = [], totals = null) {
  const [ownKey, teamKey] = SNAP_FIELDS[normalizeTradePositionGroup(position)] ?? [];
  if (!ownKey) return null;
  const recent = rows.filter((row) => Number(row?.[teamKey]) > 0)
    .sort((left, right) => Number(left?.week ?? 0) - Number(right?.week ?? 0))
    .slice(-RECENT_ROLE_WEEKS);
  const source = recent.length ? recent : (Number(totals?.[teamKey]) > 0 ? [totals] : []);
  const teamSnaps = source.reduce((sum, row) => sum + Number(row[teamKey]), 0);
  if (!teamSnaps) return null;
  const ownSnaps = source.reduce((sum, row) => sum + (Number(row?.[ownKey]) || 0), 0);
  return {
    share: Math.max(0, Math.min(1, ownSnaps / teamSnaps)),
    games: recent.length || Math.max(1, Number(totals?.gp) || 0),
  };
}

function quantile(values, q) {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

/**
 * Fill every team's lineup the way managers would: dedicated slots first, then
 * flex slots (narrowest first) with the best remaining eligible player. The
 * last player started at each position is that position's baseline, so
 * superflex and IDP flex demand move the baselines without hand tuning.
 */
function computePositionBaselines(pointsByGroup, rosterPositions, teams) {
  const sorted = new Map(POSITION_GROUPS.map((group) => [
    group,
    [...(pointsByGroup.get(group) ?? [])].sort((left, right) => right - left),
  ]));
  const started = Object.fromEntries(POSITION_GROUPS.map((group) => [group, 0]));
  const flexSlots = [];
  for (const rawSlot of Array.isArray(rosterPositions) ? rosterPositions : []) {
    const groups = resolveTradeSlotGroups(rawSlot);
    if (!groups?.length) continue;
    if (groups.length === 1) started[groups[0]] += teams;
    else flexSlots.push(groups);
  }
  flexSlots.sort((left, right) => left.length - right.length);
  // A position that only reaches the lineup through flex, with nobody good
  // enough to start there, is measured against that flex slot's cutoff.
  const flexCutoff = new Map();
  for (const groups of flexSlots) {
    for (let team = 0; team < teams; team += 1) {
      let best = null;
      for (const group of groups) {
        const next = sorted.get(group)[started[group]];
        if (Number.isFinite(next) && (best == null || next > sorted.get(best)[started[best]])) best = group;
      }
      if (!best) continue;
      const filled = sorted.get(best)[started[best]];
      started[best] += 1;
      for (const group of groups) flexCutoff.set(group, Math.min(flexCutoff.get(group) ?? Infinity, filled));
    }
  }
  const baselines = new Map();
  for (const group of POSITION_GROUPS) {
    const points = sorted.get(group);
    const starters = Math.min(started[group], points.length);
    if (starters > 0) baselines.set(group, { points: points[starters - 1], starterCount: starters });
    else if (points.length && flexCutoff.has(group)) baselines.set(group, { points: flexCutoff.get(group), starterCount: 0 });
  }
  return baselines;
}

const WAIVER_SAMPLE = 3;
const MIN_ROSTERED_SHARE = 0.5;
// A free agent who is Doubtful, Out, or on a reserve list cannot replace anyone this week.
const WAIVER_MIN_AVAILABILITY = 0.95;
// Managers rarely bench a second kicker or D/ST, so estimated bench depth skips them.
const UNBENCHED_GROUPS = new Set(['K', 'DEF']);

function rosteredPlayerIds(rosters) {
  const ids = new Set();
  for (const roster of rosters) {
    for (const key of ['players', 'reserve', 'taxi']) {
      for (const id of roster?.[key] ?? []) if (id != null) ids.add(String(id));
    }
  }
  return ids;
}

function positionLimit(settings, group) {
  const limits = Object.entries(GROUP_ALIASES)
    .filter(([, aliasGroup]) => aliasGroup === group)
    .map(([alias]) => Number(settings?.[`position_limit_${alias.toLowerCase()}`]))
    .filter((limit) => Number.isFinite(limit) && limit > 0);
  return limits.length ? Math.max(...limits) : null;
}

/**
 * The waiver line is what a manager can add for free at each position: the
 * average of the best few players nobody has rostered. With roster data it
 * comes straight from the league; without it (or while rosters are under half
 * full), bench spots are spread across
 * positions in proportion to starter slots (kickers and D/ST excluded, and
 * capped by any position limit) to estimate how deep each position is
 * rostered. Free agents' short samples are trusted like everyone else's. The
 * line can sit above the starter line when managers leave better players on
 * waivers than some of the ones they start.
 */
function computeWaiverLines({ poolByGroup, baselines, rosters, league }) {
  const teams = rosters.length;
  const rawSlots = Array.isArray(league?.roster_positions) ? league.roster_positions : [];
  const benchSlots = rawSlots.filter((slot) => isBenchSlot(slot)).length;
  // A league still drafting (or a mock) has empty rosters that would make every
  // player look freely available, so real rosters count once at least half full.
  const capacity = teams * rawSlots.filter((slot) => isBenchSlot(slot) || Boolean(resolveTradeSlotGroups(slot))).length;
  const leagueRostered = rosteredPlayerIds(rosters);
  const rostered = leagueRostered.size >= capacity * MIN_ROSTERED_SHARE ? leagueRostered : new Set();
  const benchedStartersPerTeam = [...baselines]
    .filter(([group]) => !UNBENCHED_GROUPS.has(group))
    .reduce((sum, [, { starterCount }]) => sum + starterCount, 0) / teams;
  const waiverLines = new Map();
  for (const [group, baseline] of baselines) {
    const pool = [...(poolByGroup.get(group) ?? [])].sort((left, right) => right.ppg - left.ppg);
    let available;
    if (rostered.size) {
      available = pool.filter((entry) => !rostered.has(entry.id) && entry.available);
    } else {
      const benchShare = benchedStartersPerTeam > 0 && !UNBENCHED_GROUPS.has(group)
        ? benchSlots * baseline.starterCount / benchedStartersPerTeam
        : 0;
      const limit = positionLimit(league?.settings, group);
      const depth = Math.round(baseline.starterCount + benchShare);
      available = pool.slice(limit ? Math.min(depth, teams * limit) : depth).filter((entry) => entry.available);
    }
    const sample = available.slice(0, WAIVER_SAMPLE);
    if (!sample.length) {
      waiverLines.set(group, Math.min(pool.at(-1)?.ppg ?? 0, baseline.points));
      continue;
    }
    const rawLine = sample.reduce((sum, entry) => sum + entry.ppg, 0) / sample.length;
    waiverLines.set(group, sample.reduce((sum, entry) => sum + rawLine + (entry.ppg - rawLine) * entry.trust, 0) / sample.length);
  }
  return waiverLines;
}

// Points between the waiver line and the starter line only help when a player
// fills in or covers a starter. Single-starter positions (1QB, TE, K, DEF,
// 1-slot IDP) receive a smaller bench-replacement credit (~0.18) so bench
// hoarding does not inflate VOW, ramping up to ~0.45 for multi-starter/flex
// positions (RB, WR, Superflex QB). Points above the starter line count in
// full; points below the waiver line are negative.
const MIN_BENCH_WEIGHT = 0.18;
const MAX_BENCH_WEIGHT = 0.45;

function benchWeightForDemand(startersPerTeam) {
  if (!Number.isFinite(startersPerTeam) || startersPerTeam <= 1) return MIN_BENCH_WEIGHT;
  const t = Math.min(1, startersPerTeam - 1);
  return MIN_BENCH_WEIGHT + (MAX_BENCH_WEIGHT - MIN_BENCH_WEIGHT) * t;
}

function valueOverWaivers(points, starterLine, waiverLine, benchWeight = MAX_BENCH_WEIGHT) {
  if (waiverLine >= starterLine) return points - waiverLine;
  if (points >= starterLine) return points - starterLine + benchWeight * (starterLine - waiverLine);
  if (points >= waiverLine) return benchWeight * (points - waiverLine);
  return points - waiverLine;
}

// One convex-above-replacement curve for every position: the waiver line
// scores 12, the top-tier starter pool (96th percentile VOW) anchors 100, and
// the balanced convex exponent (1.15) lifts weekly starters into a clear
// 48–82 tradable range above waivers while preserving elite separation.
// Uneven multi-player trades pair this with a league-relative Open Roster Spot
// adjustment rather than over-compressing individual starter scores.
const WAIVER_SCORE = 12;
const TOP_STARTER_QUANTILE = 0.96;
const PRODUCTION_CURVE_EXPONENT = 1.15;
const MIN_CURVE_SPREAD = 0.25;

/**
 * Compute the league-relative value of one open roster spot on uneven trades
 * (2-for-1, 3-for-1, etc.). Shallow leagues (8–10 teams) have stronger waiver
 * wires (~15–18), while deep leagues (16+ teams) have thinner waivers (~8–11).
 * Uses actual unrostered players' local values when rosters are populated,
 * falling back to a smooth league-size baseline otherwise.
 */
export function computeLeagueRosterSpotValue({ leagueUtilityValueMap = null, rosters = [], league = null } = {}) {
  const teams = Array.isArray(rosters) && rosters.length > 0
    ? rosters.length
    : Number(league?.total_rosters) || 12;
  const sizeBaseline = Math.max(7, Math.min(18, Math.round(24 - teams * 0.9)));

  if (!(leagueUtilityValueMap instanceof Map) || !leagueUtilityValueMap.size || !Array.isArray(rosters) || !rosters.length) {
    return sizeBaseline;
  }

  const rostered = rosteredPlayerIds(rosters);
  if (!rostered.size) return sizeBaseline;

  const freeAgentScores = [];
  for (const [id, score] of leagueUtilityValueMap) {
    if (rostered.has(String(id)) || !Number.isFinite(score) || score <= 0) continue;
    freeAgentScores.push(score);
  }
  if (freeAgentScores.length < 3) return sizeBaseline;

  freeAgentScores.sort((a, b) => b - a);
  const topSample = freeAgentScores.slice(0, 6);
  const sampleMedian = quantile(topSample, 0.5);
  if (!Number.isFinite(sampleMedian)) return sizeBaseline;

  // Blend observed waiver wire quality with league-size depth baseline and keep
  // bounded within [6, 18] so outliers never distort uneven trades.
  const blended = Math.round(sampleMedian * 0.65 + sizeBaseline * 0.35);
  return Math.max(6, Math.min(18, blended));
}

function buildProductionCurve(starterValues) {
  const topVow = Math.max(MIN_CURVE_SPREAD, quantile(starterValues, TOP_STARTER_QUANTILE) ?? MIN_CURVE_SPREAD);
  const medianVow = quantile(starterValues, 0.5);
  const decayScale = Math.max(MIN_CURVE_SPREAD, Number.isFinite(medianVow) && medianVow > 0 ? medianVow : topVow * 0.35);
  return (value) => {
    if (value >= 0) {
      const ratio = Math.min(1, value / topVow);
      return WAIVER_SCORE + (100 - WAIVER_SCORE) * Math.pow(ratio, PRODUCTION_CURVE_EXPONENT);
    }
    return WAIVER_SCORE * Math.exp(value / decayScale);
  };
}

// Mild current-availability discount. Dynasty spans several seasons, so a
// current absence carries half the redraft discount.
const AVAILABILITY_FACTORS = {
  QUESTIONABLE: 0.97, DOUBTFUL: 0.9, OUT: 0.85, SUS: 0.8, SUSPENDED: 0.8, IR: 0.7, PUP: 0.7, NFI: 0.7,
};
const RESERVE_STATUS_PATTERN = /INJURED RESERVE|PHYSICALLY UNABLE|NON[- ]FOOTBALL/;

export function getTradeAvailabilityFactor(player, context = null, format = 'redraft') {
  const designation = String(context?.gameStatus ?? player?.injury_status ?? '').trim().toUpperCase();
  const rosterStatus = String(player?.status ?? '').trim().toUpperCase();
  const factor = Math.min(
    AVAILABILITY_FACTORS[designation] ?? 1,
    RESERVE_STATUS_PATTERN.test(rosterStatus) ? AVAILABILITY_FACTORS.IR : 1,
  );
  if (format === 'dynasty') return 1 - (1 - factor) * 0.5;
  if (format === 'keeper') return 1 - (1 - factor) * 0.75;
  return factor;
}

function confidenceAdjusted(score, confidence) {
  return Math.round(50 + ((score ?? 50) - 50) * Math.max(0, Math.min(1, confidence)));
}

function weightedMean(signals) {
  let total = 0;
  let weight = 0;
  for (const [score, signalWeight] of signals) {
    if (!Number.isFinite(score) || signalWeight <= 0) continue;
    total += score * signalWeight;
    weight += signalWeight;
  }
  return weight ? total / weight : null;
}

// A fresh weekly projection counts as two games of evidence.
const PROJECTION_GAMES = 2;
// Points above or below the lines are trusted as games / (games + c), where
// c = (1 - rho) / rho and rho is the measured game-to-game reliability of
// fantasy scoring at the position: odd-week vs. even-week points per game for
// regular players in 2024 and 2025 (selected by playing time, not points),
// stepped up to one game with Spearman-Brown, geometric mean of both seasons.
const STABILITY_GAMES = { QB: 5, RB: 1.5, WR: 2, TE: 1.5, LB: 4, DL: 5, DB: 20, K: 30, DEF: 30 };
const PRODUCTION_WEIGHT = 60;
const FULL_PHASE_GROUPS = new Set(['QB', 'K', 'DEF']);
const IDP_GROUPS = new Set(['DL', 'LB', 'DB']);
const IDP_ROLE_ANCHOR = 0.9;
const IDP_ROLE_MAX_MULT = 1.05;
const IDP_ROLE_MIN_MULT = 0.82;
const IDP_ROLE_FLOOR_SHARE = 0.35;

/**
 * Canonical position-specific NFL career windows used by both CompareTradePanel
 * career-phase labels and Keeper/Dynasty IDP age adjustments.
 * DL holds prime longer (~31) than LB (~29), DB (~29), or RB (~26).
 */
export const POSITION_AGE_WINDOWS = Object.freeze({
  QB: Object.freeze({ emerging: 25, primeEnd: 35, latePrimeEnd: 39 }),
  RB: Object.freeze({ emerging: 22, primeEnd: 26, latePrimeEnd: 29 }),
  WR: Object.freeze({ emerging: 23, primeEnd: 29, latePrimeEnd: 32 }),
  TE: Object.freeze({ emerging: 24, primeEnd: 30, latePrimeEnd: 33 }),
  DL: Object.freeze({ emerging: 24, primeEnd: 31, latePrimeEnd: 34 }),
  LB: Object.freeze({ emerging: 23, primeEnd: 29, latePrimeEnd: 32 }),
  DB: Object.freeze({ emerging: 23, primeEnd: 29, latePrimeEnd: 32 }),
  K:  Object.freeze({ emerging: 25, primeEnd: 36, latePrimeEnd: 40 }),
});
const DEFAULT_AGE_WINDOW = Object.freeze({ emerging: 23, primeEnd: 29, latePrimeEnd: 32 });

export function getPositionAgeWindow(position) {
  const group = normalizeTradePositionGroup(position);
  return (group && POSITION_AGE_WINDOWS[group]) || DEFAULT_AGE_WINDOW;
}

/**
 * Position-specific age multiplier for IDP (DL/LB/DB) in Keeper and Dynasty
 * leagues, where KTC provides no market age signal. Redraft is always 1.0.
 * Players inside their position's prime window (e.g., DL ages 24–31) receive
 * 1.0 (zero penalty). Young breakouts get a mild lift; gradual decline starts
 * only past each position's real primeEnd.
 */
export function getIdpAgeFactor(position, age, format = 'redraft') {
  if (format !== 'keeper' && format !== 'dynasty') return 1;
  const group = normalizeTradePositionGroup(position);
  if (!group || !IDP_GROUPS.has(group)) return 1;
  const numericAge = Number(age);
  if (!Number.isFinite(numericAge) || numericAge <= 0) return 1;

  const { emerging, primeEnd } = getPositionAgeWindow(group);
  const formatScale = format === 'dynasty' ? 1 : 0.55;

  if (numericAge < emerging) {
    const yearsUnder = Math.min(3, emerging - numericAge);
    return 1 + yearsUnder * 0.03 * formatScale;
  }
  if (numericAge <= primeEnd) return 1;

  const yearsPast = numericAge - primeEnd;
  const drop = Math.min(0.25, yearsPast * 0.05) * formatScale;
  return 1 - drop;
}

function computeIdpRoleMultiplier(share, shareNorm, roleConfidence) {
  if (!Number.isFinite(share) || !(shareNorm > 0)) return 1;
  const relShare = share / shareNorm;
  let rawFactor;
  if (relShare >= IDP_ROLE_ANCHOR) {
    const t = Math.min(1, (relShare - IDP_ROLE_ANCHOR) / (1 - IDP_ROLE_ANCHOR));
    rawFactor = 1 + (IDP_ROLE_MAX_MULT - 1) * t;
  } else {
    const t = Math.min(1, (IDP_ROLE_ANCHOR - relShare) / (IDP_ROLE_ANCHOR - IDP_ROLE_FLOOR_SHARE));
    rawFactor = 1 - (1 - IDP_ROLE_MIN_MULT) * t;
  }
  return 1 + (rawFactor - 1) * Math.max(0, Math.min(1, roleConfidence));
}

// Last season is each player's starting point once it has a quarter-season
// sample. Both numbers below were fitted per position on 2023->2024 and
// 2024->2025 (games with 15+ snaps, 20+ for quarterbacks): PRIOR_WORTH_GAMES
// is how many current-season games last season is worth when blending it with
// weeks 1-7 to predict weeks 8-18, and CARRYOVER is the share of that blended
// edge over the position that actually held up for the rest of the season.
const MIN_PRIOR_GAMES = 4;
const PRIOR_WORTH_GAMES = { QB: 5, RB: 6, WR: 3.5, TE: 4, K: 10.5, DEF: 2.5, DL: 9.5, LB: 6.5, DB: 12 };
const CARRYOVER = { QB: 0.5, RB: 0.95, WR: 0.8, TE: 0.95, K: 0.35, DEF: 0.7, DL: 0.85, LB: 0.65, DB: 0.45 };

function sampleTrust(evidence) {
  return evidence.currentEvidence / (evidence.currentEvidence + STABILITY_GAMES[evidence.group]);
}
const ROLE_WEIGHT = 15;

/**
 * Build the local production-and-role portion of the Trade score.
 * Production is points per game over the position's waiver line, with full
 * credit above the league's starter line, on one cross-position curve. Role
 * is the share of team snaps (or opportunity volume when snaps are
 * unreported), relative to a typical starter at the position. A mild injury
 * discount applies last.
 */
export function computeFantasyViabilityTradeValues({
  players,
  seasonStats,
  weeklyStats,
  priorSeasonStats = null,
  priorWeeklyStats = null,
  scoringSettings,
  league,
  rosters,
  format = 'redraft',
  currentContextMap = null,
} = {}) {
  const result = new Map();
  if (!players || !scoringSettings || !Array.isArray(rosters) || !rosters.length) return result;

  const starterCounts = getStarterEquivalents(league?.roster_positions);
  const evidenceById = new Map();
  let maxGames = 0;

  for (const [id, player] of Object.entries(players)) {
    const group = normalizeTradePositionGroup(player?.position);
    if (!group || starterCounts[group] <= 0) continue;
    const currentStats = seasonStats?.[id] ?? null;
    const currentWeeks = weeklyStats?.[id] ?? [];
    const priorStats = priorSeasonStats?.[id] ?? null;
    const priorWeeks = priorWeeklyStats?.[id] ?? [];
    const currentGames = gamesPlayed(currentStats, currentWeeks);
    const priorGames = gamesPlayed(priorStats, priorWeeks);
    const currentPoints = currentStats && currentGames > 0
      ? calcPointsFromTotals(currentStats, scoringSettings, player.position) / currentGames
      : null;
    const priorPoints = priorStats && priorGames > 0
      ? calcPointsFromTotals(priorStats, scoringSettings, player.position) / priorGames
      : null;
    const sampleGames = currentGames;
    const projection = Number(currentContextMap?.get(String(id))?.weeklyProjection);
    const hasProjection = Number.isFinite(projection) && projection > 0;
    const currentEvidence = currentGames + (hasProjection ? PROJECTION_GAMES : 0);
    const currentPpg = weightedMean([[currentPoints, currentGames], [projection, hasProjection ? PROJECTION_GAMES : 0]]);
    // Prior season acts as an early-season anchor (Weeks 0–4) while current
    // samples are small, then fades out by 6 games played so a new team/role
    // is never held back by last year's stats in mid/late season.
    const PRIOR_FADE_GAMES = 6;
    const hasPrior = Number.isFinite(priorPoints) && priorGames >= MIN_PRIOR_GAMES;
    const basePriorWeight = hasPrior ? Math.min(PRIOR_WORTH_GAMES[group], priorGames) : 0;
    const earlyFade = Math.max(0, 1 - currentGames / PRIOR_FADE_GAMES);
    const priorWeight = !hasPrior
      ? 0
      : format === 'dynasty'
        ? basePriorWeight * Math.max(0.2, earlyFade)
        : basePriorWeight * earlyFade;

    const currentSnaps = snapShare(player.position, currentWeeks, currentStats);
    const priorSnaps = snapShare(player.position, priorWeeks, priorStats);
    const currentVolume = currentWeeks.length
      ? weightedMean(currentWeeks.map((row) => [roleVolume(player.position, row), 1]))
      : currentStats && currentGames > 0 ? (roleVolume(player.position, currentStats) ?? 0) / currentGames : null;
    const priorVolume = priorWeeks.length
      ? weightedMean(priorWeeks.map((row) => [roleVolume(player.position, row), 1]))
      : priorStats && priorGames > 0 ? (roleVolume(player.position, priorStats) ?? 0) / priorGames : null;

    maxGames = Math.max(maxGames, sampleGames);
    evidenceById.set(String(id), {
      group,
      currentPpg,
      currentEvidence,
      priorPoints: hasPrior ? priorPoints : null,
      priorWeight,
      sampleGames,
      hasProjection,
      currentSnaps,
      priorSnaps,
      currentVolume,
      priorVolume,
      availability: getTradeAvailabilityFactor(player, currentContextMap?.get(String(id)), format),
      ageFactor: getIdpAgeFactor(group, player?.age, format),
      canPlayNow: getTradeAvailabilityFactor(player, currentContextMap?.get(String(id))) >= WAIVER_MIN_AVAILABILITY,
    });
  }

  // Once games are underway, a healthy player who has not played this season
  // does not coast on last season's points or snaps.
  for (const evidence of evidenceById.values()) {
    const priorCounts = maxGames === 0 || evidence.currentEvidence > 0 || !evidence.canPlayNow;
    evidence.priorCounts = priorCounts && evidence.priorWeight > 0;
    evidence.pooledPpg = weightedMean([
      [evidence.priorPoints, evidence.priorCounts ? evidence.priorWeight : 0],
      [evidence.currentPpg, evidence.currentEvidence],
    ]);
    const priorRole = evidence.priorCounts ? 1 : 0;
    evidence.share = weightedMean([[evidence.currentSnaps?.share, 1], [evidence.priorSnaps?.share, priorRole]]);
    evidence.volume = weightedMean([[evidence.currentVolume, 1], [evidence.priorVolume, priorRole]]);
    const roleGames = Math.max(evidence.currentSnaps?.games ?? 0, priorRole ? evidence.priorSnaps?.games ?? 0 : 0, evidence.sampleGames);
    evidence.roleConfidence = Math.min(1, roleGames / RECENT_ROLE_WEEKS);
    const snapGames = Math.max(evidence.currentSnaps?.games ?? 0, priorRole ? evidence.priorSnaps?.games ?? 0 : 0);
    evidence.snapRoleConfidence = Math.min(1, snapGames / RECENT_ROLE_WEEKS);
  }

  // One-game samples can rank a fill-in ahead of real starters, so the lines
  // use players with at least two games this season once it has that many.
  const baselineSample = Math.min(2, maxGames);
  const playingNow = (evidence) => evidence.sampleGames >= baselineSample || evidence.hasProjection;
  const sharesByGroup = new Map(POSITION_GROUPS.map((group) => [group, []]));
  const volumesByGroup = new Map(POSITION_GROUPS.map((group) => [group, []]));
  for (const evidence of evidenceById.values()) {
    if (evidence.share > 0) sharesByGroup.get(evidence.group).push(evidence.share);
    if (evidence.volume > 0) volumesByGroup.get(evidence.group).push(evidence.volume);
  }
  const computeLines = (pointsOf, trustOf) => {
    const poolByGroup = new Map(POSITION_GROUPS.map((group) => [group, []]));
    for (const [id, evidence] of evidenceById) {
      const points = pointsOf(evidence);
      if (!Number.isFinite(points) || !playingNow(evidence)) continue;
      poolByGroup.get(evidence.group).push({ id, ppg: points, trust: trustOf(evidence), available: evidence.canPlayNow });
    }
    const pointsByGroup = new Map([...poolByGroup].map(([group, pool]) => [group, pool.map((entry) => entry.ppg)]));
    const baselines = computePositionBaselines(pointsByGroup, league?.roster_positions, rosters.length);
    return { baselines, waiverLines: computeWaiverLines({ poolByGroup, baselines, rosters, league }) };
  };
  // A returning player's blend keeps the measured share of its edge over the
  // position's starter line. A player without a recent season settles toward
  // this season's waiver line, the level any manager can reach for free, in
  // proportion to games played.
  const firstPass = computeLines((evidence) => evidence.pooledPpg, (evidence) => (evidence.priorCounts ? CARRYOVER[evidence.group] : sampleTrust(evidence)));
  for (const evidence of evidenceById.values()) {
    const starterLine = firstPass.baselines.get(evidence.group)?.points;
    const waiverLine = firstPass.waiverLines.get(evidence.group);
    if (!Number.isFinite(evidence.pooledPpg)) evidence.ppg = null;
    else if (evidence.priorCounts) {
      evidence.ppg = Number.isFinite(starterLine)
        ? starterLine + (evidence.pooledPpg - starterLine) * CARRYOVER[evidence.group]
        : evidence.pooledPpg;
    } else {
      evidence.ppg = Number.isFinite(waiverLine) ? waiverLine + (evidence.pooledPpg - waiverLine) * sampleTrust(evidence) : null;
    }
  }
  // Starter and waiver lines then come from everyone's settled scoring, so a
  // free agent's short hot streak does not set the bar for the position.
  const { baselines, waiverLines } = computeLines((evidence) => evidence.ppg, () => 1);
  const trustedValue = (evidence) => {
    const baseline = baselines.get(evidence.group);
    if (!baseline || !Number.isFinite(evidence.ppg)) return null;
    const startersPerTeam = baseline.starterCount > 0
      ? baseline.starterCount / rosters.length
      : starterCounts[evidence.group];
    const benchWeight = benchWeightForDemand(startersPerTeam);
    return valueOverWaivers(evidence.ppg, baseline.points, waiverLines.get(evidence.group), benchWeight);
  };
  const starterValues = [];
  for (const evidence of evidenceById.values()) {
    const baseline = baselines.get(evidence.group);
    if (!baseline || !(evidence.ppg >= baseline.points) || !playingNow(evidence)) continue;
    starterValues.push(trustedValue(evidence));
  }
  const productionCurve = buildProductionCurve(starterValues);
  // A typical starter's role (90th percentile at the position) counts as a full role.
  const fullShare = new Map(POSITION_GROUPS.map((group) => [group, quantile(sharesByGroup.get(group), 0.9)]));
  const fullVolume = new Map(POSITION_GROUPS.map((group) => [group, quantile(volumesByGroup.get(group), 0.9)]));

  for (const [id, evidence] of evidenceById) {
    const value = trustedValue(evidence);
    const productionScore = Number.isFinite(value) ? productionCurve(value) : null;
    const shareNorm = fullShare.get(evidence.group);
    const volumeNorm = fullVolume.get(evidence.group);
    const rawRole = Number.isFinite(evidence.share) && shareNorm > 0
      ? 100 * Math.min(1, evidence.share / shareNorm)
      : evidence.volume > 0 && volumeNorm > 0 ? 100 * Math.min(1, evidence.volume / volumeNorm) : null;
    const isFullPhase = FULL_PHASE_GROUPS.has(evidence.group);
    const isIdp = IDP_GROUPS.has(evidence.group);
    const hasProduction = Number.isFinite(productionScore);
    // Full-phase positions (QB, K, DEF) and IDP skip the flat additive role
    // floor when production is present; role still stands in when production
    // is missing. Offensive skill positions (RB, WR, TE) keep ROLE_WEIGHT.
    const roleCounts = (!isFullPhase && !isIdp) || !hasProduction;
    const roleScore = Number.isFinite(rawRole) && roleCounts ? confidenceAdjusted(rawRole, evidence.roleConfidence) : null;
    // Missing evidence is redistributed across the available local signals;
    // KTC supplies the separate market share (25% redraft / 50% dynasty) when present.
    const baseScore = weightedMean([
      [productionScore, PRODUCTION_WEIGHT],
      [roleScore, ROLE_WEIGHT],
    ]);
    // For IDP with production, snap share scales the production score rather
    // than adding a flat floor so low-VOW defenders get no free inflation while
    // rotational defenders are discounted relative to every-down starters.
    const idpRoleMultiplier = isIdp && hasProduction
      ? computeIdpRoleMultiplier(evidence.share, shareNorm, evidence.snapRoleConfidence)
      : 1;
    const score = Number.isFinite(baseScore) ? baseScore * idpRoleMultiplier : null;
    if (Number.isFinite(score)) {
      result.set(id, Math.max(1, Math.min(100, Math.round(score * evidence.availability * (evidence.ageFactor ?? 1)))));
    }
  }

  return result;
}

// Compatibility export for existing callers while the shared snapshot and
// consumers migrate from the old replacement-based name.
export const computeLeagueUtilityTradeValues = computeFantasyViabilityTradeValues;

const KTC_CURVE_EXPONENT = 1.1;

function scaleKtcValueToCurve(value, maxValue, ceiling = 100) {
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(maxValue) || maxValue <= 0) return null;
  const boundedCeiling = Number.isFinite(ceiling) && ceiling > 0 ? Math.min(100, ceiling) : 100;
  return Math.max(1, Math.min(100, Math.round(boundedCeiling * Math.pow(value / maxValue, KTC_CURVE_EXPONENT))));
}

function readPositionCeiling(positionCeilings, group) {
  if (!positionCeilings || !group) return null;
  const raw = positionCeilings instanceof Map ? positionCeilings.get(group) : positionCeilings[group];
  const numeric = Number(raw);
  return Number.isFinite(numeric) && numeric > 0 ? Math.min(100, numeric) : null;
}

/**
 * Derive each position group's top local league-scored value (1–100) from the
 * league's own PPG, seasonal totals, and roster/flex baselines. Used to
 * re-anchor KTC within each position so custom scoring and league size set
 * cross-position ceilings while KTC ranks talent/age within each position.
 */
export function computePositionLocalCeilings(leagueUtilityValueMap, players) {
  const ceilings = new Map();
  if (!(leagueUtilityValueMap instanceof Map) || !players) return ceilings;
  for (const [id, score] of leagueUtilityValueMap) {
    if (!Number.isFinite(score) || score <= 0) continue;
    const group = normalizeTradePositionGroup(players?.[id]?.position);
    if (!group) continue;
    const prev = ceilings.get(group) ?? 0;
    if (score > prev) ceilings.set(group, score);
  }
  return ceilings;
}

/**
 * Convert KTC values to a convex, value-proportional 1–100 market score.
 * When `options.positionCeilings` is provided, each player's KTC standing is
 * measured within their own position and projected onto that position's
 * league-scored ceiling — eliminating KTC's standard-12-team-PPR cross-position
 * bias without hardcoding any custom scoring rules.
 */
export function normalizeKtcMarketValues(ktcPlayers, leagueType = '1qb', options = {}) {
  const values = (ktcPlayers ?? []).map((player) => {
    const group = normalizeTradePositionGroup(player?.position);
    const entry = leagueType === 'sf' ? player?.superflexValues : player?.oneQBValues;
    return { player, group, value: entry?.value == null || entry.value === '' ? NaN : Number(entry.value) };
  // KTC uses zero for unvalued/placeholder entries as well as the floor of
  // its list. A zero cannot establish that an asset has no trade utility, so
  // exclude it from both the market anchor and player lookup.
  }).filter((entry) => entry.group && Number.isFinite(entry.value) && entry.value > 0);

  const scores = new Map();
  if (values.length < 2) return scores;
  const maxValue = values.reduce((max, entry) => Math.max(max, entry.value), 0);
  if (!(maxValue > 0)) return scores;

  const positionCeilings = options?.positionCeilings ?? null;
  const maxByGroup = new Map();
  if (positionCeilings) {
    for (const entry of values) {
      const prev = maxByGroup.get(entry.group) ?? 0;
      if (entry.value > prev) maxByGroup.set(entry.group, entry.value);
    }
  }

  for (const entry of values) {
    const posCeiling = readPositionCeiling(positionCeilings, entry.group);
    const posMax = maxByGroup.get(entry.group);
    if (posCeiling != null && posMax > 0) {
      scores.set(entry.player, scaleKtcValueToCurve(entry.value, posMax, posCeiling));
    } else {
      scores.set(entry.player, scaleKtcValueToCurve(entry.value, maxValue));
    }
  }
  return scores;
}

export function normalizeKtcMarketValue(value, ktcPlayers, leagueType = '1qb') {
  if (value == null || value === '') return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  const peers = (ktcPlayers ?? []).filter((player) => player?.position !== 'RDP').map((player) => {
    const source = leagueType === 'sf' ? player?.superflexValues : player?.oneQBValues;
    return source?.value == null || source.value === '' ? NaN : Number(source.value);
  }).filter((candidate) => Number.isFinite(candidate) && candidate > 0);
  if (peers.length < 2) return null;
  const maxValue = peers.reduce((max, candidate) => Math.max(max, candidate), 0);
  return scaleKtcValueToCurve(numeric, maxValue);
}

function resolveBlendFormat(options) {
  if (typeof options === 'string') {
    const normalized = options.trim().toLowerCase();
    if (normalized === 'dynasty' || normalized === 'keeper' || normalized === 'redraft') return normalized;
    return 'redraft';
  }
  if (typeof options === 'boolean') return options ? 'dynasty' : 'redraft';
  if (options?.format === 'dynasty' || options?.isDynasty) return 'dynasty';
  if (options?.format === 'keeper' || options?.isKeeper) return 'keeper';
  return 'redraft';
}

export function combineTradeValueSignals(utilityScore, marketScore, options = {}) {
  const localScore = Number.isFinite(utilityScore)
    ? Math.max(TRADE_VALUE_SCALE_MIN, Math.min(TRADE_VALUE_SCALE_MAX, utilityScore))
    : null;
  const normalizedMarketScore = Number.isFinite(marketScore)
    ? Math.max(TRADE_VALUE_SCALE_MIN, Math.min(TRADE_VALUE_SCALE_MAX, marketScore))
    : null;
  if (localScore == null && normalizedMarketScore == null) return null;
  if (localScore == null) return Math.round(normalizedMarketScore);
  if (normalizedMarketScore == null) return Math.round(localScore);
  const blendFormat = resolveBlendFormat(options);
  const localWeight = blendFormat === 'dynasty' ? 0.5 : blendFormat === 'keeper' ? 0.65 : 0.75;
  const marketWeight = 1 - localWeight;
  return Math.round(localScore * localWeight + normalizedMarketScore * marketWeight);
}
