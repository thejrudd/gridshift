import { findKtcPlayerFromSleeper, getKtcValue } from './ktcApi.js';
import { calcPointsFromTotals } from './scoringEngine.js';
import { combineTradeValueSignals, normalizeKtcMarketValues, TRADE_VALUE_SCALE_ID } from './tradeValueScale.js';

// When a player has no redraft (fantasy) KTC value, we fall back to their
// dynasty value and apply this discount. Dynasty values are inflated by
// age/upside; a ~0.60 factor brings them roughly in line with redraft scale.
export const DYNASTY_FALLBACK_MULT = 0.60;

// An empty side is worth zero; a side containing an unknown asset has no total.
export function sumTradeValues(values) {
  return values.every(Number.isFinite) ? values.reduce((sum, value) => sum + value, 0) : null;
}

// Partial view of a side: the sum of the assets that have a value plus how many
// do not. Display and flagging only; a partial sum must never feed a fairness
// verdict, which still requires `sumTradeValues` (every asset valued).
export function summarizeTradeValues(values) {
  const list = Array.isArray(values) ? values : [];
  const valued = list.filter(Number.isFinite);
  return {
    total: sumTradeValues(list),
    partialTotal: valued.reduce((sum, value) => sum + value, 0),
    valuedCount: valued.length,
    unvaluedCount: list.length - valued.length,
  };
}

// KTC does not publish market values for these roster positions. Some payloads
// can still contain a name-matched placeholder row with value 0, which must not
// short-circuit the league-scored production estimate.
const GENERATED_VALUE_POSITIONS = new Set([
  'DL', 'LB', 'DB', 'DE', 'DT', 'EDG', 'EDGE', 'ILB', 'OLB', 'CB', 'S', 'SS', 'FS',
  'DEF', 'DST', 'D/ST', 'K', 'PK', 'KICKER',
]);

function isGeneratedValuePosition(position) {
  return GENERATED_VALUE_POSITIONS.has(String(position ?? '').trim().toUpperCase());
}

export function computeTradePlayerValueDetail({
  id,
  players,
  adjustedKtcPlayers,
  adjustedDynastyKtcPlayers,
  leagueType,
  format = 'redraft',
  isDynasty = false,
  seasonStats,
  weeklyStats,
  priorSeasonStats = null,
  priorWeeklyStats = null,
  scoringSettings,
  rankMap,
  mergedIDPMap,
  leagueUtilityValueMap,
  ktcMarketValueMap,
  dynastyMarketValueMap,
  positionCeilings = null,
  currentContextMap,
}) {
  const player = players?.[id];
  if (!player) return null;

  const effectiveFormat = isDynasty ? 'dynasty' : format;
  const usesGeneratedValue = isGeneratedValuePosition(player.position);
  const ktc = usesGeneratedValue
    ? null
    : findKtcPlayerFromSleeper(id, players, adjustedKtcPlayers ?? []);
  const dynastyKtc = !usesGeneratedValue && adjustedDynastyKtcPlayers?.length
    ? findKtcPlayerFromSleeper(id, players, adjustedDynastyKtcPlayers)
    : null;
  let rawVal = usesGeneratedValue ? null : getKtcValue(ktc, leagueType);
  // KTC's zero is also used as an unvalued placeholder. Treat it as missing
  // so a redraft player can use the existing dynasty fallback and so a
  // placeholder never becomes a real 0 Trade value.
  if (rawVal != null && Number(rawVal) <= 0) rawVal = null;
  let dynastyFallback = false;

  if (!usesGeneratedValue && rawVal == null && dynastyKtc) {
    const dynastyVal = getKtcValue(dynastyKtc, leagueType);
    if (dynastyVal != null && Number(dynastyVal) > 0) {
      rawVal = effectiveFormat === 'keeper'
        ? Math.round(dynastyVal)
        : Math.round(dynastyVal * DYNASTY_FALLBACK_MULT);
      dynastyFallback = true;
    }
  }

  const stats = seasonStats?.[id];
  const pts = stats ? calcPointsFromTotals(stats, scoringSettings, player.position) : null;
  const gp = Number(stats?.gp ?? stats?.games_played ?? weeklyStats?.[id]?.length ?? 0);
  const avgPPG = pts != null && gp ? pts / gp : null;
  const priorStats = priorSeasonStats?.[id];
  const priorPts = priorStats ? calcPointsFromTotals(priorStats, scoringSettings, player.position) : null;
  const priorGp = Number(priorStats?.gp ?? priorStats?.games_played ?? priorWeeklyStats?.[id]?.length ?? 0);
  const priorAvgPPG = priorPts != null && priorGp > 0 ? priorPts / priorGp : null;
  const rankInfo = rankMap?.[id] ?? null;
  const localUtilityScore = leagueUtilityValueMap?.get(id) ?? mergedIDPMap?.get(id) ?? null;
  const ktcOptions = positionCeilings ? { positionCeilings } : undefined;
  const selectedKtcMarketMap = ktcMarketValueMap ?? normalizeKtcMarketValues(adjustedKtcPlayers, leagueType, ktcOptions);
  const selectedDynastyMarketMap = dynastyMarketValueMap ?? normalizeKtcMarketValues(adjustedDynastyKtcPlayers, leagueType, ktcOptions);
  const directMarketScore = selectedKtcMarketMap?.get(ktc) ?? null;
  const dynastyMarketScore = dynastyKtc ? (selectedDynastyMarketMap?.get(dynastyKtc) ?? null) : null;

  let marketScore = null;
  if (!usesGeneratedValue) {
    if (effectiveFormat === 'keeper') {
      if (Number.isFinite(directMarketScore) && Number.isFinite(dynastyMarketScore)) {
        marketScore = Math.round((directMarketScore + dynastyMarketScore) / 2);
      } else if (Number.isFinite(directMarketScore)) {
        marketScore = directMarketScore;
      } else if (Number.isFinite(dynastyMarketScore)) {
        marketScore = dynastyMarketScore;
      }
    } else {
      marketScore = directMarketScore ?? (dynastyFallback && Number.isFinite(dynastyMarketScore)
        ? Math.round(dynastyMarketScore * DYNASTY_FALLBACK_MULT)
        : null);
    }
  }

  const value = combineTradeValueSignals(localUtilityScore, marketScore, {
    format: effectiveFormat,
    isDynasty: effectiveFormat === 'dynasty',
  });
  if (value == null) return null;
  const isEstimated = !Number.isFinite(localUtilityScore) || !Number.isFinite(marketScore);
  if (usesGeneratedValue && Number.isFinite(localUtilityScore)) rawVal = localUtilityScore;

  return {
    value,
    rawVal,
    marketScore,
    utilityScore: Number.isFinite(localUtilityScore) ? localUtilityScore : null,
    valueScale: TRADE_VALUE_SCALE_ID,
    pts,
    gp,
    avgPPG,
    priorAvgPPG,
    rankInfo,
    dynastyFallback,
    isEstimated,
    valueSource: Number.isFinite(localUtilityScore)
      ? (Number.isFinite(marketScore) ? 'fantasy-viability+market' : 'fantasy-viability')
      : (Number.isFinite(marketScore) ? 'market-estimate' : 'unavailable'),
    currentContext: currentContextMap?.get(String(id)) ?? null,
    ktcEntry: ktc ?? null,
  };
}

export function resolveTradePlayerValueDetail({
  id,
  playerTradeValueDetailsMap,
  ...detailOptions
}) {
  return playerTradeValueDetailsMap?.get(id) ?? computeTradePlayerValueDetail({ id, ...detailOptions });
}
