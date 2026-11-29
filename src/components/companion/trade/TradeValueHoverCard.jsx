import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getCompanionPositionColor, getPositionTextColor } from '../../../utils/companionAssetVisuals.js';
import { fmtTradeValue } from '../../../utils/tradeValueScale.js';

function getFormatWeights(format) {
  if (format === 'dynasty') return { localPct: 50, marketPct: 50, label: 'Dynasty' };
  if (format === 'keeper') return { localPct: 65, marketPct: 35, label: 'Keeper' };
  return { localPct: 75, marketPct: 25, label: 'Redraft' };
}

/**
 * Build a plain-English 1–2 sentence explanation of why a player carries their
 * current 0–100 Trade value, grounded in the exact numbers shown on the card.
 */
export function buildTradeValuePlainSummary(item) {
  if (!item || item.type !== 'player') return '';
  const parts = [];
  const hasAvg = Number.isFinite(Number(item.avgPPG));
  const hasPrior = Number.isFinite(Number(item.priorAvgPPG));
  const hasUtility = Number.isFinite(Number(item.utilityScore));
  const hasMarket = Number.isFinite(Number(item.marketScore));
  const gp = Number(item.gp);

  if (hasAvg) {
    const gamesText = Number.isFinite(gp) && gp > 0 ? ` across ${gp} ${gp === 1 ? 'game' : 'games'}` : '';
    const byeText = item.byeWeek != null ? ` (Bye Wk ${item.byeWeek})` : '';
    parts.push(`Averaging ${Number(item.avgPPG).toFixed(1)} PPG${gamesText}${byeText}.`);
  } else if (hasPrior) {
    const yr = item.priorSeasonShort ? `'${item.priorSeasonShort}` : 'Last season';
    parts.push(`Anchored on ${yr} pace (${Number(item.priorAvgPPG).toFixed(1)} PPG) with limited current-season games.`);
  }

  if (hasAvg && hasPrior) {
    const diff = Number(item.avgPPG) - Number(item.priorAvgPPG);
    const yr = item.priorSeasonShort ? `'${item.priorSeasonShort}` : 'last year';
    if (diff >= 2.5) {
      parts.push(`Up sharply from ${yr} (${Number(item.priorAvgPPG).toFixed(1)} PPG), so the model blends in some caution until a full season proves it.`);
    } else if (diff <= -2.5) {
      parts.push(`Down from ${yr} (${Number(item.priorAvgPPG).toFixed(1)} PPG), with prior track record softening the drop.`);
    } else {
      parts.push(`Consistent with ${yr} (${Number(item.priorAvgPPG).toFixed(1)} PPG), reinforcing a reliable baseline.`);
    }
  }

  if (hasUtility && hasMarket) {
    const gap = Number(item.marketScore) - Number(item.utilityScore);
    const ageNote = item.age != null ? ` at age ${item.age}` : '';
    if (gap >= 12) {
      parts.push(`Market demand${ageNote} lifts this value above current production alone.`);
    } else if (gap <= -12) {
      parts.push(`Lower market demand${ageNote} pulls this value down relative to current scoring.`);
    }
  } else if (hasUtility && !hasMarket) {
    parts.push('Scored purely from your league\'s PPG, roster slots, and positional drop-off.');
  } else if (!hasUtility && hasMarket) {
    parts.push('Estimated from market rankings while local season data is unavailable.');
  }

  return parts.join(' ');
}

