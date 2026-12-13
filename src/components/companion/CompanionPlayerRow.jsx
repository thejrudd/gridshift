import { isValidElement, useRef, useState } from 'react';
import useCardGlow from '../../hooks/useCardGlow.jsx';
import useCompanionPlayerLocalContrast from '../../hooks/useCompanionPlayerLocalContrast.js';
import { getTeamVisualTheme } from '../../utils/teamVisualTheme.js';
import {
  getCompanionInitials,
  getCompanionPlayerImageUrl,
  getCompanionPositionColor,
  getCompanionTeamLogoUrl,
  getPositionTextColor,
} from '../../utils/companionAssetVisuals.js';
import { SkeletonStatChip } from '../ui/Skeleton';

function normalizeSlotItems(items) {
  if (!items) return [];
  return Array.isArray(items) ? items.filter(Boolean) : [items].filter(Boolean);
}

function getPlayerName(player, fallback = 'Player') {
  return player?.label ?? player?.name ?? player?.fullName ?? player?.playerName ?? fallback;
}

function getPlayerPosition(player) {
  return player?.position ?? player?.fantasyPosition ?? player?.pos ?? null;
}

function getPlayerTeam(player) {
  return player?.team ?? player?.nflTeam ?? player?.teamAbbr ?? player?.teamCode ?? null;
}

export function CompanionPlayerLocalContrastText({
  children,
  className = '',
  style = null,
  title = undefined,
}) {
  const ref = useRef(null);
  const contrast = useCompanionPlayerLocalContrast(ref);

  if (!children) return null;

  return (
    <span
      ref={ref}
      className={[
        'companion-player-row__local-contrast-text',
        className,
      ].filter(Boolean).join(' ')}
      style={{
        color: contrast?.color ?? 'var(--companion-player-fg, var(--color-label))',
        textShadow: contrast?.textShadow ?? 'none',
        ...style,
      }}
      title={title}
    >
      {children}
    </span>
  );
}

export function CompanionPlayerMetric({
  label,
  value,
  kicker = null,
  title = undefined,
  tone = 'default',
  align = 'end',
  compact = false,
  pending = false,
  className = '',
}) {
  if (pending) value = <SkeletonStatChip width={compact ? '1.75rem' : '2.25rem'} />;
  if (value == null && label == null && kicker == null) return null;

  return (
    <div
      className={[
        'companion-player-row__metric',
        `is-${align}`,
        compact ? 'is-compact' : '',
        tone !== 'default' ? `is-${tone}` : '',
        className,
      ].filter(Boolean).join(' ')}
      title={title}
    >
      {kicker && <span className="companion-player-row__metric-kicker">{kicker}</span>}
      {value != null && <span className="companion-player-row__metric-value">{value}</span>}
      {label && <span className="companion-player-row__metric-label">{label}</span>}
    </div>
  );
}

export function CompanionPlayerStatus({
  children,
  label = null,
  tone = 'neutral',
  title = undefined,
  className = '',
  localContrast = tone !== 'positive' && tone !== 'negative',
}) {
  const content = children ?? label;
  const ref = useRef(null);
  const contrast = useCompanionPlayerLocalContrast(ref, localContrast);
  if (!content) return null;

  return (
    <span
      ref={ref}
      className={[
        'companion-player-row__status',
        `is-${tone}`,
        localContrast ? 'has-local-contrast' : '',
        className,
      ].filter(Boolean).join(' ')}
      style={contrast ? {
        color: contrast.color,
        background: contrast.background,
        borderColor: contrast.borderColor,
        textShadow: contrast.textShadow,
      } : null}
      title={title}
    >
      {content}
    </span>
  );
}

export function CompanionPlayerAction({
  children,
  label,
  onClick,
  disabled = false,
  selected = false,
  title = undefined,
  className = '',
}) {
  return (
    <button
      type="button"
      className={[
        'companion-player-row__action',
        selected ? 'is-selected' : '',
        className,
      ].filter(Boolean).join(' ')}
      onClick={(event) => {
        event.stopPropagation();
        if (!disabled) onClick?.(event);
      }}
      disabled={disabled}
      title={title}
      aria-label={label}
    >
      {children}
    </button>
  );
}

