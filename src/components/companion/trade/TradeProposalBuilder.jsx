/* eslint-disable react-hooks/static-components */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { GROUP_TOOLTIP_MS, isTooltipGroup } from '../../../utils/tooltipTiming.js';
import { useTheme } from '../../../context/ThemeContext';
import { fmtTradeValue, formatUnvaluedCount } from '../../../utils/tradeValueScale';
import { getPicksForRoster, valueDraftPick } from '../../../utils/tradeEngine';
import { getDraftPickLabel } from '../../../utils/draftPickDisplay';
import CompanionAssetRow from '../CompanionAssetRow.jsx';
import { CompanionSelectorButton, CompanionSelectorRail } from '../CompanionSelectorControls.jsx';
import TradeValueHoverCard from './TradeValueHoverCard.jsx';
import {
  POSITION_COLORS,
} from './tradeUiHelpers';

const TRADE_LOGO_SIDE_THEME_OPTIONS = { logoSide: 'end' };

function getTradeAssetMetaSegments(item) {
  if (item.type === 'pick') {
    return [];
  }

  // Keep the player card focused on team, rank, and seasonal points;
  // age, bye week, prior pace, projections, and charts live in the hover card.
  const segments = [
    item.team || null,
    item.rankInfo ? `#${item.rankInfo.rank}` : null,
    item.totalPts != null ? `${item.totalPts.toFixed(1)} pts` : null,
  ];
  return segments.filter(Boolean);
}


