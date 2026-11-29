// ── Trade Engine ──────────────────────────────────────────────────────────────
// Value balancing, package suggestions, and draft pick ownership for the
// Companion Trade Agent.

import { findKtcDraftPickBaseline, getKtcValue } from './ktcApi.js';
import { getDraftPickDisplayInfo } from './draftPickDisplay.js';
import { resolveTradePlayerValueDetail, summarizeTradeValues } from './tradeValue.js';
import { normalizeKtcMarketValue, normalizeKtcMarketValues, resolveTradeSlotGroups } from './tradeValueScale.js';

// ── Redraft pick valuation ────────────────────────────────────────────────────

/**
 * Detect league format ('redraft' | 'keeper' | 'dynasty') from Sleeper
 * settings.type (0 = redraft, 1 = keeper, 2 = dynasty) or explicit string
 * format (for GridShift Fantasy leagues).
 */
export function detectLeagueFormat(league) {
  const explicit = String(league?.format ?? league?.settings?.format ?? '').trim().toLowerCase();
  if (explicit === 'dynasty' || explicit === 'keeper' || explicit === 'redraft') return explicit;
  const type = Number(league?.settings?.type);
  if (type === 2) return 'dynasty';
  if (type === 1) return 'keeper';
  return 'redraft';
}

/**
 * Detect 1QB vs superflex league type from roster_positions.
 * Shared by Trade and Draft Results so both value picks/players the same way.
 * Recognizes standard SUPER_FLEX/OP as well as custom QB flex slots (e.g.
 * `QB/WR` or `{ eligible: ['QB', 'RB', 'WR'] }`) and 2QB lineups.
 */