export default function CompanionPlayerRow({
  player,
  darkMode = false,
  selected = false,
  disabled = false,
  interactive = undefined,
  compact = false,
  showAvatar = true,
  useTeamLogoAsAvatar = false,
  showPosition = true,
  // 'column' gives the chip its own grid slot; 'identity' sets it beside the name.
  positionPlacement = 'column',
  showTeamLogo = true,
  showSelectionMark = false,
  showAccentRail = true,
  metaPrefix = undefined,
  metaSegments = [],
  // Optional line under the meta line, inside the identity column (the phone
  // Matchups card's stat line).
  detail = null,
  leading = null,
  trailing = null,
  columns = null,
  actions = null,
  status = null,
  gridTemplate = undefined,
  compactGridTemplate = undefined,
  columnGridTemplate = undefined,
  name = undefined,
  identityAccessory = null,
  title = null,
  ariaLabel = null,
  ariaExpanded = undefined,
  ariaControls = undefined,
  onClick = null,
  onMouseEnter = undefined,
  onMouseLeave = undefined,
  className = '',
  style = null,
  dataTestId = null,
  loading = 'lazy',
  role = undefined,
  tabIndex = undefined,
  teamThemeOptions = undefined,
  subtleTeamGradient = false,
  separateAction = false,
  // Optional { label, onClick }: the team logo becomes its own button (Matchups
  // opens the game in Statistics Scores). Needs `separateAction`.
  teamLogoAction = null,
}) {
  const [isHovered, setIsHovered] = useState(false);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState(null);
  const [failedTeamLogoUrl, setFailedTeamLogoUrl] = useState(null);
  const safePlayer = player ?? {};
  const label = name ?? getPlayerName(safePlayer);
  const position = getPlayerPosition(safePlayer);
  const team = getPlayerTeam(safePlayer);
  const isInteractive = interactive ?? Boolean(onClick);
  const hasSeparateAction = separateAction && isInteractive && !disabled;
  // The shared row's team mark is on the right, while D/ST rows use the mark
  // as the left-side avatar. NYG/NYJ need this placement to choose the
  // readable side of their two-color gradient.
  const resolvedTeamThemeOptions = teamThemeOptions ?? (
    useTeamLogoAsAvatar
      ? { logoSide: 'start' }
      : showTeamLogo
        ? { logoSide: 'end' }
        : undefined
  );
  const theme = team ? getTeamVisualTheme(team, darkMode, resolvedTeamThemeOptions) : null;
  const hasTeamTint = subtleTeamGradient && Boolean(theme?.tint);
  const hasTeamGradient = Boolean(theme?.gradient) && !hasTeamTint;
  const accentColor = theme?.borderColor ?? getCompanionPositionColor(position) ?? 'var(--color-accent)';
  const hoverBg = theme?.hoverTint ?? 'var(--color-fill-secondary)';
  const tintStrength = (darkMode ? 27 : 16) + (selected || isHovered ? 9 : 0);
  const rowBg = hasTeamTint
    ? `linear-gradient(90deg, color-mix(in srgb, ${theme.primary} ${tintStrength}%, transparent), transparent 82%)`
    : hasTeamGradient ? theme.gradient : (theme?.tint ?? (selected ? 'var(--color-fill-secondary)' : 'var(--color-fill)'));
  const rowForeground = hasTeamGradient ? theme.gradientForeground : 'var(--color-label)';
  const rowMuted = hasTeamGradient ? theme.gradientMuted : 'var(--color-label-secondary)';
  const rowSubtle = hasTeamGradient ? theme.gradientSubtle : 'var(--color-fill-secondary)';
  const rowValueForeground = hasTeamGradient ? theme.gradientEndForeground : rowForeground;
  const rowValueMuted = hasTeamGradient ? theme.gradientEndMuted : rowMuted;
  const positionColor = getCompanionPositionColor(position);
  const positionTextColor = positionColor ? getPositionTextColor(positionColor) : rowForeground;
  const imageUrl = getCompanionPlayerImageUrl(safePlayer);
  const teamLogoUrl = (showTeamLogo || useTeamLogoAsAvatar) ? getCompanionTeamLogoUrl(safePlayer, theme) : null;
  const avatarUrl = useTeamLogoAsAvatar ? teamLogoUrl : imageUrl;
  const avatarFailed = Boolean(avatarUrl && failedAvatarUrl === avatarUrl);
  const teamLogoFailed = Boolean(teamLogoUrl && failedTeamLogoUrl === teamLogoUrl);
  const normalizedMeta = normalizeSlotItems(metaSegments);
  const normalizedColumns = normalizeSlotItems(columns);
  const normalizedActions = normalizeSlotItems(actions);
  const resolvedGridTemplate = compact ? (compactGridTemplate ?? gridTemplate) : gridTemplate;
  const rowTitle = title ?? [label, ...normalizedMeta].filter(Boolean).join(' · ');
  const { glowHandlers, borderOverlay, glowShadow } = useCardGlow({
    enabled: isInteractive && isHovered,
    color: accentColor,
    cardColor: theme?.color ?? null,
    darkMode,
    coreColor: darkMode ? '#FFFFFF' : null,
    outerColor: accentColor,
  });
  const baseShadow = isInteractive && isHovered ? '0 5px 12px rgba(12,15,20,0.09)' : 'none';
  const rowShadow = glowShadow ? `${glowShadow}, ${baseShadow}` : baseShadow;

  const rootStyle = {
    background: isHovered && !hasTeamGradient && !hasTeamTint ? hoverBg : rowBg,
    '--companion-player-accent': selected ? 'var(--color-signature)' : accentColor,
    '--companion-player-fg': rowForeground,
    '--companion-player-muted': rowMuted,
    '--companion-player-subtle': rowSubtle,
    '--companion-player-value-fg': rowValueForeground,
    '--companion-player-value-muted': rowValueMuted,
    '--companion-player-start-fg': hasTeamTint ? rowForeground : theme?.gradientStartForeground ?? rowForeground,
    '--companion-player-mid-fg': hasTeamTint ? rowForeground : theme?.gradientMidForeground ?? rowForeground,
    '--companion-player-end-fg': hasTeamTint ? rowValueForeground : theme?.gradientEndForeground ?? rowValueForeground,
    '--companion-player-full-fg': hasTeamTint ? rowForeground : theme?.gradientFullForeground ?? rowForeground,
    gridTemplateColumns: resolvedGridTemplate,
    boxShadow: selected && showAccentRail ? `${rowShadow === 'none' ? '' : `${rowShadow}, `}inset 3px 0 0 var(--color-signature)` : rowShadow,
    opacity: disabled ? 0.45 : 1,
    cursor: disabled ? 'default' : isInteractive ? 'pointer' : undefined,
    ...style,
    ...(!showAccentRail ? {
      borderLeft: 0,
      borderRight: 0,
    } : {}),
  };

  const activate = (event) => {
    if (!disabled) onClick?.(safePlayer, event);
  };

  if (!player) return null;

  const positionInline = positionPlacement === 'identity';
  const positionChip = showPosition ? (
    <span
      className={`companion-player-row__position${positionInline ? ' companion-player-row__position--inline' : ''}`}
      style={{
        background: positionColor ?? rowSubtle,
        color: positionTextColor,
        boxShadow: positionColor && !positionInline ? '0 4px 10px rgba(0,0,0,0.16)' : 'none',
      }}
    >
      {position || '-'}
    </span>
  ) : null;

  return (
    <div
      className={[
        'companion-player-row',
        compact ? 'is-compact' : '',
        isInteractive ? 'is-interactive' : '',
        selected ? 'is-selected' : '',
        disabled ? 'is-disabled' : '',
        hasTeamGradient ? 'has-team-gradient' : '',
        hasSeparateAction ? 'has-separate-action' : '',
        className,
      ].filter(Boolean).join(' ')}
      data-testid={dataTestId}
      style={rootStyle}
      onClick={isInteractive && !hasSeparateAction ? activate : undefined}
      onMouseMove={isInteractive ? glowHandlers.onMouseMove : undefined}
      onMouseEnter={(event) => {
        setIsHovered(true);
        glowHandlers.onMouseEnter?.(event);
        onMouseEnter?.(event);
      }}
      onMouseLeave={(event) => {
        setIsHovered(false);
        glowHandlers.onMouseLeave?.(event);
        onMouseLeave?.(event);
      }}
      onFocus={(event) => {
        setIsHovered(true);
        glowHandlers.onMouseEnter?.(event);
      }}
      onBlur={(event) => {
        setIsHovered(false);
        glowHandlers.onMouseLeave?.(event);
      }}
      onKeyDown={isInteractive && !hasSeparateAction ? (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          activate(event);
        }
      } : undefined}
      role={role ?? (hasSeparateAction ? 'group' : isInteractive ? 'button' : undefined)}
      tabIndex={hasSeparateAction ? undefined : tabIndex ?? (isInteractive && !disabled ? 0 : undefined)}
      title={rowTitle || undefined}
      aria-label={hasSeparateAction ? `Matchup player: ${label}` : ariaLabel ?? (isInteractive ? `Open ${label}` : undefined)}
      aria-disabled={disabled || undefined}
      aria-expanded={ariaExpanded}
      aria-controls={ariaControls}
    >
      {borderOverlay}
      {hasTeamGradient && (
        <div
          className="companion-player-row__gradient-overlay"
          style={{ background: theme.gradientOverlay }}
          aria-hidden="true"
        />
      )}
      {hasSeparateAction && (
        <button
          type="button"
          className="companion-player-row__primary-action"
          aria-label={ariaLabel ?? `Open ${label}`}
          onClick={activate}
        />
      )}
      {showSelectionMark && (
        <span
          className="companion-player-row__select-mark"
          style={{
            background: selected ? 'var(--color-signature)' : 'transparent',
            borderColor: selected ? 'var(--color-signature)' : rowMuted,
            color: selected ? 'var(--color-signature-fg)' : 'transparent',
          }}
          aria-hidden="true"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </span>
      )}
      {leading && <div className="companion-player-row__leading">{leading}</div>}
      {showAvatar && (
        avatarUrl && !avatarFailed ? (
          <img
            src={avatarUrl}
            alt=""
            className={`companion-player-row__avatar${useTeamLogoAsAvatar ? ' companion-player-row__team-logo-avatar' : ''}`}
            loading={loading}
            decoding="async"
            onError={() => setFailedAvatarUrl(avatarUrl)}
          />
        ) : (
          <div className="companion-player-row__avatar companion-player-row__avatar-fallback" style={{ color: rowMuted }}>
            {getCompanionInitials(label)}
          </div>
        )
      )}
      {!positionInline && positionChip}
      <div className="companion-player-row__body">
        <div className="companion-player-row__identity" style={{ color: rowForeground }}>
          <span className="companion-player-row__identity-label">{label}</span>
          {positionInline && positionChip}
          {identityAccessory ? (
            <span className="companion-player-row__identity-accessory">
              {identityAccessory}
            </span>
          ) : null}
        </div>
        {normalizedMeta.length > 0 && (
          <div className="companion-player-row__meta">
            {metaPrefix && <span className="companion-player-row__meta-prefix">{metaPrefix}</span>}
            {normalizedMeta.map((segment, index) => (
              <span
                key={isValidElement(segment) ? (segment.key ?? `meta-${index}`) : String(segment)}
                className="companion-player-row__meta-item"
              >
                {segment}
              </span>
            ))}
          </div>
        )}
        {detail ? <div className="companion-player-row__detail">{detail}</div> : null}
      </div>
      {showTeamLogo && teamLogoUrl && !teamLogoFailed ? (() => {
        const logo = (
          <img
            src={teamLogoUrl}
            aria-hidden="true"
            alt=""
            className="companion-player-row__team-logo"
            loading={loading}
            decoding="async"
            onError={() => setFailedTeamLogoUrl(teamLogoUrl)}
          />
        );
        return teamLogoAction && hasSeparateAction ? (
          <button
            type="button"
            className="companion-player-row__team-logo-action"
            aria-label={teamLogoAction.label}
            onClick={(event) => {
              event.stopPropagation();
              teamLogoAction.onClick(event);
            }}
            onKeyDown={(event) => event.stopPropagation()}
          >
            {logo}
          </button>
        ) : logo;
      })() : showTeamLogo ? (
        <span className="companion-player-row__team-logo-spacer" aria-hidden="true" />
      ) : null}
      {normalizedColumns.length > 0 && (
        <div
          className="companion-player-row__columns"
          style={{ gridTemplateColumns: columnGridTemplate }}
        >
          {normalizedColumns.map((column, index) => (
            <div key={column?.key ?? index} className="companion-player-row__column">
              {column}
            </div>
          ))}
        </div>
      )}
      {status && <div className="companion-player-row__status-slot">{status}</div>}
      {normalizedActions.length > 0 && (
        <div className="companion-player-row__actions">
          {normalizedActions.map((action, index) => (
            <div key={action?.key ?? index} className="companion-player-row__action-slot">
              {action}
            </div>
          ))}
        </div>
      )}
      {trailing && <div className="companion-player-row__trailing">{trailing}</div>}
    </div>
  );
}