export default function TradeValueHoverCard({
  item,
  anchorEl,
  open,
  interactive = false,
  onClose = null,
}) {
  const cardRef = useRef(null);
  const [coords, setCoords] = useState(null);

  useLayoutEffect(() => {
    if (!open || !anchorEl || typeof window === 'undefined') {
      setCoords(null);
      return undefined;
    }

    const place = () => {
      const rect = anchorEl.getBoundingClientRect();
      const cardEl = cardRef.current;
      const cardW = cardEl?.offsetWidth || 320;
      const cardH = cardEl?.offsetHeight || 220;
      const pad = 12;
      const maxLeft = Math.max(pad, window.innerWidth - cardW - pad);
      const centeredLeft = rect.left + rect.width / 2 - cardW / 2;
      const left = Math.max(pad, Math.min(maxLeft, centeredLeft));

      const spaceBelow = window.innerHeight - rect.bottom - pad;
      const spaceAbove = rect.top - pad;
      const placeBelow = spaceBelow >= cardH + 8 || spaceBelow >= spaceAbove;
      const rawTop = placeBelow ? rect.bottom + 8 : rect.top - cardH - 8;
      const top = Math.max(pad, Math.min(window.innerHeight - cardH - pad, rawTop));
      setCoords({ left, top });
    };

    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, anchorEl]);

  useEffect(() => {
    if (!open || !interactive || !onClose) return undefined;
    const handlePointerDown = (event) => {
      if (cardRef.current?.contains(event.target) || anchorEl?.contains(event.target)) return;
      onClose();
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, interactive, onClose, anchorEl]);

  if (!open || !item || item.type !== 'player' || typeof document === 'undefined') return null;

  const value = item.adjVal ?? item.val;
  const hasUtility = Number.isFinite(Number(item.utilityScore));
  const hasMarket = Number.isFinite(Number(item.marketScore));
  const { localPct, marketPct, label: formatLabel } = getFormatWeights(item.format);
  const effectiveLocalPct = hasUtility ? (hasMarket ? localPct : 100) : 0;
  const effectiveMarketPct = hasMarket ? (hasUtility ? marketPct : 100) : 0;
  const posColor = getCompanionPositionColor(item.position);
  const posText = posColor ? getPositionTextColor(posColor) : 'var(--color-label)';
  const summary = buildTradeValuePlainSummary(item);
  const priorLabel = item.priorSeasonShort ? `'${item.priorSeasonShort} Pace` : 'Prior Pace';
  const weeklyRows = Array.isArray(item.weeklyPoints) ? item.weeklyPoints : [];
  const weeklyMax = weeklyRows.length
    ? Math.max(...weeklyRows.map((row) => Math.max(0, Number(row.pts) || 0)), Number(item.avgPPG) || 0, 1)
    : 1;
  const avgLineY = Number.isFinite(Number(item.avgPPG))
    ? 44 - (Math.max(0, Number(item.avgPPG)) / weeklyMax) * 38
    : null;

  return createPortal(
    <div
      ref={cardRef}
      role={interactive ? 'dialog' : 'tooltip'}
      aria-label={`${item.label} trade value breakdown`}
      className={`trade-value-hover-card${interactive ? ' is-interactive' : ''}`}
      style={{
        '--trade-hover-accent': posColor ?? 'var(--color-accent)',
        left: coords ? coords.left : -9999,
        top: coords ? coords.top : 0,
        visibility: coords ? 'visible' : 'hidden',
      }}
    >
      <div className="trade-value-hover-card__header">
        <div className="trade-value-hover-card__title-group">
          {item.position && (
            <span
              className="trade-value-hover-card__pos"
              style={{ background: posColor ?? 'var(--color-fill-secondary)', color: posText }}
            >
              {item.position}
            </span>
          )}
          <div className="min-w-0">
            <div className="trade-value-hover-card__name">{item.label}</div>
            <div className="trade-value-hover-card__sub">
              {[
                item.team,
                item.age != null ? `Age ${item.age}` : null,
                item.byeWeek != null ? `Bye Wk ${item.byeWeek}` : null,
              ].filter(Boolean).join(' · ')}
            </div>
          </div>
        </div>
        <div className="trade-value-hover-card__score-wrap">
          <span className="trade-value-hover-card__score-kicker">VALUE</span>
          <span className="trade-value-hover-card__score">{fmtTradeValue(value)}</span>
        </div>
      </div>

      {summary && (
        <p className="trade-value-hover-card__summary">{summary}</p>
      )}

      {weeklyRows.length > 0 && (
        <div className="trade-value-hover-card__chart-block">
          <div className="trade-value-hover-card__chart-label">
            <span>Points by week</span>
            {item.avgPPG != null && <span>Dashed: {Number(item.avgPPG).toFixed(1)} avg</span>}
          </div>
          <svg className="trade-value-hover-card__weeks" viewBox="0 0 296 56" width="100%" aria-hidden="true">
            {weeklyRows.map((row, index) => {
              const band = 296 / weeklyRows.length;
              const ptsVal = Math.max(0, Number(row.pts) || 0);
              const barH = Math.max(2, (ptsVal / weeklyMax) * 38);
              const barW = Math.max(4, Math.min(18, band - 4));
              const x = index * band + (band - barW) / 2;
              const isUnder = Number.isFinite(Number(item.avgPPG)) && ptsVal < Number(item.avgPPG);
              return (
                <g key={row.week}>
                  <rect
                    x={x}
                    y={44 - barH}
                    width={barW}
                    height={barH}
                    rx="2"
                    fill={posColor ?? 'var(--color-accent)'}
                    className={isUnder ? 'is-under' : undefined}
                  />
                  <text x={x + barW / 2} y="54" textAnchor="middle">{row.week}</text>
                </g>
              );
            })}
            {avgLineY != null && (
              <line
                x1="0"
                x2="296"
                y1={avgLineY}
                y2={avgLineY}
                className="trade-value-hover-card__avg-line"
              />
            )}
          </svg>
        </div>
      )}

      <div className="trade-value-hover-card__bars">
        {hasUtility && (
          <div className="trade-value-hover-card__bar-row">
            <div className="trade-value-hover-card__bar-meta">
              <span>Your League ({effectiveLocalPct}%)</span>
              <strong>{Math.round(Number(item.utilityScore))}</strong>
            </div>
            <div className="trade-value-hover-card__track" aria-hidden="true">
              <div
                className="trade-value-hover-card__fill trade-value-hover-card__fill--local"
                style={{ width: `${Math.max(2, Math.min(100, Number(item.utilityScore)))}%` }}
              />
            </div>
          </div>
        )}
        {hasMarket && (
          <div className="trade-value-hover-card__bar-row">
            <div className="trade-value-hover-card__bar-meta">
              <span>Market ({effectiveMarketPct}%)</span>
              <strong>{Math.round(Number(item.marketScore))}</strong>
            </div>
            <div className="trade-value-hover-card__track" aria-hidden="true">
              <div
                className="trade-value-hover-card__fill trade-value-hover-card__fill--market"
                style={{ width: `${Math.max(2, Math.min(100, Number(item.marketScore)))}%` }}
              />
            </div>
          </div>
        )}
      </div>

      <div className="trade-value-hover-card__stats">
        <div className="trade-value-hover-card__stat">
          <span className="trade-value-hover-card__stat-label">This Season</span>
          <strong className="trade-value-hover-card__stat-val">
            {item.avgPPG != null ? `${Number(item.avgPPG).toFixed(1)} avg` : '—'}
            {item.totalPts != null ? ` · ${Number(item.totalPts).toFixed(1)} pts` : ''}
          </strong>
        </div>
        <div className="trade-value-hover-card__stat">
          <span className="trade-value-hover-card__stat-label">{priorLabel}</span>
          <strong className="trade-value-hover-card__stat-val">
            {item.priorAvgPPG != null ? `${Number(item.priorAvgPPG).toFixed(1)} avg` : 'No prior sample'}
          </strong>
        </div>
        <div className="trade-value-hover-card__stat">
          <span className="trade-value-hover-card__stat-label">Season Rank</span>
          <strong className="trade-value-hover-card__stat-val">
            {item.rankInfo ? `#${item.rankInfo.rank} ${item.rankInfo.posLabel}` : '—'}
            {Number(item.gp) > 0 ? ` (${item.gp}g)` : ''}
          </strong>
        </div>
        <div className="trade-value-hover-card__stat">
          <span className="trade-value-hover-card__stat-label">League Model</span>
          <strong className="trade-value-hover-card__stat-val">
            {formatLabel}{item.leagueSize ? ` · ${item.leagueSize}-Team` : ''}
          </strong>
        </div>
      </div>
    </div>,
    document.body,
  );
}