export function detectLeagueType(league) {
  const slots = Array.isArray(league?.roster_positions) ? league.roster_positions : [];
  let dedicatedQbSlots = 0;
  for (const rawSlot of slots) {
    const groups = resolveTradeSlotGroups(rawSlot);
    if (!groups?.length) continue;
    if (groups.length === 1 && groups[0] === 'QB') {
      dedicatedQbSlots += 1;
    } else if (groups.length > 1 && groups.includes('QB')) {
      return 'sf';
    }
  }
  return dedicatedQbSlots >= 2 ? 'sf' : '1qb';
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function getCalibrationRoundValue(bucket) {
  if (!bucket.length) return null;
  const values = bucket
    .map((candidate) => Number(candidate?.value))
    .filter((value) => Number.isFinite(value) && value > 0);

  // Do not price a round from a lone known player when most of its expected
  // options are unavailable. The KTC fallback is more honest in that case.
  if (values.length < Math.ceil(bucket.length / 2)) return null;
  return Math.round(median(values));
}

function normalizeCalibrationPool(calibrationPool) {
  if (!Array.isArray(calibrationPool)) return [];
  return calibrationPool
    .map((candidate, index) => ({
      rank: Number(candidate?.rank ?? index + 1),
      value: candidate?.value ?? null,
    }))
    .filter((candidate) => Number.isFinite(candidate.rank) && candidate.rank > 0)
    .sort((a, b) => a.rank - b.rank);
}

/**
 * Compute draft pick values for a REDRAFT league. When a scoring-aware Draft
 * calibration pool is available, its neutral Draft order determines which
 * players are expected across the full round and their canonical Trade values
 * price that round. KTC-only values remain the fallback whenever that pool is
 * sparse or unavailable.
 *
 * Uncertainty discount scales with round depth: a 1st-round pick is
 * relatively predictable; a 15th-round pick is nearly a lottery ticket.
 * Discount = max(25%, 93% - (round-1) × 6%) — so round 1 ≈ 7% off,
 * round 5 ≈ 31% off, round 10 ≈ 61% off, round 13+ ≈ 75% off.
 *
 * @param {Array}  ktcPlayers - KTC player dataset (redraft-format values)
 * @param {number} leagueSize - Number of teams (picks per round)
 * @param {string} leagueType - '1qb' | 'sf'
 * @param {{ calibrationPool?: Array<{rank: number, value: number|null}> }} options
 * @returns {{ [round: number]: number }}
 */
export function computeRedraftPickValues(
  ktcPlayers,
  leagueSize,
  leagueType,
  { calibrationPool = null } = {},
) {
  if (!leagueSize) return {};

  const normalizedCalibrationPool = normalizeCalibrationPool(calibrationPool);
  const marketValues = normalizeKtcMarketValues(ktcPlayers, leagueType);
  const calibrationValues = normalizedCalibrationPool.map((candidate) => candidate.value).filter(Number.isFinite).sort((a, b) => b - a);
  const ranked = calibrationValues.length
    ? calibrationValues
    : (ktcPlayers ?? [])
      .filter(k => k.position !== 'RDP')
      .map(k => marketValues.get(k))
      .filter(Number.isFinite)
      .sort((a, b) => b - a);
  if (!ranked.length) return {};
  const map = {};

  for (let round = 1; round <= 25; round++) {
    const start  = (round - 1) * leagueSize;
    const bucket = ranked.slice(start, start + leagueSize);
    if (bucket.length === 0) break;

    // Uncertainty increases sharply for later rounds
    const discount = Math.max(0.25, 0.93 - (round - 1) * 0.06);

    const calibrationBucket = normalizedCalibrationPool.slice(start, start + leagueSize);
    const calibrated = getCalibrationRoundValue(calibrationBucket);
    const roundValue = calibrated ?? median(bucket);
    map[round] = Math.max(0, Math.min(100, Math.round(roundValue * discount)));
  }

  return map;
}

/**
 * KTC-free round values for a DYNASTY league, used only when KTC publishes no
 * pick values. The current rookie class stands in for every future class: its
 * canonical Trade values are ranked, split into rounds of `leagueSize` picks,
 * and priced with the same round-risk discount as redraft picks. Each round is
 * flagged `estimated` so the UI can mark the value approximate. A rookie class
 * with too few valued players leaves rounds out, and those picks stay unvalued.
 *
 * @param {number[]} rookieValues - canonical Trade values of the rookie class
 * @param {number}  leagueSize    - number of teams (picks per round)
 * @returns {{ [round: number]: { value: number, estimated: true } }}
 */
export function computeDynastyPickFallbackValues(rookieValues, leagueSize) {
  const calibrationPool = (rookieValues ?? [])
    .filter(Number.isFinite)
    .sort((a, b) => b - a)
    .map((value, index) => ({ rank: index + 1, value }));
  const roundValues = computeRedraftPickValues([], leagueSize, '1qb', { calibrationPool });
  return Object.fromEntries(Object.entries(roundValues).map(([round, value]) => [round, { value, estimated: true }]));
}

/**
 * Year-based discount for redraft pick values.
 * Picks usable sooner are worth more — 10% off per year into the future,
 * floored at 60% (picks 4+ years out).
 */
export function pickYearDiscount(year, currentSeason) {
  const yearsOut = Math.max(0, parseInt(year) - parseInt(currentSeason));
  return Math.max(0.60, 1.0 - yearsOut * 0.10);
}

// ── Draft pick ownership ──────────────────────────────────────────────────────

/**
 * Whether the league's draft for `season` has already happened.
 * Uses the season's Sleeper draft status, falling back to league status.
 */
export function isSeasonDraftComplete(league, drafts, season) {
  const seasonKey = String(season ?? '');
  const seasonDrafts = (drafts ?? []).filter((draft) => String(draft?.season ?? '') === seasonKey);
  if (seasonDrafts.some((draft) => draft?.status === 'complete')) return true;
  if (String(league?.season ?? '') !== seasonKey) return false;
  return ['in_season', 'post_season', 'complete'].includes(league?.status);
}

/**
 * Build the full draft pick ownership map for all rosters.
 * Extracted from CompanionLeague — used by both League Picks view and Trade Agent.
 *
 * @param {Array}  tradedPicks - From getTradedPicks(leagueId)
 * @param {Array}  rosters     - From useSleeper().rosters
 * @param {object} league      - From useSleeper().league
 * @param {string} season      - Current season string (e.g. "2025")
 * @param {number} draftRounds - Max rounds from getLeagueDrafts (null = use fallback)
 * @param {object} [options]
 * @param {boolean} [options.currentSeasonDrafted] - True once this season's draft is done;
 *   its picks are spent, so only future years remain tradable.
 * @returns {{ slots, years, rosterPicks }}
 *   rosterPicks[rosterId][slotKey] = { ownStatus: 'own'|'traded_away', acquired: number[] }
 */
export function buildRosterPicks(tradedPicks, rosters, league, season, draftRounds, { currentSeasonDrafted = false } = {}) {
  if (!tradedPicks || !rosters || !league) return { slots: [], years: [], rosterPicks: {} };

  const maxRoundsFromData = tradedPicks.reduce((max, p) => Math.max(max, p.round), 0);
  const maxRounds = Math.max(draftRounds ?? 0, maxRoundsFromData, league.settings?.draft_rounds ?? 3, 3);
  const baseYear = parseInt(season);

  const yearSet = new Set([
    String(baseYear + 1),
    String(baseYear + 2),
    String(baseYear + 3),
  ]);
  // Sleeper keeps returning spent traded picks after a draft, so only keep
  // years that are still ahead of us.
  for (const p of tradedPicks) {
    const pickYear = parseInt(p.season);
    if (pickYear > baseYear || (pickYear === baseYear && !currentSeasonDrafted)) yearSet.add(String(p.season));
  }
  const years = [...yearSet].sort();

  const slots = [];
  for (const year of years) {
    for (let r = 1; r <= maxRounds; r++) {
      slots.push({ key: `${year}|${r}`, year, round: r });
    }
  }

  const tradedMap = new Map();
  for (const pick of tradedPicks) {
    if (pick.round > maxRounds) continue;
    tradedMap.set(`${pick.season}|${pick.round}|${pick.roster_id}`, pick.owner_id);
  }

  const rosterPicks = {};
  for (const roster of rosters) {
    const rid = roster.roster_id;
    rosterPicks[rid] = {};

    for (const { key, year, round } of slots) {
      const ownKey = `${year}|${round}|${rid}`;
      const ownCurrentOwner = tradedMap.get(ownKey);
      const ownStatus = (ownCurrentOwner === undefined || ownCurrentOwner === rid) ? 'own' : 'traded_away';

      const acquired = [];
      for (const [pickKey, currentOwner] of tradedMap) {
        if (currentOwner !== rid) continue;
        const [pYear, pRound, pRosterId] = pickKey.split('|');
        if (pYear !== year || Number(pRound) !== round || Number(pRosterId) === rid) continue;
        acquired.push(Number(pRosterId));
      }

      rosterPicks[rid][key] = { ownStatus, acquired };
    }
  }

  return { slots, years, rosterPicks };
}

/**
 * Get all picks a specific roster currently owns as a flat array.
 * Each entry: { year, round, fromRosterId, isOwn, key }
 */
export function getPicksForRoster(rosterId, rosterPicks, slots) {
  const picks = [];
  if (!rosterPicks?.[rosterId]) return picks;

  for (const { key, year, round } of slots) {
    const info = rosterPicks[rosterId][key];
    if (!info) continue;

    // Own pick still held
    if (info.ownStatus === 'own') {
      picks.push({ year, round, fromRosterId: rosterId, isOwn: true, key });
    }

    // Acquired picks from other rosters
    for (const fromRid of info.acquired) {
      picks.push({ year, round, fromRosterId: fromRid, isOwn: false, key: `${key}|from${fromRid}` });
    }
  }

  return picks;
}

export function valueDraftPick(
  pick,
  {
    ktcPlayers = [],
    leagueType = '1qb',
    pickValueMap = null,
    currentSeason = null,
  } = {},
) {
  const displayInfo = getDraftPickDisplayInfo(pick);

  let val = null;
  let ktcEntry = null;
  let estimated = false;
  if (pickValueMap?.[pick?.round] != null) {
    const roundVal = typeof pickValueMap[pick.round] === 'number'
      ? pickValueMap[pick.round]
      : pickValueMap[pick.round].value ?? null;
    estimated = typeof pickValueMap[pick.round] === 'object' && pickValueMap[pick.round].estimated === true;
    val = roundVal != null ? Math.round(roundVal * pickYearDiscount(pick.year, currentSeason)) : null;
  } else {
    ktcEntry = findKtcDraftPickBaseline(pick?.year, pick?.round, ktcPlayers);
    const baseValue = getKtcValue(ktcEntry, leagueType);
    const normalizedMarketValue = normalizeKtcMarketValue(baseValue, ktcPlayers, leagueType);
    val = normalizedMarketValue != null ? Math.round(normalizedMarketValue * pickYearDiscount(pick.year, currentSeason)) : null;
  }

  return {
    val,
    value: val,
    estimated: estimated && val != null,
    ktcEntry,
    displayInfo,
  };
}

function getPlayerLabel(player, fallbackId) {
  return player?.full_name ?? (`${player?.first_name ?? ''} ${player?.last_name ?? ''}`.trim() || fallbackId);
}

function buildPlayerTradeItem(playerId, player, detail) {
  return {
    id: playerId,
    label: getPlayerLabel(player, playerId),
    position: player?.position ?? '',
    team: player?.team ?? '',
    val: detail?.value ?? null,
    valueSource: detail?.valueSource ?? 'unavailable',
    dynastyFallback: detail?.dynastyFallback ?? false,
    idpFallback: detail?.isEstimated ?? false,
    type: 'player',
    ktcEntry: detail?.ktcEntry ?? null,
  };
}

function buildDraftPickTradeItem(pick, valuation, { includeKtcEntry = false } = {}) {
  const { val, ktcEntry, displayInfo, estimated } = valuation;
  const item = {
    id: pick.key,
    label: displayInfo.label,
    val,
    estimated: Boolean(estimated),
    type: 'pick',
    pickData: pick,
    year: pick.year,
    round: pick.round,
    displayMode: displayInfo.displayMode,
  };

  if (includeKtcEntry) item.ktcEntry = ktcEntry;
  return item;
}

// ── Trade valuation ───────────────────────────────────────────────────────────

/**
 * Compute the total Trade value for a set of players + picks on one side.
 *
 * @param {string[]} playerIds      - Sleeper player IDs on this side
 * @param {Array}    pickItems      - Pick objects: { year, round, fromRosterId }
 * @param {object}   sleeperPlayers - Full Sleeper players map
 * @param {Array}    ktcPlayers     - KTC dataset
 * @param {string}   leagueType     - '1qb' | 'sf'
 * @param {Array}    rosters        - League rosters retained for ownership/context
 * @param {string}   currentSeason  - e.g. "2025" — for year-based pick discount
 * @returns {{ total: number|null, partialTotal: number, unvaluedCount: number, items: Array<{ id, label, val, type }> }}
 *   `total` is null when any asset has no value; `partialTotal` sums the valued assets only.
 */
export function valueSide(playerIds, pickItems, sleeperPlayers, ktcPlayers, leagueType, rosters, pickValueMap, currentSeason, dynastyFallbackPlayers = null, idpValueMap = null, playerTradeValueDetailsMap = null, league = null, drafts = []) {
  const items = [];

  for (const pid of playerIds) {
    const sp = sleeperPlayers?.[pid];
    const detail = resolveTradePlayerValueDetail({
      id: pid,
      playerTradeValueDetailsMap,
      players: sleeperPlayers,
      adjustedKtcPlayers: ktcPlayers,
      adjustedDynastyKtcPlayers: dynastyFallbackPlayers,
      leagueType,
      mergedIDPMap: idpValueMap,
    });
    items.push(buildPlayerTradeItem(pid, sp, detail));
  }

  for (const pick of pickItems) {
    const valuation = valueDraftPick(pick, {
      rosters,
      ktcPlayers,
      leagueType,
      pickValueMap,
      currentSeason,
      league,
      drafts,
    });

    items.push(buildDraftPickTradeItem(pick, valuation, { includeKtcEntry: true }));
  }

  const { total, partialTotal, unvaluedCount } = summarizeTradeValues(items.map((it) => it.val));
  return { total, partialTotal, unvaluedCount, items };
}

// ── Trade verdict ─────────────────────────────────────────────────────────────

/**
 * Evaluate a trade's fairness.
 * @returns {{ verdict: 'fair'|'favors_you'|'favors_them', gap: number, pct: number }}
 */
/**
 * Compute the open-roster-spot adjustment for uneven multi-player trades
 * (e.g., 2-for-1 or 3-for-1). Draft picks are excluded because they do not
 * occupy an active in-season roster spot. When both sides include at least one
 * player and counts differ, the side giving fewer players receives
 * `extraSpots * spotValue` to reflect the open roster spot / waiver add.
 */
export function computeRosterSpotAdjustment(yourPlayerCount, theirPlayerCount, spotValue = 12) {
  const yours = Math.max(0, Math.floor(Number(yourPlayerCount) || 0));
  const theirs = Math.max(0, Math.floor(Number(theirPlayerCount) || 0));
  const unit = Math.max(0, Math.round(Number(spotValue) || 0));
  if (yours === 0 || theirs === 0 || yours === theirs || unit === 0) {
    return { yourBonus: 0, theirBonus: 0, yourExtraSpots: 0, theirExtraSpots: 0, spotValue: unit };
  }
  const diff = Math.abs(yours - theirs);
  if (yours < theirs) {
    return { yourBonus: diff * unit, theirBonus: 0, yourExtraSpots: diff, theirExtraSpots: 0, spotValue: unit };
  }
  return { yourBonus: 0, theirBonus: diff * unit, yourExtraSpots: 0, theirExtraSpots: diff, spotValue: unit };
}

export function evaluateTrade(yourTotal, theirTotal) {
  if (!Number.isFinite(yourTotal) || !Number.isFinite(theirTotal)) {
    return { verdict: 'unavailable', gap: null, pct: null };
  }
  const gap = Math.abs(yourTotal - theirTotal);
  const maxVal = Math.max(yourTotal, theirTotal);
  const pct = maxVal > 0 ? Math.round((gap / maxVal) * 100) : 0;

  if (pct <= 5) return { verdict: 'fair', gap, pct };
  // "Favors you" = you're RECEIVING more value (their side is higher)
  if (theirTotal > yourTotal) return { verdict: 'favors_you', gap, pct };
  return { verdict: 'favors_them', gap, pct };
}

// ── Package suggestion ────────────────────────────────────────────────────────

/**
 * Suggest ways to balance a trade: add assets to the weaker side, remove
 * assets from the stronger side, or swap an asset on either side.
 *
 * @param {object} opts
 *   gap               - Absolute value gap (surplus total − deficit total)
 *   deficitSide       - 'yours' | 'theirs' (side that needs more value)
 *   deficitCandidates - Assets on the deficit roster NOT yet in the trade
 *   deficitItems      - Assets currently in the trade on the deficit side
 *   surplusItems      - Assets currently in the trade on the surplus side
 *   surplusCandidates - Assets on the surplus roster NOT yet in the trade
 *
 * Each returned option has:
 *   action  - 'add' | 'remove' | 'swap'
 *   side    - 'yours' | 'theirs'  (which side the action targets)
 *   items   - array of assets (for add/remove; for swap, the item being removed)
 *   remove  - (swap only) item to remove
 *   add     - (swap only) item to add
 *   newGap  - gap remaining after this action (negative = over-corrected)
 */
export function suggestPackage({ gap, deficitSide, deficitCandidates, deficitItems, surplusItems, surplusCandidates }) {
  if (gap <= 0) return [];

  const surplusSide = deficitSide === 'yours' ? 'theirs' : 'yours';
  const results = [];

  // Deduplicate: track suggestion fingerprints already added
  const seen = new Set();
  const dedup = (key, fn) => { if (!seen.has(key)) { seen.add(key); fn(); } };

  // ── ADD to deficit side ────────────────────────────────────────────────────
  const addPool = (deficitCandidates ?? [])
    .filter(c => c.val != null && c.val > 0)
    .sort((a, b) => b.val - a.val);

  // A: Closest single asset
  let bestSingle = null, bestSingleDist = Infinity;
  for (const c of addPool) {
    const dist = Math.abs(c.val - gap);
    if (dist < bestSingleDist && c.val >= gap * 0.75) {
      bestSingle = c;
      bestSingleDist = dist;
    }
  }
  if (bestSingle) {
    dedup(`add:${bestSingle.id}`, () => results.push({
      action: 'add', side: deficitSide,
      items: [bestSingle], newGap: gap - bestSingle.val,
    }));
  }

  // B: Greedy multi-asset (combine assets to fill 85–115% of gap)
  const greedyItems = [];
  let greedyTotal = 0;
  for (const c of addPool) {
    if (greedyTotal >= gap * 1.15) break;
    if (greedyTotal + c.val <= gap * 1.15) { greedyItems.push(c); greedyTotal += c.val; }
  }
  if (greedyItems.length > 1 && greedyTotal >= gap * 0.85) {
    const key = `add:${greedyItems.map(i => i.id).sort().join(',')}`;
    dedup(key, () => results.push({
      action: 'add', side: deficitSide,
      items: greedyItems, newGap: gap - greedyTotal,
    }));
  }

  // C: Pick-heavy add (prefer draft picks)
  const pickFirst = [...addPool].sort((a, b) => {
    if (a.type === 'pick' && b.type !== 'pick') return -1;
    if (a.type !== 'pick' && b.type === 'pick') return 1;
    return b.val - a.val;
  });
  const pickItems = []; let pickTotal = 0;
  for (const c of pickFirst) {
    if (pickTotal >= gap * 1.15) break;
    if (pickTotal + c.val <= gap * 1.15) { pickItems.push(c); pickTotal += c.val; }
  }
  if (pickItems.length > 0 && pickTotal >= gap * 0.85) {
    const key = `add:${pickItems.map(i => i.id).sort().join(',')}`;
    dedup(key, () => results.push({
      action: 'add', side: deficitSide,
      items: pickItems, newGap: gap - pickTotal,
    }));
  }

  // ── REMOVE from surplus side ───────────────────────────────────────────────
  // Find a surplus-side item whose removal brings the gap closest to 0
  const surplusPool = (surplusItems ?? [])
    .filter(it => it.val != null && it.val > 0)
    .sort((a, b) => Math.abs(a.val - gap) - Math.abs(b.val - gap));

  for (const item of surplusPool) {
    const newGap = gap - item.val;
    // Accept if it meaningfully closes gap and doesn't over-correct by more than 25%
    if (Math.abs(newGap) < gap && (newGap >= 0 || Math.abs(newGap) <= gap * 0.25)) {
      dedup(`remove:${item.id}`, () => results.push({
        action: 'remove', side: surplusSide,
        items: [item], newGap,
      }));
      break;
    }
  }

  // ── SWAP on surplus side (downgrade a surplus item) ────────────────────────
  const surplusItemsPool = (surplusItems ?? [])
    .filter(it => it.val != null && it.val > 0)
    .sort((a, b) => b.val - a.val);
  const surplusCandPool = (surplusCandidates ?? [])
    .filter(c => c.val != null && c.val > 0);

  let bestSurplusSwap = null, bestSurplusSwapDist = Infinity;
  for (const x of surplusItemsPool) {
    for (const z of surplusCandPool) {
      if (z.val >= x.val) continue;          // must be a downgrade
      if (z.type === x.type && z.type === 'pick') continue; // pick-for-pick swap rarely helpful
      const newGap = gap - x.val + z.val;
      const dist = Math.abs(newGap);
      if (dist < bestSurplusSwapDist && (newGap >= -gap * 0.25)) {
        bestSurplusSwapDist = dist;
        bestSurplusSwap = { remove: x, add: z, newGap };
      }
    }
  }
  if (bestSurplusSwap && bestSurplusSwapDist < gap * 0.9) {
    const key = `swap:${bestSurplusSwap.remove.id}:${bestSurplusSwap.add.id}`;
    dedup(key, () => results.push({
      action: 'swap', side: surplusSide,
      remove: bestSurplusSwap.remove, add: bestSurplusSwap.add,
      items: [bestSurplusSwap.remove], newGap: bestSurplusSwap.newGap,
    }));
  }

  // ── SWAP on deficit side (upgrade a deficit item) ──────────────────────────
  const deficitItemsPool = (deficitItems ?? [])
    .filter(it => it.val != null && it.val > 0)
    .sort((a, b) => a.val - b.val);
  const deficitCandPool = (deficitCandidates ?? [])
    .filter(c => c.val != null && c.val > 0);

  let bestDeficitSwap = null, bestDeficitSwapDist = Infinity;
  for (const x of deficitItemsPool) {
    for (const z of deficitCandPool) {
      if (z.val <= x.val) continue;          // must be an upgrade
      if (z.type === x.type && z.type === 'pick') continue;
      const newGap = gap - (z.val - x.val);
      const dist = Math.abs(newGap);
      if (dist < bestDeficitSwapDist && (newGap >= -gap * 0.25)) {
        bestDeficitSwapDist = dist;
        bestDeficitSwap = { remove: x, add: z, newGap };
      }
    }
  }
  if (bestDeficitSwap && bestDeficitSwapDist < gap * 0.9) {
    const key = `swap:${bestDeficitSwap.remove.id}:${bestDeficitSwap.add.id}`;
    dedup(key, () => results.push({
      action: 'swap', side: deficitSide,
      remove: bestDeficitSwap.remove, add: bestDeficitSwap.add,
      items: [bestDeficitSwap.remove], newGap: bestDeficitSwap.newGap,
    }));
  }

  // Sort: closest remaining gap first, then fewest assets touched
  results.sort((a, b) => {
    const da = Math.abs(a.newGap), db = Math.abs(b.newGap);
    if (da !== db) return da - db;
    return (a.action === 'add' ? (a.items?.length ?? 1) : 1) -
           (b.action === 'add' ? (b.items?.length ?? 1) : 1);
  });

  return results.slice(0, 4);
}

/**
 * Build the candidate pool for package suggestions from a roster.
 *
 * @param {number}   rosterId       - Roster to pull candidates from
 * @param {Array}    rosters        - All rosters
 * @param {string[]} excludeIds     - Player IDs already in the trade
 * @param {Array}    excludePickKeys - Pick keys already in the trade
 * @param {object}   sleeperPlayers - Sleeper players map
 * @param {Array}    ktcPlayers     - KTC dataset
 * @param {string}   leagueType     - '1qb' | 'sf'
 * @param {object}   rosterPicks    - From buildRosterPicks
 * @param {Array}    slots          - From buildRosterPicks
 */
export function buildCandidatePool(
  rosterId, rosters, excludeIds, excludePickKeys,
  sleeperPlayers, ktcPlayers, leagueType, rosterPicks, slots, pickValueMap, currentSeason,
  { dynastyKtcPlayers, seasonStats, scoringSettings, rankMap, idpValueMap, playerTradeValueDetailsMap, league = null, drafts = [], format = 'redraft' } = {},
) {
  const candidates = [];
  const roster = rosters.find(r => String(r.roster_id) === String(rosterId));
  if (!roster) return candidates;

  // Player candidates
  const playerIds = [...new Set([...(roster.players ?? []), ...(roster.reserve ?? [])])];
  const excludeSet = new Set(excludeIds);
  for (const pid of playerIds) {
    if (excludeSet.has(pid)) continue;
    const sp = sleeperPlayers?.[pid];
    const detail = resolveTradePlayerValueDetail({
      id: pid,
      playerTradeValueDetailsMap,
      players: sleeperPlayers,
      adjustedKtcPlayers: ktcPlayers,
      adjustedDynastyKtcPlayers: dynastyKtcPlayers,
      leagueType,
      format,
      seasonStats,
      scoringSettings,
      rankMap,
      mergedIDPMap: idpValueMap,
    });
    const val = detail?.value ?? null;
    const pos = sp?.position ?? '';

    candidates.push({
      id: pid,
      label: sp?.full_name ?? pid,
      position: pos,
      team: sp?.team ?? '',
      val,
      type: 'player',
    });
  }

  // Pick candidates
  const ownedPicks = getPicksForRoster(rosterId, rosterPicks, slots);
  const excludePickSet = new Set(excludePickKeys);
  for (const pick of ownedPicks) {
    if (excludePickSet.has(pick.key)) continue;
    const valuation = valueDraftPick(pick, {
      rosters,
      ktcPlayers,
      leagueType,
      pickValueMap,
      currentSeason,
      league,
      drafts,
    });
    candidates.push(buildDraftPickTradeItem(pick, valuation));
  }

  return candidates;
}