function TradeSideAssetRow({ item, darkMode, onOpenPlayer, onRemove }) {
  const rowWrapRef = useRef(null);
  const [hoverOpen, setHoverOpen] = useState(false);
  const hoverTimerRef = useRef(null);
  const [touchOpen, setTouchOpen] = useState(false);
  const isInteractive = item.type === 'player' && !!onOpenPlayer;
  const metaSegments = getTradeAssetMetaSegments(item);
  const value = item.adjVal ?? item.val;
  const valueIsEstimated = item.dynastyFallback || item.idpFallback || item.estimated;
  const hasNoValue = !Number.isFinite(Number(value)) || value == null;
  const valueKicker = item.type === 'player' && item.avgPPG != null ? `${item.avgPPG.toFixed(1)} avg` : 'Value';
  const hasValueHelp = item.type === 'player' && !hasNoValue;
  const showCard = hasValueHelp && (hoverOpen || touchOpen);
  const closeHover = () => {
    window.clearTimeout(hoverTimerRef.current);
    setHoverOpen(false);
  };
  useEffect(() => {
    if (!hasValueHelp) return undefined;
    const dismissOnEscape = (event) => {
      if (event.key === 'Escape') closeHover();
    };
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      window.clearTimeout(hoverTimerRef.current);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [hasValueHelp]);

  return (
    <div
      ref={rowWrapRef}
      className="relative"
      data-trade-value-help={hasValueHelp ? '' : undefined}
      onPointerEnter={(event) => {
        if (!hasValueHelp || event.pointerType !== 'mouse') return;
        if (isTooltipGroup(event.currentTarget, '[data-trade-value-help]')) {
          hoverTimerRef.current = window.setTimeout(() => setHoverOpen(true), GROUP_TOOLTIP_MS);
        } else {
          setHoverOpen(true);
        }
      }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') closeHover(); }}
      onPointerCancel={closeHover}
      onFocus={(event) => {
        if (hasValueHelp && event.target.matches(':focus-visible')) {
          window.clearTimeout(hoverTimerRef.current);
          setHoverOpen(true);
        }
      }}
      onClickCapture={closeHover}
      onBlur={(event) => {
        if (!rowWrapRef.current?.contains(event.relatedTarget)) {
          closeHover();
          setTouchOpen(false);
        }
      }}
    >
      <CompanionAssetRow
        asset={item}
        darkMode={darkMode}
        selected
        showSelectionMark
        teamThemeOptions={TRADE_LOGO_SIDE_THEME_OPTIONS}
        interactive={isInteractive}
        dataTestId={`trade-side-asset-${item.type}-${item.id}`}
        title={item.type === 'player' && !hasNoValue ? '' : undefined}
        metaPrefix=""
        metaSegments={metaSegments}
        valueKicker={valueKicker}
        valueLabel={hasNoValue ? 'No value' : `${valueIsEstimated ? '~' : ''}${fmtTradeValue(value)}`}
        valueTitle={hasNoValue
          ? `No value yet. This ${item.type === 'pick' ? 'pick' : 'player'} is left out of the side total.`
          : undefined}
        trailing={item.type === 'player' && !hasNoValue ? (
          <button
            type="button"
            className="trade-selection-row__info-trigger"
            aria-label={`Explain ${item.label} trade value`}
            aria-expanded={touchOpen}
            onClick={(event) => {
              event.stopPropagation();
              setTouchOpen((prev) => !prev);
            }}
          >
            i
          </button>
        ) : null}
        onClick={isInteractive ? onOpenPlayer : null}
        onRemove={onRemove}
        removeLabel={`Remove ${item.label}`}
        loading="eager"
        ariaLabel={isInteractive ? `Open player stats for ${item.label}` : undefined}
      />
      <TradeValueHoverCard
        item={item}
        anchorEl={rowWrapRef.current}
        open={showCard}
        interactive={touchOpen}
        onClose={() => {
          setTouchOpen(false);
          closeHover();
        }}
      />
    </div>
  );
}

// ── getColorCommentary ─────────────────────────────────────────────────────────
// ── PartnerSelector ────────────────────────────────────────────────────────────
function PartnerSelector({ partnerRosters, value, onChange, label, buttonStyle }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const df = "var(--font-display, 'Barlow Condensed', sans-serif)";

  // Close on click outside
  useEffect(() => {
    if (!open) return;
    const handler = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const selected = partnerRosters.find(r => r.roster.roster_id === value) ?? null;

  const Avatar = ({ hash, name, size = 22 }) => hash ? (
    <img src={`https://sleepercdn.com/avatars/thumbs/${hash}`} alt={name}
      style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
      onError={e => { e.target.style.display = 'none'; }} />
  ) : (
    <div style={{ width: size, height: size, borderRadius: '50%', background: 'var(--color-fill-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.45, fontWeight: 700, color: 'var(--color-label-secondary)', flexShrink: 0 }}>
      {name?.[0]?.toUpperCase()}
    </div>
  );

  return (
      <div ref={ref} style={{ position: 'relative', flex: 1, minWidth: 0 }}>
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          style={{
            ...buttonStyle,
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 5,
            cursor: 'pointer',
          }}
        >
          {selected ? (
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {selected.displayName}
              </span>
          ) : (
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label || 'Select Partner'}</span>
          )}
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="var(--color-label-tertiary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
            style={{ flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 150ms' }}>
            <polyline points="6 9 12 15 18 9"/>
          </svg>
        </button>

        {open && (
          <div style={{
            position: 'absolute', top: 'calc(100% + 5px)', right: 0, zIndex: 50,
            width: 280, maxWidth: 'calc(100vw - 28px)',
            background: 'var(--color-bg-secondary)', border: '1px solid var(--color-separator)',
            borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.18), 0 2px 8px rgba(0,0,0,0.1)',
            overflow: 'hidden', maxHeight: 360, overflowY: 'auto',
          }}>
            {/* Clear option */}
            {value && (
              <button
                onClick={() => { onChange(null); setOpen(false); }}
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 9, padding: '8px 12px', background: 'transparent', border: 0, borderBottom: '1px solid var(--color-separator)', cursor: 'pointer', textAlign: 'left' }}
              >
                <div style={{ width: 22, height: 22, borderRadius: '50%', border: '1.5px dashed var(--color-separator)', flexShrink: 0 }} />
                <span style={{ fontSize: 'var(--type-label)', fontWeight: 500, color: 'var(--color-label-tertiary)', fontFamily: df, letterSpacing: '0.06em' }}>CLEAR PARTNER</span>
              </button>
            )}
            {partnerRosters.map(({ roster, displayName, avatarHash }) => {
              const isSelected = roster.roster_id === value;
              return (
                <button
                  key={roster.roster_id}
                  onClick={() => { onChange(roster.roster_id); setOpen(false); }}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', gap: 9, padding: '8px 12px',
                    background: isSelected ? 'var(--color-fill)' : 'transparent',
                    border: 0, borderBottom: '1px solid var(--color-separator)', cursor: 'pointer', textAlign: 'left',
                    transition: 'background 100ms',
                  }}
                  onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = 'var(--color-fill-secondary)'; }}
                  onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = 'transparent'; }}
                >
                  <Avatar hash={avatarHash} name={displayName} />
                  <span style={{ flex: 1, fontSize: 'var(--type-meta)', fontWeight: isSelected ? 700 : 500, color: isSelected ? 'var(--color-label)' : 'var(--color-label-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {displayName}
                  </span>
                  {isSelected && (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--color-signature)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
  );
}

function getColorCommentary(verdict, gap, partnerName) {
  if (!gap) return null;
  const pn = partnerName || 'your partner';
  const stablePick = (arr) => {
    const key = `${verdict}:${Math.round(gap / 25)}:${pn}`;
    let hash = 0;
    for (let i = 0; i < key.length; i += 1) {
      hash = ((hash << 5) - hash + key.charCodeAt(i)) | 0;
    }
    return arr[Math.abs(hash) % arr.length];
  };

  if (verdict === 'fair') return stablePick([
    `Straight swap — values are close. Pull the trigger.`,
    `Both sides are roughly even. Hard to argue either way.`,
    `Balanced deal. If both managers like it, there's no wrong answer.`,
    `Numbers say this is fair. Now it comes down to fit.`,
    `Close enough to call it even. League won't bat an eye.`,
    `This one's a wash on paper. Go with your gut.`,
    `Fairly valued on both sides. The tiebreaker is roster need.`,
    `Value neutral. If you want the players, do it.`,
  ]);

  if (verdict === 'favors_you') return stablePick([
    `You're getting the better end here. ${pn} might push back.`,
    `The value tilts your way. Don't be surprised if ${pn} counters.`,
    `You're winning this trade on paper. ${pn} may want something added.`,
    `Looks good for you. ${pn} is leaving some value on the table.`,
    `Smart get — you're coming out ahead. See if ${pn} bites.`,
    `The numbers favor you. Send it before they change their mind.`,
    `You're extracting more than you're giving up here.`,
    `${pn} is undervaluing their side. Take advantage if they're willing.`,
    `Nice return for you. ${pn} may be overrating what they're getting.`,
    `Favorable gap. If ${pn} accepts as-is, that's a win for your roster.`,
  ]);

  if (verdict === 'favors_them') return stablePick([
    `You're giving up more than you're getting. Try sweetening your side.`,
    `The value gap goes ${pn}'s way. Adjust the package before sending.`,
    `You're overpaying here. Consider trimming their side or adding from yours.`,
    `${pn} is getting the better end. Think about what you could pull back.`,
    `This deal currently favors ${pn}. Rebalance before you lock it in.`,
    `You're leaving value on the table. Don't finalize without tweaking.`,
    `The numbers say you're giving up too much. Revisit the terms.`,
    `${pn} comes out ahead on this one. Worth renegotiating.`,
    `Losing trade as constructed. Either add to your return or trim the cost.`,
    `Gap isn't in your favor. See if ${pn} will accept less from you.`,
  ]);

  return null;
}

// ── BroadcastScoreboard ────────────────────────────────────────────────────────
function arcPoint(cx, cy, r, deg) {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + r * Math.sin(rad), y: cy - r * Math.cos(rad) };
}

function describeArc(cx, cy, r, startDeg, endDeg) {
  const s = arcPoint(cx, cy, r, startDeg);
  const e = arcPoint(cx, cy, r, endDeg);
  const sweep = endDeg >= startDeg ? 1 : 0;
  const large = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r} ${r} 0 ${large} ${sweep} ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
}

function BroadcastScoreboard({ yourTotal, theirTotal, yourPartial, theirPartial, yourName, yourAvatar, partnerName, partnerAvatar, verdict, hasItems, onClear, onShareTrade, attribution }) {
  const gradId = useId();
  const { verdict: v, pct, gap } = verdict;
  const valuesUnavailable = hasItems && v === 'unavailable';
  const unvaluedTotal = (yourPartial?.unvaluedCount ?? 0) + (theirPartial?.unvaluedCount ?? 0);
  const incomplete = valuesUnavailable && unvaluedTotal > 0;
  const safePct = Number.isFinite(pct) ? pct : 0;
  const safeGap = Number.isFinite(gap) ? gap : 0;
  const sign = v === 'favors_you' ? 1 : v === 'favors_them' ? -1 : 0;

  let angleDeg = 0;
  if (hasItems && !valuesUnavailable) {
    if (v === 'fair') {
      if (Number.isFinite(yourTotal) && Number.isFinite(theirTotal) && yourTotal + theirTotal > 0) {
        angleDeg = Math.max(-6, Math.min(6, ((theirTotal - yourTotal) / (yourTotal + theirTotal)) * 120));
      }
    } else {
      angleDeg = sign * Math.max(11, Math.min((safePct / 100) * 44, 42));
    }
  }

  const cx = 158;
  const cy = 192;
  const r = 176;
  const baseY = 58;
  const apexPt = arcPoint(cx, cy, r, 0);
  const ballPt = arcPoint(cx, cy, r, angleDeg);
  const hasTrail = hasItems && !valuesUnavailable && Math.abs(angleDeg) >= 0.4;

  const activeColor = !hasItems || valuesUnavailable
    ? 'var(--color-label-tertiary)'
    : v === 'fair'
      ? 'var(--color-signature)'
      : v === 'favors_you'
        ? 'var(--color-accent-green)'
        : 'var(--color-accent-red)';

  const verdictText = !hasItems
    ? 'Build Trade'
    : incomplete
      ? 'Incomplete Deal'
    : valuesUnavailable
      ? 'Values Unavailable'
    : v === 'fair'
      ? 'Fair Deal'
      : v === 'favors_you'
        ? 'Favors You'
        : 'Favors Them';

  const verdictColor = !hasItems || valuesUnavailable
    ? 'var(--color-label-secondary)'
    : v === 'fair'
      ? 'var(--color-label)'
      : v === 'favors_you'
        ? 'var(--color-accent-green)'
        : 'var(--color-accent-red)';

  const detailText = !hasItems
    ? 'Add players or picks to compare'
    : incomplete
      ? `${unvaluedTotal} without a value · totals count the rest`
    : valuesUnavailable
      ? 'Add players with available values'
    : v === 'fair'
      ? (safeGap > 0 ? `${fmtTradeValue(safeGap)} pt gap · Balanced` : 'Balanced')
      : `${fmtTradeValue(safeGap)} gap · ${safePct}% ${v === 'favors_you' ? 'your way' : 'their way'}`;

  const yourTotalTone = !hasItems || valuesUnavailable || v === 'fair'
    ? 'default'
    : v === 'favors_them'
      ? 'red'
      : 'muted';
  const theirTotalTone = !hasItems || valuesUnavailable || v === 'fair'
    ? 'default'
    : v === 'favors_you'
      ? 'green'
      : 'muted';

  const arcTicks = [-32, -18, -8, 0, 8, 18, 32].map((deg) => {
    const isZero = deg === 0;
    const p1 = arcPoint(cx, cy, isZero ? r - 8 : r - 4.5, deg);
    const p2 = arcPoint(cx, cy, isZero ? r + 8 : r + 4.5, deg);
    return { deg, isZero, p1, p2 };
  });
  const endNodes = [-46, 46].map((deg) => ({ deg, ...arcPoint(cx, cy, r, deg) }));
  const horizonTicks = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];

  const Avatar = ({ hash, name, align = 'left' }) => hash ? (
    <img
      src={`https://sleepercdn.com/avatars/thumbs/${hash}`}
      alt=""
      className="trade-scoreboard__avatar"
      onError={(e) => { e.currentTarget.style.opacity = '0'; }}
    />
  ) : (
    <div className="trade-scoreboard__avatar trade-scoreboard__avatar--fallback">
      {(name || (align === 'right' ? 'P' : 'Y'))[0]?.toUpperCase()}
    </div>
  );

  const TeamBlock = ({ name, total, partial, avatar, tone = 'default', align = 'left' }) => {
    const scoreClass = tone === 'green'
      ? 'trade-scoreboard__team-total trade-scoreboard__team-total--green'
      : tone === 'red'
        ? 'trade-scoreboard__team-total trade-scoreboard__team-total--red'
        : tone === 'muted'
          ? 'trade-scoreboard__team-total trade-scoreboard__team-total--muted'
          : 'trade-scoreboard__team-total';
    const scoreDisplay = hasItems
      ? (Number.isFinite(total) ? fmtTradeValue(total) : partial?.unvaluedCount > 0 ? `${fmtTradeValue(partial.partialTotal)}+` : '—')
      : '0';

    return (
      <div className={`trade-scoreboard__team trade-scoreboard__team--${align}`}>
        {align === 'left' && <Avatar hash={avatar} name={name} align={align} />}
        {align === 'right' && (
          <div className="trade-scoreboard__score-wrap trade-scoreboard__score-wrap--right">
            <span className={scoreClass}>{scoreDisplay}</span>
            {hasItems && !Number.isFinite(total) && partial?.unvaluedCount > 0 && (
              <span className="trade-scoreboard__team-note">{formatUnvaluedCount(partial.unvaluedCount)}</span>
            )}
          </div>
        )}
        <div className={`trade-scoreboard__team-copy trade-scoreboard__team-copy--${align}`}>
          <span className="trade-scoreboard__team-name" title={name}>{name}</span>
        </div>
        {align === 'left' && (
          <div className="trade-scoreboard__score-wrap trade-scoreboard__score-wrap--left">
            <span className={scoreClass}>{scoreDisplay}</span>
            {hasItems && !Number.isFinite(total) && partial?.unvaluedCount > 0 && (
              <span className="trade-scoreboard__team-note">{formatUnvaluedCount(partial.unvaluedCount)}</span>
            )}
          </div>
        )}
        {align === 'right' && <Avatar hash={avatar} name={name} align={align} />}
      </div>
    );
  };

  const showRail = Boolean(attribution || hasItems);

  return (
    <div className="trade-scoreboard" data-tour="trade-proposal-builder">
      <div className="trade-scoreboard__grid">
        <TeamBlock name={yourName || 'You'} total={yourTotal} partial={yourPartial} avatar={yourAvatar} tone={yourTotalTone} align="left" />

        <div className="trade-scoreboard__meter">
          <svg
            className="trade-scoreboard__svg"
            width="316"
            height="72"
            viewBox="0 0 316 72"
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id={gradId}
                gradientUnits="userSpaceOnUse"
                x1={apexPt.x.toFixed(2)}
                y1={apexPt.y.toFixed(2)}
                x2={ballPt.x.toFixed(2)}
                y2={ballPt.y.toFixed(2)}
              >
                <stop offset="0%" stopColor={activeColor} stopOpacity="0.18" />
                <stop offset="100%" stopColor={activeColor} stopOpacity="1" />
              </linearGradient>
            </defs>

            {/* 50-yard midfield horizon baseline */}
            <line
              x1="28"
              y1={baseY}
              x2="288"
              y2={baseY}
              className="trade-scoreboard__horizon-line"
            />
            {horizonTicks.map((i) => {
              const x = cx + i * 24;
              const isMid = i === 0;
              return (
                <line
                  key={i}
                  x1={x}
                  y1={isMid ? baseY - 6 : baseY - 3.5}
                  x2={x}
                  y2={isMid ? baseY + 3 : baseY}
                  className={isMid ? 'trade-scoreboard__horizon-mid' : 'trade-scoreboard__horizon-tick'}
                />
              );
            })}
            <text x={cx} y={baseY + 12} textAnchor="middle" className="trade-scoreboard__horizon-label">
              50
            </text>

            {/* Dashed pass-flight trajectory arc */}
            <path
              d={describeArc(cx, cy, r, -46, 46)}
              fill="none"
              className="trade-scoreboard__arc-track"
            />
            {endNodes.map((node) => (
              <circle
                key={node.deg}
                cx={node.x.toFixed(2)}
                cy={node.y.toFixed(2)}
                r="3"
                className="trade-scoreboard__arc-node"
              />
            ))}

            {/* Midfield Fair Zone band */}
            <path
              d={describeArc(cx, cy, r, -8, 8)}
              fill="none"
              className="trade-scoreboard__fair-zone"
            />

            {/* Yardage hash ticks along arc */}
            {arcTicks.map((tick) => (
              <line
                key={tick.deg}
                x1={tick.p1.x.toFixed(2)}
                y1={tick.p1.y.toFixed(2)}
                x2={tick.p2.x.toFixed(2)}
                y2={tick.p2.y.toFixed(2)}
                className={tick.isZero ? 'trade-scoreboard__arc-zero' : 'trade-scoreboard__arc-tick'}
              />
            ))}

            {/* Gradient flight trail from apex to football */}
            {hasTrail && (
              <path
                d={describeArc(cx, cy, r, 0, angleDeg)}
                fill="none"
                stroke={`url(#${gradId})`}
                strokeWidth="5"
                strokeLinecap="round"
              />
            )}

            {/* Rotated geometric football marker */}
            <g
              className="trade-scoreboard__football"
              style={{ transform: `translate(${ballPt.x.toFixed(2)}px, ${ballPt.y.toFixed(2)}px) rotate(${angleDeg.toFixed(1)}deg)` }}
            >
              <path d="M -13 0 Q 0 -9.5 13 0 Q 0 9.5 -13 0 Z" fill="var(--color-bg)" />
              <path d="M -10.5 0 Q 0 -7 10.5 0 Q 0 7 -10.5 0 Z" fill={activeColor} />
              <line x1="-3.6" y1="0" x2="3.6" y2="0" stroke="var(--color-bg)" strokeWidth="1.35" strokeLinecap="round" />
              <line x1="-2.2" y1="-1.7" x2="-2.2" y2="1.7" stroke="var(--color-bg)" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="0" y1="-1.7" x2="0" y2="1.7" stroke="var(--color-bg)" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="2.2" y1="-1.7" x2="2.2" y2="1.7" stroke="var(--color-bg)" strokeWidth="1.2" strokeLinecap="round" />
            </g>
          </svg>

          <div className="trade-scoreboard__verdict">
            <div className="trade-scoreboard__verdict-title" style={{ color: verdictColor }}>
              {verdictText}
            </div>
            <div className="trade-scoreboard__verdict-detail">
              {detailText}
            </div>
          </div>
        </div>

        <TeamBlock name={partnerName || 'Select Partner'} total={theirTotal} partial={theirPartial} avatar={partnerAvatar} tone={theirTotalTone} align="right" />
      </div>
      {hasItems && !valuesUnavailable && (v === 'favors_you' || v === 'favors_them') && (
        <div
          style={{
            padding: '0 22px 10px',
            textAlign: 'center',
            fontSize: 'var(--type-label)',
            color: 'var(--color-label-tertiary)',
            lineHeight: 1.35,
          }}
        >
          Scores reflect objective value — an uneven deal can still make sense if it's a net improvement for both teams.
        </div>
      )}

      {showRail && (
        <div className="trade-scoreboard__rail">
          <div className="trade-scoreboard__attribution">
            {attribution || null}
          </div>
          {hasItems && (
            <div className="trade-scoreboard__actions">
              <button type="button" onClick={onClear} className="trade-scoreboard__clear gs-focusable">
                Clear
              </button>
              {partnerName && onShareTrade && (
                <button type="button" onClick={onShareTrade} className="trade-scoreboard__send gs-focusable">
                  Send in GridShift
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── TradePlate ─────────────────────────────────────────────────────────────────
function TradePlate({ side, items, rosterSpotBonus = 0, rosterSpotCount = 0, leagueSize = null, onRemovePlayer, onRemovePick, onAddPlayer, onAddPick, onOpenPlayer, shelfDragRef, onDropFromShelf }) {
  const { darkMode } = useTheme();
  // null | 'valid' | 'invalid'
  const [dragState, setDragState] = useState(null);
  const isYours = side === 'yours';
  const df = "var(--font-display, 'Barlow Condensed', sans-serif)";

  const dragBg = dragState === 'valid'
    ? 'color-mix(in srgb, var(--color-accent-green) 8%, transparent)'
    : dragState === 'invalid'
      ? 'color-mix(in srgb, var(--color-accent-red) 8%, transparent)'
      : undefined;
  const dragOutline = dragState === 'valid'
    ? '2px solid var(--color-accent-green)'
    : dragState === 'invalid'
      ? '2px solid var(--color-accent-red)'
      : undefined;

  return (
    <div
      className="trade-plate flex flex-col gap-2"
      data-testid={`trade-plate-${side}`}
      onDragOver={e => {
        e.preventDefault();
        const drag = shelfDragRef?.current;
        if (!drag) return;
        setDragState(drag.shelfTab === side ? 'valid' : 'invalid');
      }}
      onDragLeave={() => setDragState(null)}
      onDrop={e => {
        e.preventDefault();
        setDragState(null);
        const drag = shelfDragRef?.current;
        if (!drag) return;
        if (drag.shelfTab !== side) {
          // Wrong side — reject silently
          shelfDragRef.current = null;
          return;
        }
        onDropFromShelf?.(drag);
        shelfDragRef.current = null;
      }}
      style={{
        padding: '12px 14px 14px',
        borderTop: '1px solid var(--color-separator)',
        borderRight: isYours ? '1px solid var(--color-separator)' : undefined,
        background: dragBg,
        minHeight: 120,
        minWidth: 0,
        overflow: 'hidden',
        transition: 'background 100ms, outline 100ms',
        outline: dragOutline,
        outlineOffset: -2,
      }}
    >
      {items.map((item) => (
        <TradeSideAssetRow key={item.id} item={item} darkMode={darkMode} onOpenPlayer={onOpenPlayer} onRemove={() => item.type === 'player' ? onRemovePlayer(item.id) : onRemovePick(item.id)} />
      ))}
      {rosterSpotBonus > 0 && rosterSpotCount > 0 && (
        <div
          data-testid={`trade-open-roster-spot-${side}`}
          className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5"
          style={{
            border: '1px dashed var(--color-separator)',
            background: 'var(--color-fill)',
            color: 'var(--color-label-secondary)',
          }}
        >
          <div className="min-w-0">
            <div style={{ fontSize: 'var(--type-meta)', fontWeight: 700, color: 'var(--color-label)', lineHeight: 1.2 }}>
              {rosterSpotCount === 1 ? 'Open Roster Spot' : `${rosterSpotCount} Open Roster Spots`}
            </div>
            <div style={{ fontSize: 'var(--type-label)', fontWeight: 600, color: 'var(--color-label-tertiary)', marginTop: 2 }}>
              {leagueSize ? `${leagueSize}-team waiver wire adjustment` : 'League waiver wire adjustment'}
            </div>
          </div>
          <span
            style={{
              fontFamily: df,
              fontSize: 'var(--type-heading-sm)',
              fontWeight: 800,
              color: 'var(--color-label)',
              fontVariantNumeric: 'tabular-nums',
              flexShrink: 0,
            }}
          >
            +{rosterSpotBonus}
          </span>
        </div>
      )}
      {items.length === 0 && (
        <div
          className="hidden lg:flex flex-1 min-h-[92px] items-center justify-center text-center rounded-lg"
          style={{
            border: '1px dashed var(--color-separator)',
            color: dragState === 'valid' ? 'var(--color-accent-green)' : 'var(--color-label-quaternary)',
            background: dragState === 'valid' ? 'color-mix(in srgb, var(--color-accent-green) 6%, transparent)' : 'transparent',
            fontFamily: df,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            fontSize: 'var(--type-label)',
            fontWeight: 700,
          }}
        >
          <span>
            {dragState === 'valid'
              ? 'Drop here to add'
              : dragState === 'invalid'
                ? 'Wrong side'
                : 'Drop here from shelf'}
            {!dragState && (
              <span style={{ display: 'block', marginTop: 4, fontFamily: "'Figtree', sans-serif", fontSize: 'var(--type-label)', fontWeight: 500, letterSpacing: 0, textTransform: 'none', color: 'var(--color-label-quaternary)' }}>
                {onAddPick ? 'or use + Player / + Pick' : 'or use + Player'}
              </span>
            )}
          </span>
        </div>
      )}
      <div className="flex gap-1.5" style={{ marginTop: items.length ? 4 : 0 }}>
        <button
          type="button"
          onClick={onAddPlayer}
          disabled={!onAddPlayer}
          className="flex-1 py-2.5 rounded-lg font-medium"
          data-testid={`trade-plate-${side}-add-player`}
          style={{
            fontSize: 'var(--type-meta)',
            border: '1px dashed var(--color-separator)',
            color: 'var(--color-label-tertiary)',
            background: 'transparent',
            cursor: onAddPlayer ? 'pointer' : 'not-allowed',
            opacity: onAddPlayer ? 1 : 0.4,
          }}
        >
          + Player
        </button>
        {onAddPick && (
          <button onClick={onAddPick} className="flex-1 py-2.5 rounded-lg font-medium"
            data-testid={`trade-plate-${side}-add-pick`}
            style={{ fontSize: 'var(--type-meta)', border: '1px dashed var(--color-separator)', color: 'var(--color-label-tertiary)', background: 'transparent', cursor: 'pointer' }}>
            + Pick
          </button>
        )}
      </div>
    </div>
  );
}

// ── Shelf helpers ──────────────────────────────────────────────────────────────
const SHELF_POSITIONS = ['ALL', 'QB', 'RB', 'WR', 'TE', 'K', 'IDP'];
const IDP_POSITIONS = new Set(['DE', 'DT', 'DL', 'LB', 'ILB', 'OLB', 'CB', 'S', 'SS', 'FS', 'DB', 'EDG', 'EDGE']);
function matchesShelfFilter(pos, posFilter) {
  if (posFilter === 'ALL') return true;
  if (posFilter === 'IDP') return IDP_POSITIONS.has(pos);
  return pos === posFilter;
}

function shelfPlayerName(player) {
  return player?.full_name
    || [player?.first_name, player?.last_name].filter(Boolean).join(' ')
    || 'Player';
}

function getShelfPickValues(picks, {
  rosters,
  ktcPlayers,
  leagueType,
  pickValueMap,
  currentSeason,
  league,
  drafts,
}) {
  return new Map(
    (picks ?? []).map((pick) => [
      pick.key,
      valueDraftPick(pick, {
        rosters,
        ktcPlayers,
        leagueType,
        pickValueMap,
        currentSeason,
        league,
        drafts,
      }).val,
    ]),
  );
}

// ── RosterShelf ────────────────────────────────────────────────────────────────
function RosterShelf({
  myPlayers, partnerPlayers, yourTradePlayers, theirTradePlayers,
  sleeperPlayers, playerTradeValueMap, myName, partnerName, hasPartner,
  onAddToYours, onAddToTheirs,
  rosterPicks, slots, myRosterId, partnerRosterId: shelfPartnerRosterId,
  yourTradePicks, theirTradePicks, onAddPickToYours, onAddPickToTheirs,
  shelfDragRef, partnerRosters, onPartnerChange,
  rosters, ktcPlayers, leagueType, pickValueMap, currentSeason, league, drafts,
}) {
  const [activeTab, setActiveTab] = useState('yours');
  const [posFilter, setPosFilter] = useState('ALL');
  const [showPicks, setShowPicks] = useState(false);
  const visibleTab = hasPartner ? activeTab : 'yours';
  const roster = visibleTab === 'yours' ? myPlayers : partnerPlayers;
  const inTradePlayers = visibleTab === 'yours' ? yourTradePlayers : theirTradePlayers;
  const inTradePickKeys = new Set(
    (visibleTab === 'yours' ? yourTradePicks : theirTradePicks).map(p => p.key)
  );

  const filteredPlayers = (roster ?? [])
    .filter(id => {
      const p = sleeperPlayers?.[id];
      return p && matchesShelfFilter(p.position, posFilter);
    })
    .sort((a, b) => (playerTradeValueMap?.get(b) ?? 0) - (playerTradeValueMap?.get(a) ?? 0));

  const rosterId = visibleTab === 'yours' ? myRosterId : shelfPartnerRosterId;
  const shelfPicks = useMemo(() => {
    if (!rosterPicks || !slots || !rosterId) return [];
    return getPicksForRoster(rosterId, rosterPicks, slots) ?? [];
  }, [rosterPicks, slots, rosterId]);
  const shelfPickValues = useMemo(() => getShelfPickValues(shelfPicks, {
    rosters,
    ktcPlayers,
    leagueType,
    pickValueMap,
    currentSeason,
    league,
    drafts,
  }), [shelfPicks, rosters, ktcPlayers, leagueType, pickValueMap, currentSeason, league, drafts]);

  const handleDragStart = (type, id, pickData) => {
    if (shelfDragRef) shelfDragRef.current = { type, id, shelfTab: visibleTab, pickData };
  };

  const tabButtonStyle = isActive => ({
    flex: 1,
    padding: '9px 4px',
    background: 'transparent',
    border: 0,
    borderBottom: `2.5px solid ${isActive ? 'var(--color-signature)' : 'transparent'}`,
    fontFamily: "'Figtree', sans-serif",
    fontWeight: 600,
    fontSize: 'var(--type-label)',
    letterSpacing: 0,
    color: isActive ? 'var(--color-label)' : 'var(--color-label-secondary)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });

  return (
    <div data-testid="trade-roster-shelf-desktop" style={{ width: 'clamp(300px, 24vw, 340px)', height: '100vh', flexShrink: 0, borderRight: '1px solid var(--color-separator)', background: 'var(--color-bg-secondary)', display: 'flex', flexDirection: 'column', position: 'sticky', top: 0, alignSelf: 'flex-start', overflow: 'hidden' }}>
      <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--color-separator)', background: 'var(--color-bg-secondary)', flexShrink: 0 }}>
        <PartnerSelector partnerRosters={partnerRosters} value={shelfPartnerRosterId} onChange={onPartnerChange} label={partnerName || 'Select manager'} buttonStyle={{ minHeight: 34, padding: '6px 9px', border: '1px solid var(--color-separator)', borderRadius: 7, background: 'var(--color-bg)', color: 'var(--color-label-secondary)', fontSize: 'var(--type-label)', fontWeight: 600, textAlign: 'left' }} />
      </div>
      {/* Roster toggle */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--color-separator)', background: 'var(--color-bg-secondary)', flexShrink: 0 }}>
        <button onClick={() => setActiveTab('yours')}
          data-testid="trade-shelf-tab-yours"
          style={{ ...tabButtonStyle(visibleTab === 'yours'), cursor: 'pointer' }}>
          {myName || 'YOU'}
        </button>
        <button
          onClick={() => hasPartner && setActiveTab('theirs')}
          data-testid="trade-shelf-tab-theirs"
          disabled={!hasPartner}
          style={{ ...tabButtonStyle(visibleTab === 'theirs'), cursor: hasPartner ? 'pointer' : 'not-allowed', opacity: hasPartner ? 1 : 0.45 }}
        >
          {partnerName ? partnerName + "'s Roster" : "Trade Partner's Roster"}
        </button>
      </div>
      {/* Filter chips */}
      <div style={{ padding: '7px 10px', background: 'var(--color-bg-secondary)', borderBottom: '1px solid var(--color-separator)', flexShrink: 0 }}>
        <CompanionSelectorRail ariaLabel="Trade shelf filters">
          {SHELF_POSITIONS.map(pos => (
            <CompanionSelectorButton key={pos} size="xs" active={!showPicks && posFilter === pos} onClick={() => { setShowPicks(false); setPosFilter(pos); }}>
              {pos}
            </CompanionSelectorButton>
          ))}
          <CompanionSelectorButton size="xs" active={showPicks} onClick={() => setShowPicks(true)} data-testid="trade-shelf-filter-picks">
            PICKS
          </CompanionSelectorButton>
        </CompanionSelectorRail>
      </div>
      {/* List */}
      <div style={{ flex: 1, minHeight: 0, padding: '4px 8px 8px', display: 'flex', flexDirection: 'column', gap: 3, overflowY: 'auto' }}>
        {showPicks ? (
          shelfPicks.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '14px 0', fontSize: 'var(--type-label)', color: 'var(--color-label-quaternary)' }}>
              {!hasPartner && visibleTab === 'theirs' ? 'Select a partner first' : 'No picks'}
            </div>
          ) : shelfPicks.map(pick => {
            const inTrade = inTradePickKeys.has(pick.key);
            const label = getDraftPickLabel(pick);
            return (
              <button key={pick.key}
                data-testid={`trade-shelf-${visibleTab}-pick-${pick.key}`}
                draggable={!inTrade}
                onDragStart={() => handleDragStart('pick', pick.key, pick)}
                onClick={() => !inTrade && (visibleTab === 'yours' ? onAddPickToYours(pick) : onAddPickToTheirs(pick))}
                disabled={inTrade}
                className="group"
                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 7px', borderRadius: 7, border: inTrade ? '1px dashed var(--color-separator)' : '1px solid var(--color-separator)', background: 'var(--color-bg)', opacity: inTrade ? 0.35 : 1, cursor: inTrade ? 'default' : 'grab', textAlign: 'left', width: '100%' }}>
                <span style={{ fontSize: 'var(--type-label)', fontWeight: 700, padding: '1px 6px', borderRadius: 3, background: 'color-mix(in srgb, var(--color-signature) 12%, transparent)', color: 'var(--color-signature)', flexShrink: 0, letterSpacing: '0.04em' }}>PICK</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--type-label)', fontWeight: 600, color: 'var(--color-label)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
                <span style={{ fontSize: 'var(--type-label)', fontWeight: 700, color: shelfPickValues.get(pick.key) != null ? 'var(--color-label-secondary)' : 'var(--color-label-quaternary)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{fmtTradeValue(shelfPickValues.get(pick.key))}</span>
                {!inTrade && (
                  <span style={{ fontSize: 'var(--type-micro)', fontWeight: 800, letterSpacing: '0.08em', color: 'var(--color-signature)', flexShrink: 0 }}>ADD</span>
                )}
                {inTrade && (
                  <span className="hidden lg:inline-flex" style={{ fontSize: 'var(--type-micro)', fontWeight: 800, letterSpacing: '0.08em', color: 'var(--color-label-quaternary)', flexShrink: 0 }}>ADDED</span>
                )}
              </button>
            );
          })
        ) : filteredPlayers.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '14px 0', fontSize: 'var(--type-label)', color: 'var(--color-label-quaternary)' }}>
            {!hasPartner && visibleTab === 'theirs' ? 'Select a partner first' : 'No players'}
          </div>
        ) : filteredPlayers.map(id => {
          const p = sleeperPlayers?.[id];
          if (!p) return null;
          const val = playerTradeValueMap?.get(id);
          const isInTrade = inTradePlayers.includes(id);
          const pos = p.position;
          const posColor = POSITION_COLORS[pos];
          return (
            <button key={id}
              data-testid={`trade-shelf-${visibleTab}-player-${id}`}
              draggable={!isInTrade}
              onDragStart={() => handleDragStart('player', id, null)}
              onClick={() => !isInTrade && (visibleTab === 'yours' ? onAddToYours(id) : onAddToTheirs(id))}
              disabled={isInTrade}
              className="group"
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 7px', borderRadius: 7, border: isInTrade ? '1px dashed var(--color-separator)' : '1px solid var(--color-separator)', background: 'var(--color-bg)', opacity: isInTrade ? 0.35 : 1, cursor: isInTrade ? 'default' : 'grab', textAlign: 'left', width: '100%' }}>
              <span style={{ fontSize: 'var(--type-label)', fontWeight: 700, padding: '1px 6px', borderRadius: 3, background: posColor ? `${posColor}22` : 'var(--color-fill)', color: posColor ?? 'var(--color-label-tertiary)', flexShrink: 0, letterSpacing: '0.04em' }}>{pos}</span>
              <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--type-label)', fontWeight: 600, color: 'var(--color-label)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {shelfPlayerName(p)}
              </span>
              {val != null && (
                <span style={{ fontSize: 'var(--type-label)', fontWeight: 700, color: 'var(--color-label-secondary)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{fmtTradeValue(val)}</span>
              )}
              {!isInTrade && (
                <span style={{ fontSize: 'var(--type-micro)', fontWeight: 800, letterSpacing: '0.08em', color: 'var(--color-signature)', flexShrink: 0 }}>ADD</span>
              )}
              {isInTrade && (
                <span className="hidden lg:inline-flex" style={{ fontSize: 'var(--type-micro)', fontWeight: 800, letterSpacing: '0.08em', color: 'var(--color-label-quaternary)', flexShrink: 0 }}>ADDED</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── MobileRosterShelf ──────────────────────────────────────────────────────────
function MobileRosterShelf({
  myPlayers, partnerPlayers, yourTradePlayers, theirTradePlayers,
  sleeperPlayers, playerTradeValueMap, myName, partnerName, hasPartner,
  onAddToYours, onAddToTheirs,
  rosterPicks, slots, myRosterId, partnerRosterId: shelfPartnerRosterId,
  yourTradePicks, theirTradePicks, onAddPickToYours, onAddPickToTheirs,
  partnerRosters, onPartnerChange,
  rosters, ktcPlayers, leagueType, pickValueMap, currentSeason, league, drafts,
}) {
  const [activeTab, setActiveTab] = useState('yours');
  const [posFilter, setPosFilter] = useState('ALL');
  const [showPicks, setShowPicks] = useState(false);
  const visibleTab = hasPartner ? activeTab : 'yours';
  const roster = visibleTab === 'yours' ? myPlayers : partnerPlayers;
  const inTradePlayers = visibleTab === 'yours' ? yourTradePlayers : theirTradePlayers;
  const inTradePickKeys = new Set(
    (visibleTab === 'yours' ? yourTradePicks : theirTradePicks).map(p => p.key)
  );

  const filteredPlayers = (roster ?? [])
    .filter(id => {
      const p = sleeperPlayers?.[id];
      return p && matchesShelfFilter(p.position, posFilter);
    })
    .sort((a, b) => (playerTradeValueMap?.get(b) ?? 0) - (playerTradeValueMap?.get(a) ?? 0));

  const rosterId = visibleTab === 'yours' ? myRosterId : shelfPartnerRosterId;
  const shelfPicks = useMemo(() => {
    if (!rosterPicks || !slots || !rosterId) return [];
    return getPicksForRoster(rosterId, rosterPicks, slots) ?? [];
  }, [rosterPicks, slots, rosterId]);
  const shelfPickValues = useMemo(() => getShelfPickValues(shelfPicks, {
    rosters,
    ktcPlayers,
    leagueType,
    pickValueMap,
    currentSeason,
    league,
    drafts,
  }), [shelfPicks, rosters, ktcPlayers, leagueType, pickValueMap, currentSeason, league, drafts]);

  const tabButtonStyle = isActive => ({
    flex: 1,
    padding: '7px 10px',
    borderRadius: 10,
    background: isActive ? 'var(--color-signature)' : 'var(--color-fill)',
    color: isActive ? 'var(--color-signature-fg)' : 'var(--color-label-tertiary)',
    border: '1px solid var(--color-separator)',
    fontFamily: "'Figtree', sans-serif",
    fontWeight: 600,
    fontSize: 'var(--type-label)',
    letterSpacing: 0,
    textTransform: 'none',
    minHeight: 36,
  });

  return (
    <div data-testid="trade-roster-shelf-mobile" style={{ borderTop: '1.5px solid var(--color-separator)', background: 'var(--color-bg-secondary)', marginTop: 8 }}>
      <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--color-separator)' }}>
        <PartnerSelector partnerRosters={partnerRosters} value={shelfPartnerRosterId} onChange={onPartnerChange} label={partnerName || 'Select manager'} buttonStyle={{ minHeight: 40, padding: '8px 10px', border: '1px solid var(--color-separator)', borderRadius: 10, background: 'var(--color-bg)', color: 'var(--color-label-secondary)', fontSize: 'var(--type-meta)', fontWeight: 600, textAlign: 'left' }} />
      </div>
      {/* Roster toggle */}
      <div style={{ padding: '0 14px 8px', display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--color-separator)' }}>
        <button onClick={() => setActiveTab('yours')}
          data-testid="trade-shelf-tab-yours"
          style={{ ...tabButtonStyle(visibleTab === 'yours'), cursor: 'pointer' }}>
          {myName || 'YOU'}
        </button>
        <button
          onClick={() => hasPartner && setActiveTab('theirs')}
          data-testid="trade-shelf-tab-theirs"
          disabled={!hasPartner}
          style={{ ...tabButtonStyle(visibleTab === 'theirs'), cursor: hasPartner ? 'pointer' : 'not-allowed', opacity: hasPartner ? 1 : 0.45 }}
        >
          {partnerName ? partnerName + "'s Roster" : "Trade Partner's Roster"}
        </button>
      </div>
      {/* Filter chips */}
      <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--color-separator)' }}>
        <CompanionSelectorRail ariaLabel="Trade shelf filters" wrapOnDesktop={false}>
          {SHELF_POSITIONS.map(pos => (
            <CompanionSelectorButton key={pos} size="sm" active={!showPicks && posFilter === pos} onClick={() => { setShowPicks(false); setPosFilter(pos); }}>
              {pos}
            </CompanionSelectorButton>
          ))}
          <CompanionSelectorButton size="sm" active={showPicks} onClick={() => setShowPicks(true)} data-testid="trade-shelf-filter-picks">
            PICKS
          </CompanionSelectorButton>
        </CompanionSelectorRail>
      </div>
      {/* Vertical player/pick list */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '6px 14px 12px', maxHeight: 280, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
        {showPicks ? (
          shelfPicks.length === 0 ? (
            <div style={{ padding: '14px 0', fontSize: 'var(--type-meta)', color: 'var(--color-label-quaternary)', textAlign: 'center' }}>
              {!hasPartner && visibleTab === 'theirs' ? 'Select a partner first' : 'No picks'}
            </div>
          ) : shelfPicks.map(pick => {
            const inTrade = inTradePickKeys.has(pick.key);
            const label = getDraftPickLabel(pick);
            return (
              <button key={pick.key}
                data-testid={`trade-shelf-${visibleTab}-pick-${pick.key}`}
                onClick={() => !inTrade && (visibleTab === 'yours' ? onAddPickToYours(pick) : onAddPickToTheirs(pick))}
                disabled={inTrade}
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 10px', borderRadius: 10, border: inTrade ? '1px dashed var(--color-separator)' : '1px solid var(--color-separator)', background: 'var(--color-bg)', opacity: inTrade ? 0.4 : 1, cursor: inTrade ? 'default' : 'pointer', textAlign: 'left', width: '100%', minHeight: 44 }}>
                <span style={{ fontSize: 'var(--type-label)', fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: 'color-mix(in srgb, var(--color-signature) 12%, transparent)', color: 'var(--color-signature)', flexShrink: 0, fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: '0.06em' }}>PICK</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--type-meta)', fontWeight: 600, color: 'var(--color-label)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
                <span style={{ fontSize: 'var(--type-label)', fontWeight: 700, color: shelfPickValues.get(pick.key) != null ? 'var(--color-label-secondary)' : 'var(--color-label-quaternary)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{fmtTradeValue(shelfPickValues.get(pick.key))}</span>
                {!inTrade && (
                  <span style={{ fontSize: 'var(--type-micro)', fontWeight: 800, letterSpacing: '0.08em', color: 'var(--color-signature)', flexShrink: 0 }}>ADD</span>
                )}
                {inTrade && (
                  <span style={{ fontSize: 'var(--type-micro)', fontWeight: 800, letterSpacing: '0.08em', color: 'var(--color-label-quaternary)', flexShrink: 0 }}>ADDED</span>
                )}
              </button>
            );
          })
        ) : filteredPlayers.length === 0 ? (
          <div style={{ padding: '14px 0', fontSize: 'var(--type-meta)', color: 'var(--color-label-quaternary)', textAlign: 'center' }}>
            {!hasPartner && visibleTab === 'theirs' ? 'Select a partner first' : 'No players'}
          </div>
        ) : filteredPlayers.map(id => {
          const p = sleeperPlayers?.[id];
          if (!p) return null;
          const val = playerTradeValueMap?.get(id);
          const isInTrade = inTradePlayers.includes(id);
          const pos = p.position;
          const posColor = POSITION_COLORS[pos];
          return (
            <button key={id}
              data-testid={`trade-shelf-${visibleTab}-player-${id}`}
              onClick={() => !isInTrade && (visibleTab === 'yours' ? onAddToYours(id) : onAddToTheirs(id))}
              disabled={isInTrade}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 10px', borderRadius: 10, border: isInTrade ? '1px dashed var(--color-separator)' : '1px solid var(--color-separator)', background: 'var(--color-bg)', opacity: isInTrade ? 0.4 : 1, cursor: isInTrade ? 'default' : 'pointer', textAlign: 'left', width: '100%', minHeight: 44 }}>
              <span style={{ fontSize: 'var(--type-label)', fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: posColor ? `${posColor}22` : 'var(--color-fill)', color: posColor ?? 'var(--color-label-tertiary)', flexShrink: 0, fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: '0.06em' }}>{pos}</span>
              <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--type-meta)', fontWeight: 600, color: 'var(--color-label)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {shelfPlayerName(p)}
              </span>
              <span style={{ fontSize: 'var(--type-label)', fontWeight: 700, color: val != null ? 'var(--color-label-secondary)' : 'var(--color-label-quaternary)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{fmtTradeValue(val)}</span>
              {!isInTrade && (
                <span style={{ fontSize: 'var(--type-micro)', fontWeight: 800, letterSpacing: '0.08em', color: 'var(--color-signature)', flexShrink: 0 }}>ADD</span>
              )}
              {isInTrade && (
                <span style={{ fontSize: 'var(--type-micro)', fontWeight: 800, letterSpacing: '0.08em', color: 'var(--color-label-quaternary)', flexShrink: 0 }}>ADDED</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}


export default function TradeProposalBuilder({
  addPlayer,
  partnerRosterId,
  addPick,
  myRosterData,
  rosterById,
  yourPlayers,
  theirPlayers,
  sleeperPlayers,
  playerTradeValueMap,
  getUserDisplayName,
  ownerNameByRosterId,
  rosterPicks,
  slots,
  yourPicks,
  theirPicks,
  league,
  rosters,
  ktcPlayers,
  leagueType,
  pickValueMap,
  currentSeason,
  drafts,
  leagueUserById,
  partnerRosters,
  switchPartnerTradeContext,
  shelfDragRef,
  hasItems,
  verdict,
  handleSuggest,
  suggestions,
  applySuggestion,
  yourSide,
  theirSide,
  removePlayer,
  removePick,
  setPickerOpen,
  openStatsModalForPlayer,
  clearTrade,
  attribution,
  onShareTrade,
}) {
            const handleShelfDrop = drag => {
              if (!drag) return;
              if (drag.type === 'player') {
                if (drag.shelfTab === 'yours') addPlayer('yours', drag.id);
                else if (partnerRosterId) addPlayer('theirs', { id: drag.id, rosterId: partnerRosterId });
              } else if (drag.type === 'pick' && drag.pickData) {
                if (drag.shelfTab === 'yours') addPick('yours', drag.pickData);
                else addPick('theirs', drag.pickData);
              }
            };
            const sharedShelfProps = {
              myPlayers: myRosterData?.players ?? [],
              partnerPlayers: partnerRosterId ? (rosterById.get(partnerRosterId)?.players ?? []) : [],
              yourTradePlayers: yourPlayers,
              theirTradePlayers: theirPlayers,
              sleeperPlayers,
              playerTradeValueMap,
              myName: getUserDisplayName(myRosterData?.owner_id ?? ''),
              partnerName: partnerRosterId ? (ownerNameByRosterId.get(partnerRosterId) ?? 'Select Partner') : 'Select Partner',
              hasPartner: !!partnerRosterId,
              onAddToYours: id => addPlayer('yours', id),
              onAddToTheirs: id => partnerRosterId ? addPlayer('theirs', { id, rosterId: partnerRosterId }) : null,
              rosterPicks,
              slots,
              rosters,
              ktcPlayers,
              leagueType,
              pickValueMap,
              currentSeason,
              league,
              drafts,
              myRosterId: myRosterData?.roster_id,
              partnerRosterId,
              yourTradePicks: yourPicks,
              theirTradePicks: theirPicks,
              onAddPickToYours: pick => addPick('yours', pick),
              onAddPickToTheirs: pick => addPick('theirs', pick),
              myAvatar: leagueUserById.get(myRosterData?.owner_id ?? '')?.avatar ?? null,
              partnerAvatar: partnerRosterId
                ? (leagueUserById.get(rosterById.get(partnerRosterId)?.owner_id ?? '')?.avatar ?? null)
                : null,
              partnerRosters,
              onPartnerChange: id => {
                if (!id) { switchPartnerTradeContext(null); return; }
                if (id !== partnerRosterId) switchPartnerTradeContext(id);
              },
            };
            const sharedPlateProps = { shelfDragRef, onDropFromShelf: handleShelfDrop };
            const hasCompleteTrade = yourSide.items.length > 0 && theirSide.items.length > 0;
            const colorCommentary = hasCompleteTrade
              ? getColorCommentary(verdict.verdict, verdict.gap, ownerNameByRosterId.get(partnerRosterId) ?? null)
              : null;
            const SUGGEST_ACTION_META = {
              add:    { label: 'ADD',    bg: 'color-mix(in srgb, var(--color-accent-green) 14%, transparent)', color: 'var(--color-accent-green)' },
              remove: { label: 'REMOVE', bg: '#f59e0b22', color: '#f59e0b' },
              swap:   { label: 'SWAP',   bg: 'rgba(90,173,255,0.13)', color: '#5AADFF' },
            };
            const suggestBlock = (
              <>
                {hasItems && verdict.verdict !== 'fair' && verdict.gap > 0 && (
                  <div style={{ borderTop: '1px solid var(--color-separator)', padding: '10px 14px', display: 'flex', justifyContent: 'center' }}>
                    <button
                      onClick={handleSuggest}
                      className="py-2 px-4 font-semibold"
                      style={{ fontSize: 'var(--type-meta)', borderRadius: 8, background: 'var(--color-signature)', color: 'var(--color-signature-fg)', border: 0, cursor: 'pointer', whiteSpace: 'nowrap' }}
                    >
                      Suggest Adjustment
                    </button>
                  </div>
                )}
                {suggestions && suggestions.options.length > 0 && (
                  <div style={{ borderTop: '1px solid var(--color-separator)', padding: '10px 14px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <span style={{ fontFamily: "var(--font-display,'Barlow Condensed',sans-serif)", fontWeight: 700, fontSize: 'var(--type-label)', letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--color-label-quaternary)' }}>SUGGESTIONS</span>
                    {suggestions.options.map((opt, i) => {
                      const absRemaining = Math.abs(opt.newGap);
                      const isNearEven = absRemaining < verdict.gap * 0.05;
                      const currentSurplusSide = opt.newGap > 0
                        ? (suggestions.deficitSide === 'yours' ? 'theirs' : 'yours')
                        : suggestions.deficitSide;
                      const favoredLabel = currentSurplusSide === 'theirs' ? 'You' : 'Them';
                      const remainingLabel = isNearEven ? 'Near-even trade' : `Favors ${favoredLabel} · ${fmtTradeValue(absRemaining)}`;
                      const smeta = SUGGEST_ACTION_META[opt.action] ?? SUGGEST_ACTION_META.add;
                      let descLine;
                      if (opt.action === 'add') descLine = `Add to ${opt.side === 'yours' ? 'Your' : 'Their'} Side: ${opt.items.map(it => it.label).join(' + ')}`;
                      else if (opt.action === 'remove') descLine = `Remove from ${opt.side === 'yours' ? 'Your' : 'Their'} Side: ${opt.items[0]?.label}`;
                      else descLine = `${opt.side === 'yours' ? 'Your' : 'Their'} Side: ${opt.remove?.label} → ${opt.add?.label}`;
                      return (
                        <div key={i} className="rounded-lg px-3 py-2.5 flex items-center justify-between gap-2" style={{ background: 'var(--color-fill)' }}>
                          <div className="flex-1 min-w-0 flex flex-col gap-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold px-1.5 py-0.5 rounded tracking-widest shrink-0" style={{ fontSize: 'var(--type-label)', background: smeta.bg, color: smeta.color }}>{smeta.label}</span>
                              <span className="font-medium truncate" style={{ fontSize: 'var(--type-meta)', color: 'var(--color-label)' }}>{descLine}</span>
                            </div>
                            <span className="tabular-nums" style={{ fontSize: 'var(--type-label)', color: 'var(--color-label-quaternary)' }}>{remainingLabel}</span>
                          </div>
                          <button onClick={() => applySuggestion(opt)} className="shrink-0 px-3 py-1.5 rounded-lg font-semibold"
                            style={{ fontSize: 'var(--type-meta)', background: 'var(--color-signature)', color: 'var(--color-signature-fg)' }}>
                            Apply
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
                {suggestions && suggestions.options.length === 0 && (
                  <div style={{ borderTop: '1px solid var(--color-separator)', padding: '10px 14px', fontSize: 'var(--type-label)', textAlign: 'center', color: 'var(--color-label-tertiary)' }}>
                    No combinations found to close the gap.
                  </div>
                )}
              </>
            );
            return (
              <>
                {/* ── Desktop: shelf rail + main column ───────────────── */}
                <div className="hidden lg:flex" style={{ alignItems: 'flex-start' }}>
                  <RosterShelf {...sharedShelfProps} shelfDragRef={shelfDragRef} />
                  <div className="flex-1 min-w-0 flex flex-col">
                    <BroadcastScoreboard
                      yourTotal={yourSide.total}
                      theirTotal={theirSide.total}
                    yourPartial={yourSide}
                      theirPartial={theirSide}
                      yourName={getUserDisplayName(myRosterData?.owner_id ?? '')}
                      yourAvatar={leagueUserById.get(myRosterData?.owner_id ?? '')?.avatar ?? null}
                      partnerName={partnerRosterId ? (ownerNameByRosterId.get(partnerRosterId) ?? null) : null}
                      partnerAvatar={partnerRosterId
                        ? (leagueUserById.get(rosterById.get(partnerRosterId)?.owner_id ?? '')?.avatar ?? null)
                        : null}
                      verdict={verdict}
                      hasItems={hasItems}
                      onClear={clearTrade}
                      onShareTrade={onShareTrade}
                      attribution={attribution}
                    />
                    <>
                        <div className="trade-plates-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
                          <TradePlate
                            side="yours"
                            items={yourSide.items}
                            total={yourSide.total}
                            rosterSpotBonus={yourSide.rosterSpotBonus}
                            rosterSpotCount={yourSide.rosterSpotCount}
                            leagueSize={yourSide.leagueSize}
                            onRemovePlayer={id => removePlayer('yours', id)}
                            onRemovePick={key => removePick('yours', key)}
                            onAddPlayer={() => setPickerOpen({ side: 'yours', type: 'player' })}
                            onAddPick={() => setPickerOpen({ side: 'yours', type: 'pick' })}
                            onOpenPlayer={openStatsModalForPlayer}
                            {...sharedPlateProps}
                          />
                          <TradePlate
                            side="theirs"
                            items={theirSide.items}
                            total={theirSide.total}
                            rosterSpotBonus={theirSide.rosterSpotBonus}
                            rosterSpotCount={theirSide.rosterSpotCount}
                            leagueSize={theirSide.leagueSize}
                            onRemovePlayer={id => removePlayer('theirs', id)}
                            onRemovePick={key => removePick('theirs', key)}
                            onAddPlayer={partnerRosterId ? () => setPickerOpen({ side: 'theirs', type: 'player' }) : null}
                            onAddPick={partnerRosterId ? () => setPickerOpen({ side: 'theirs', type: 'pick' }) : null}
                            onOpenPlayer={openStatsModalForPlayer}
                            {...sharedPlateProps}
                          />
                        </div>
                        {colorCommentary && (
                          <div style={{ borderTop: '1px solid var(--color-separator)', padding: '10px 14px', background: 'var(--color-bg-secondary)', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                            <span style={{ fontFamily: "var(--font-display, 'Barlow Condensed', sans-serif)", fontWeight: 700, fontSize: 'var(--type-label)', letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--color-label-quaternary)', paddingTop: 2, flexShrink: 0 }}>COLOR COMMENTARY</span>
                            <span style={{ fontSize: 'var(--type-body)', lineHeight: 1.4, color: 'var(--color-label)', fontStyle: 'italic' }}>"{colorCommentary}"</span>
                          </div>
                        )}
                        {suggestBlock}
                    </>
                  </div>
                </div>

                {/* ── Mobile: vertical stack ───────────────────────── */}
                <div className="lg:hidden flex flex-col">
                  <BroadcastScoreboard
                    yourTotal={yourSide.total}
                    theirTotal={theirSide.total}
                    yourPartial={yourSide}
                      theirPartial={theirSide}
                    yourName={getUserDisplayName(myRosterData?.owner_id ?? '')}
                    yourAvatar={leagueUserById.get(myRosterData?.owner_id ?? '')?.avatar ?? null}
                    partnerName={partnerRosterId ? (ownerNameByRosterId.get(partnerRosterId) ?? null) : null}
                    partnerAvatar={partnerRosterId
                      ? (leagueUserById.get(rosterById.get(partnerRosterId)?.owner_id ?? '')?.avatar ?? null)
                      : null}
                    verdict={verdict}
                    hasItems={hasItems}
                    onClear={clearTrade}
                    onShareTrade={onShareTrade}
                    attribution={attribution}
                  />
                  <>
                      <TradePlate
                        side="yours"
                        items={yourSide.items}
                        total={yourSide.total}
                        rosterSpotBonus={yourSide.rosterSpotBonus}
                        rosterSpotCount={yourSide.rosterSpotCount}
                        leagueSize={yourSide.leagueSize}
                        onRemovePlayer={id => removePlayer('yours', id)}
                        onRemovePick={key => removePick('yours', key)}
                        onAddPlayer={() => setPickerOpen({ side: 'yours', type: 'player' })}
                        onAddPick={() => setPickerOpen({ side: 'yours', type: 'pick' })}
                        onOpenPlayer={openStatsModalForPlayer}
                        {...sharedPlateProps}
                      />
                      <TradePlate
                        side="theirs"
                        items={theirSide.items}
                        total={theirSide.total}
                        rosterSpotBonus={theirSide.rosterSpotBonus}
                        rosterSpotCount={theirSide.rosterSpotCount}
                        leagueSize={theirSide.leagueSize}
                        onRemovePlayer={id => removePlayer('theirs', id)}
                        onRemovePick={key => removePick('theirs', key)}
                        onAddPlayer={partnerRosterId ? () => setPickerOpen({ side: 'theirs', type: 'player' }) : null}
                        onAddPick={partnerRosterId ? () => setPickerOpen({ side: 'theirs', type: 'pick' }) : null}
                        onOpenPlayer={openStatsModalForPlayer}
                        {...sharedPlateProps}
                      />
                      {colorCommentary && (
                        <div style={{ borderTop: '1px solid var(--color-separator)', padding: '10px 14px', background: 'var(--color-bg-secondary)', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                          <span style={{ fontFamily: "var(--font-display, 'Barlow Condensed', sans-serif)", fontWeight: 700, fontSize: 'var(--type-micro)', letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--color-label-quaternary)', paddingTop: 2, flexShrink: 0 }}>COLOR COMMENTARY</span>
                          <span style={{ fontSize: 'var(--type-meta)', lineHeight: 1.4, color: 'var(--color-label)', fontStyle: 'italic' }}>"{colorCommentary}"</span>
                        </div>
                      )}
                      {suggestBlock}
                      <MobileRosterShelf {...sharedShelfProps} />
                  </>
                </div>
              </>
            );
}
