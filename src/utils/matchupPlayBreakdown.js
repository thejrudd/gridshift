// matchupPlayBreakdown.js — where one scoring play's fantasy points came from,
// for the Matchups scoring-play hover card.
//
// The rows are the play's own stat line scored through the league's settings
// (the shared buildFantasyScoringBreakdown labels and multipliers, with the
// player's position), so they add up to the play's own estimate. A reconciled
// play also carries the adjustment that brought the player's plays to the
// official total; it gets its own row so the card always sums to the points the
// row shows. Pure: no React, no fetching.

import { buildFantasyScoringBreakdown, getFantasyBreakdownLabel } from './fantasyBreakdownRows.js';
import { getPricedTackleKey } from './playByPlay/playStatDelta.js';

const EPSILON = 0.005;

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

// The stat line as it was priced: a generic tackle becomes the solo or
// assisted tackle the league actually pays.
function pricedStats(event, scoringSettings) {
  const stats = { ...(event?.stats ?? {}) };
  const tackleKey = getPricedTackleKey(event?.play, stats, scoringSettings, event?.tackleShare);
  if (tackleKey) {
    stats[tackleKey] = (Number(stats[tackleKey]) || 0) + Number(stats.idp_tkl);
    delete stats.idp_tkl;
  }
  return stats;
}

/**
 * `{ rows: [{ key, label, statVal, pts }], total }` for a Matchups feed event.
 * `event.pts` is the shown value; `event.rawPts` (reconciled plays) or
 * `event.pts - event.adjustment` is the play's own estimate.
 */
export function buildPlayPointsBreakdown(event, scoringSettings) {
  const total = round2(event?.pts);
  const adjustment = round2(event?.adjustment);
  const ownPoints = Number.isFinite(Number(event?.rawPts)) ? round2(event.rawPts) : round2(total - adjustment);
  const scoringPosition = event?.offPositionDefense ? null : event?.position ?? null;
  const stats = pricedStats(event, scoringSettings);
  const defensiveStats = {};
  // An offensive player's tackle and forced fumble on a turnover's return are
  // priced outside his position (`estimatePlayPoints`).
  const offPositionKeys = [
    ...(event?.returnTackle ? ['idp_tkl', 'idp_tkl_solo', 'idp_tkl_ast'] : []),
    ...(event?.returnForce ? ['idp_ff'] : []),
  ];
  for (const key of offPositionKeys) {
    if (stats[key] != null) { defensiveStats[key] = stats[key]; delete stats[key]; }
  }
  const defensive = offPositionKeys.length
    ? buildFantasyScoringBreakdown(defensiveStats, scoringSettings, null, { preferRawStats: true })
    : { rows: [], total: 0 };
  const { rows } = buildFantasyScoringBreakdown(stats, scoringSettings, scoringPosition, {
    authoritativeTotal: round2(ownPoints - defensive.total),
    preferRawStats: true,
    fallbackTotalLabel: 'Points',
    adjustmentLabel: 'Rounding',
  });
  const out = [...rows, ...defensive.rows].map(({ key, label, statVal, pts }) => ({ key, label, statVal, pts }));
  // The official correction, by stat where reconciliation traced it to this
  // play ("Official Rec Yards +2"), and one line for whatever no stat explains.
  let unexplained = adjustment;
  (event?.adjustmentParts ?? []).forEach(({ key, gap, pts }) => {
    out.push({
      key: `official_adjustment:${key}`,
      label: `Official ${getFantasyBreakdownLabel(key)}`,
      statVal: `${gap > 0 ? '+' : '−'}${Math.abs(gap)}`,
      pts: round2(pts),
    });
    unexplained = round2(unexplained - pts);
  });
  if (Math.abs(unexplained) >= EPSILON) {
    out.push({ key: 'official_adjustment', label: 'Official scoring correction', statVal: null, pts: unexplained });
  }
  return { rows: out, total };
}
