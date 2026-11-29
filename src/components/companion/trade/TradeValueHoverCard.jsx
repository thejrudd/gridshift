import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getCompanionPositionColor, getPositionTextColor } from '../../../utils/companionAssetVisuals.js';
import { fmtTradeValue, getTradeCurrentContextLabels } from '../../../utils/tradeValueScale.js';

function getFormatLabel(format) {
  if (format === 'dynasty') return 'Dynasty';
  if (format === 'keeper') return 'Keeper';
  return 'Redraft';
}

/**
 * Build concise, scannable bullet items explaining a player's trade value
 * without prose paragraphs.
 */
export function buildTradeValueBullets(item) {
  if (!item || item.type !== 'player') return [];
  const bullets = [];
  const hasAvg = Number.isFinite(Number(item.avgPPG));
  const hasPrior = Number.isFinite(Number(item.priorAvgPPG));
  const hasUtility = Number.isFinite(Number(item.utilityScore));
  const hasMarket = Number.isFinite(Number(item.marketScore));
  const gp = Number(item.gp);
  const isEarlySeason = !Number.isFinite(gp) || gp < 6;

  if (hasAvg) {
    const rankText = item.rankInfo ? ` · #${item.rankInfo.rank} ${item.rankInfo.posLabel}` : '';
    const gamesText = Number.isFinite(gp) && gp > 0 ? ` (${gp}g)` : '';
    bullets.push({
      tone: 'neutral',
      text: `${Number(item.avgPPG).toFixed(1)} PPG${gamesText}${rankText}`,
    });
  } else if (hasPrior) {
    const yr = item.priorSeasonShort ? `'${item.priorSeasonShort}` : 'Prior';
    bullets.push({
      tone: 'neutral',
      text: `${yr} baseline: ${Number(item.priorAvgPPG).toFixed(1)} PPG`,
    });
  }

  if (hasAvg && hasPrior) {
    const diff = Number(item.avgPPG) - Number(item.priorAvgPPG);
    const yr = item.priorSeasonShort ? `'${item.priorSeasonShort}` : 'prior';
    const sign = diff >= 0 ? '+' : '';
    const suffix = isEarlySeason ? ' · early-season blend' : '';
    bullets.push({
      tone: diff >= 2 ? 'up' : diff <= -2 ? 'down' : 'neutral',
      text: `${sign}${diff.toFixed(1)} PPG vs. ${yr} (${Number(item.priorAvgPPG).toFixed(1)} avg)${suffix}`,
    });
  }

  const contextLabels = getTradeCurrentContextLabels(item.currentContext);
  for (const label of contextLabels.slice(0, 2)) {
    const clean = label.replace(/^BDL\s+/i, '');
    bullets.push({
      tone: /injury|out|doubtful|ir|inactive/i.test(clean) ? 'down' : 'neutral',
      text: clean,
    });
  }

  if (hasUtility && hasMarket) {
    const gap = Number(item.marketScore) - Number(item.utilityScore);
    const ageText = item.age != null ? ` (Age ${item.age})` : '';
    if (gap >= 12) {
      bullets.push({ tone: 'up', text: `Market demand lift${ageText}` });
    } else if (gap <= -12) {
      bullets.push({ tone: 'down', text: `Market demand discount${ageText}` });
    }
  } else if (hasUtility && !hasMarket) {
    bullets.push({ tone: 'neutral', text: 'League-scored only (no KTC listing)' });
  }

  return bullets.slice(0, 4);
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
      const cardW = cardEl?.offsetWidth || 328;
      const cardH = cardEl?.offsetHeight || 240;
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
  const formatLabel = getFormatLabel(item.format);
  const posColor = getCompanionPositionColor(item.position);
  const posText = posColor ? getPositionTextColor(posColor) : 'var(--color-label)';
  const bullets = buildTradeValueBullets(item);
  const priorLabel = item.priorSeasonShort ? `'${item.priorSeasonShort} Pace` : 'Prior Pace';
  const weeklyRows = Array.isArray(item.weeklyPoints) ? item.weeklyPoints : [];
  const weeklyValues = weeklyRows.map((row) => Math.max(0, Number(row.pts) || 0));
  const weeklyMax = weeklyValues.length
    ? Math.max(...weeklyValues, Number(item.avgPPG) || 0, 1)
    : 1;
  const weeklyMin = weeklyValues.length ? Math.min(...weeklyValues) : null;
  const weeklyPeak = weeklyValues.length ? Math.max(...weeklyValues) : null;
  const avgLineY = Number.isFinite(Number(item.avgPPG))
    ? 44 - (Math.max(0, Number(item.avgPPG)) / weeklyMax) * 38
    : null;
  const rangeSpan = weeklyPeak != null && weeklyMin != null && weeklyPeak > weeklyMin
    ? weeklyPeak - weeklyMin
    : null;
  const avgMarkerPct = rangeSpan && Number.isFinite(Number(item.avgPPG))
    ? Math.max(0, Math.min(100, ((Number(item.avgPPG) - weeklyMin) / rangeSpan) * 100))
    : null;

  return createPortal(
    <div
      ref={cardRef}
      role={interactive ? 'dialog' : 'tooltip'}
      aria-label={`${item.label} trade value breakdown`}
      className={`trade-value-hover-card${interactive ? ' is-interactive' : ''}`}
      style={{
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

      {bullets.length > 0 && (
        <ul className="trade-value-hover-card__bullets">
          {bullets.map((bullet) => (
            <li key={bullet.text} className={`trade-value-hover-card__bullet is-${bullet.tone}`}>
              <span className="trade-value-hover-card__dot" aria-hidden="true" />
              <span>{bullet.text}</span>
            </li>
          ))}
        </ul>
      )}

      {weeklyRows.length > 0 && (
        <div className="trade-value-hover-card__chart-block">
          <div className="trade-value-hover-card__chart-label">
            <span>Points by week</span>
            {item.avgPPG != null && <span>Avg: {Number(item.avgPPG).toFixed(1)}</span>}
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
          {rangeSpan != null && avgMarkerPct != null && (
            <div className="trade-value-hover-card__range">
              <span>Low {weeklyMin.toFixed(1)}</span>
              <div className="trade-value-hover-card__range-track" aria-hidden="true">
                <span
                  className="trade-value-hover-card__range-avg"
                  style={{ left: `${avgMarkerPct}%`, background: posColor ?? 'var(--color-accent)' }}
                />
              </div>
              <span>High {weeklyPeak.toFixed(1)}</span>
            </div>
          )}
        </div>
      )}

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
