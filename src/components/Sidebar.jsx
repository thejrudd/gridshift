import { useCallback, useEffect, useRef, useState } from 'react';
import { useSleeperLeague } from '../context/SleeperContext';
import { BugIcon } from '@phosphor-icons/react/Bug';
import { ChatCircleTextIcon } from '@phosphor-icons/react/ChatCircleText';
import { CoffeeIcon } from '@phosphor-icons/react/Coffee';
import { GithubLogoIcon } from '@phosphor-icons/react/GithubLogo';
import { ShieldCheckIcon } from '@phosphor-icons/react/ShieldCheck';
import StatusBadge from './ui/StatusBadge';
import { CURRENT_RELEASE_URL, GITHUB_REPOSITORY_URL } from '../utils/appLinks.js';


// The hint has to match the platform's actual modifier, or it tells the user to
// press a key that does nothing. Server-side and pre-hydration it falls back to
// the Ctrl form rather than guessing.
const SEARCH_SHORTCUT_HINT = typeof navigator !== 'undefined'
  && /Mac|iPhone|iPad|iPod/.test(navigator.platform ?? navigator.userAgent ?? '')
  ? '\u2318K'
  : 'Ctrl K';

export default function Sidebar({
  activeTab,
  onTabChange,
  predictionCount,
  canResetPredictions = predictionCount > 0,
  completedTeamCount = predictionCount,
  totalTeams,
  pickedGameCount = 0,
  totalGames = 0,
  isSeasonComplete,
  predictionProgress = null,
  darkMode,
  onToggleDarkMode,
  onDisplay,
  onLegal,
  onAppTour,
  onGuide,
  onSearchOpen,
  onStatsExport,
  canExportStats = false,
  onExportJSON,
  onImportJSON,
  onRandom,
  onReset,
  onDraftSync,
  isInstallable,
  isInstalled,
  onInstall,
  favoriteTeam,
  onMyTeam,
  onFavoriteTeamClick,
  collapsed,
  onToggleCollapse,
  leagueDisabled = false,
  hiddenTabs = [],
  tradeDisabled = false,
  tradeDisabledTitle = 'Trade is not available for the connected platform.',
  tradeUnreadCount = 0,
}) {
  const { isConnected, disconnect } = useSleeperLeague();

  return (
    <aside className="app-sidebar">
      {/* Brand — hidden when collapsed */}
      <div className="sidebar-brand" style={{ paddingRight: 44, position: 'relative' }}>
        <div className="sidebar-brand__wordmark font-display font-bold leading-none">
          <span style={{ color: 'var(--color-label)' }}>GRID</span>
          <span style={{ color: 'var(--color-signature)' }}>SHIFT</span>
        </div>
        <div className="sidebar-brand__season font-semibold">
          2026 SEASON
        </div>
        {favoriteTeam && (
          <button
            type="button"
            onClick={onFavoriteTeamClick ?? onMyTeam}
            title={`Open ${favoriteTeam.toUpperCase()} team dashboard`}
            className="mt-1.5 flex items-center gap-1.5 px-2 py-0.5 rounded-full transition-opacity active:opacity-60"
            style={{ background: 'var(--color-signature)', color: 'var(--color-signature-fg)' }}
          >
            <span style={{ fontSize: 'var(--type-label)', fontWeight: 700, letterSpacing: '0.05em' }}>
              {favoriteTeam.toUpperCase()}
            </span>
          </button>
        )}
        {/* Collapse button — inside brand area when expanded */}
        <button
          type="button"
          onClick={onToggleCollapse}
          title="Collapse sidebar"
          style={{
            position: 'absolute', top: 14, right: 12,
            width: 28, height: 28, borderRadius: 8,
            border: '1px solid var(--color-separator)',
            background: 'var(--color-fill)',
            color: 'var(--color-label-secondary)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer',
          }}
          aria-label="Collapse sidebar"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6"/>
          </svg>
        </button>
      </div>

      {/* Keep this slot mounted so the main navigation never shifts between tabs. */}
      <div className="sidebar-progress">
        {activeTab === 'predictions' && (
          <>
          <SidebarProgressBar
            label={predictionProgress?.primary?.label ?? 'Teams'}
            value={predictionProgress?.primary?.value ?? completedTeamCount}
            total={predictionProgress?.primary?.total ?? totalTeams}
            complete={(predictionProgress?.primary?.status ?? (isSeasonComplete ? 'complete' : 'incomplete')) === 'complete'}
            status={predictionProgress?.primary?.status}
          />
          <SidebarProgressBar
            label={predictionProgress?.secondary?.label ?? 'Games'}
            value={predictionProgress?.secondary?.value ?? pickedGameCount}
            total={predictionProgress?.secondary?.total ?? totalGames}
            complete={(predictionProgress?.secondary?.status ?? (totalGames > 0 && pickedGameCount >= totalGames ? 'complete' : 'incomplete')) === 'complete'}
            status={predictionProgress?.secondary?.status}
          />
          </>
        )}
      </div>

      {/* Main navigation */}
      <nav className="sidebar-nav" aria-label="Main navigation">
        {/* Expand button — only visible when collapsed, sits at top of icon rail */}
        {collapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Expand sidebar"
            style={{
              width: 44, height: 44, borderRadius: 12,
              border: '1px solid var(--color-separator)',
              background: 'var(--color-fill)',
              color: 'var(--color-label-secondary)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', marginBottom: 4,
            }}
            aria-label="Expand sidebar"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6"/>
            </svg>
          </button>
        )}
        {onSearchOpen && (
          <button
            type="button"
            onClick={onSearchOpen}
            className="global-search-trigger--sidebar"
            data-tour="global-search"
            aria-label="Search GridShift"
            title="Search GridShift"
          >
            <svg width="18" height="18" className="sidebar-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <line x1="16.5" y1="16.5" x2="21" y2="21" />
            </svg>
            <span className="global-search-trigger__label">Search</span>
            <span className="global-search-trigger__hint">{SEARCH_SHORTCUT_HINT}</span>
          </button>
        )}

        {!hiddenTabs.includes('fantasy') && (
          <SidebarNavItem
            active={activeTab === 'fantasy'}
            onClick={() => onTabChange('fantasy')}
            icon={<CompanionIcon />}
            label="Fantasy"
            dataTour="tab-companion"
            collapsed={collapsed}
          />
        )}
        {!hiddenTabs.includes('league') && (
          <SidebarNavItem
            active={activeTab === 'league'}
            onClick={() => onTabChange('league')}
            icon={<LeagueIcon />}
            label="League"
            dataTour="tab-league"
            disabled={leagueDisabled}
            disabledTitle="League history is available for connected Sleeper leagues."
            collapsed={collapsed}
          />
        )}
        <SidebarNavItem
          active={activeTab === 'statistics'}
          onClick={() => onTabChange('statistics')}
          icon={<PlayersIcon />}
          label="Statistics"
          collapsed={collapsed}
        />
        {!hiddenTabs.includes('trade') && (
          <SidebarNavItem
            active={activeTab === 'trade'}
            onClick={() => onTabChange('trade')}
            icon={<TradeIcon />}
            label="Trade"
            disabled={tradeDisabled}
            disabledTitle={tradeDisabledTitle}
            notificationCount={tradeUnreadCount}
            collapsed={collapsed}
          />
        )}
        {!hiddenTabs.includes('draft') && (
          <SidebarNavItem
            active={activeTab === 'draft'}
            onClick={() => onTabChange('draft')}
            icon={<DraftIcon />}
            label="Draft"
            beta
            collapsed={collapsed}
          />
        )}
        <SidebarNavItem
          active={activeTab === 'predictions'}
          onClick={() => onTabChange('predictions')}
          icon={<SeasonIcon />}
          label="Predict"
          dataTour="tab-predictions"
          beta
          collapsed={collapsed}
        />
        {collapsed && (
          <button
            type="button"
            onClick={onToggleDarkMode}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            data-tour="theme-toggle"
            style={{
              width: 44, height: 44, borderRadius: 12,
              border: '1px solid var(--color-separator)',
              background: 'var(--color-fill)',
              color: 'var(--color-label-secondary)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', marginTop: 4,
            }}
          >
            {darkMode ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" />
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>
        )}
        {collapsed && (
          <button
            type="button"
            onClick={onDisplay}
            title="Display settings"
            aria-label="Display settings"
            data-tour="display-settings"
            style={{
              width: 44, height: 44, borderRadius: 12,
              border: '1px solid var(--color-separator)',
              background: 'var(--color-fill)',
              color: 'var(--color-label-secondary)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <DisplayIcon />
          </button>
        )}
        {collapsed && (
          <button
            type="button"
            onClick={onAppTour}
            title="App Tour"
            aria-label="App Tour"
            data-tour="app-tour"
            style={{
              width: 44, height: 44, borderRadius: 12,
              border: '1px solid var(--color-separator)',
              background: 'var(--color-fill)',
              color: 'var(--color-label-secondary)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <TourIcon />
          </button>
        )}
      </nav>

      <div className="sidebar-divider" />

      {/* Actions — the same label keeps utility controls discoverable across sections. */}
      <div className="sidebar-actions">
        <div className="sidebar-section-label">Actions</div>
        <SidebarAction label="Guide" onClick={onGuide} dataTour="app-guide" />
        {activeTab === 'fantasy' && canExportStats && onStatsExport && (
          <SidebarAction label="Stats Export" onClick={onStatsExport} />
        )}
        {activeTab === 'predictions' && (
          <>
            <SidebarAction label="Backup" onClick={onExportJSON} />
            <SidebarAction label="Restore" onClick={onImportJSON} />
            <SidebarAction label="Randomize Predictions" onClick={onRandom} />
          </>
        )}
        {(activeTab === 'fantasy' || activeTab === 'league' || activeTab === 'trade' || activeTab === 'draft') && isConnected && (
          <SidebarAction label="Disconnect Sleeper" onClick={disconnect} />
        )}
        {activeTab === 'draft' && onDraftSync && (
          <SidebarAction label="Draft Sync" onClick={onDraftSync} dataTour="draft-sync" />
        )}
        {activeTab === 'predictions' && onDraftSync && (
          <SidebarAction label="Device Sync" onClick={onDraftSync} dataTour="prediction-device-sync" />
        )}
        {isInstallable && !isInstalled && (
          <SidebarAction label="Install App" onClick={onInstall} />
        )}
        {activeTab === 'predictions' && (
          <>
            <div className="sidebar-divider" style={{ marginTop: '10px' }} />
            <SidebarAction
              label="Reset Predictions"
              onClick={onReset}
              disabled={!canResetPredictions}
              destructive
            />
          </>
        )}
      </div>

      {/* Footer */}
      <div className="sidebar-footer">
        <button
          type="button"
          onClick={onMyTeam}
          className="sidebar-action-item"
          style={{ display: 'flex', alignItems: 'center', gap: '10px' }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
          </svg>
          My Team
          {favoriteTeam && (
            <span
              className="ml-auto text-xs font-bold"
              style={{ color: 'var(--color-label-secondary)' }}
            >
              {favoriteTeam.toUpperCase()}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={onToggleDarkMode}
          className="sidebar-action-item"
          data-tour="theme-toggle"
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {darkMode ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" />
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
            {darkMode ? 'Light Mode' : 'Dark Mode'}
          </span>
        </button>
        <button
          type="button"
          onClick={onDisplay}
          className="sidebar-action-item"
          data-tour="display-settings"
          style={{ display: 'flex', alignItems: 'center', gap: '10px' }}
        >
          <DisplayIcon />
          Display
        </button>
        <button
          type="button"
          onClick={onAppTour}
          className="sidebar-action-item"
          data-tour="app-tour"
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <TourIcon />
            App Tour
          </span>
        </button>
        <div className="sidebar-footer-actions" role="group" aria-label="GridShift resources">
          <SidebarFooterLink
            href="https://buymeacoffee.com/gridshift"
            label="Support GridShift"
            ariaLabel="Support GridShift on Buy Me a Coffee"
          >
            <CoffeeIcon size={19} weight="bold" aria-hidden="true" />
          </SidebarFooterLink>
          <SidebarFooterLink
            href="mailto:featurerequest@gridshiftapp.com"
            label="Feature Request"
            ariaLabel="Email a feature request"
            external={false}
          >
            <ChatCircleTextIcon size={19} weight="bold" aria-hidden="true" />
          </SidebarFooterLink>
          <SidebarFooterLink
            href={GITHUB_REPOSITORY_URL}
            label="About / GitHub"
            ariaLabel="Open GridShift on GitHub"
          >
            <GithubLogoIcon size={19} weight="bold" aria-hidden="true" />
          </SidebarFooterLink>
          <SidebarFooterLink
            href="https://github.com/thejrudd/gridshift/issues/new"
            label="Report a bug"
            ariaLabel="Report a bug"
            dataTour="report-bug"
          >
            <BugIcon size={19} weight="bold" aria-hidden="true" />
          </SidebarFooterLink>
          <SidebarFooterButton
            label="Privacy & Attributions"
            ariaLabel="Open Privacy & Attributions"
            onClick={onLegal}
          >
            <ShieldCheckIcon size={19} weight="bold" aria-hidden="true" />
          </SidebarFooterButton>
        </div>
        <a
          href={CURRENT_RELEASE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="sidebar-version"
          aria-label={`View GridShift v${__APP_VERSION__} release on GitHub`}
          title={`View GridShift v${__APP_VERSION__} release on GitHub`}
        >
          v{__APP_VERSION__}
        </a>
      </div>
    </aside>
  );
}

function formatProgressValue(value) {
  const rounded = Math.round((Number(value) || 0) * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function SidebarProgressBar({ label, value, total, complete, status = 'incomplete' }) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const displayValue = Math.max(0, Number(value) || 0);
  const safeValue = Math.min(safeTotal, displayValue);
  const progress = safeTotal > 0 ? (safeValue / safeTotal) * 100 : 0;
  const hasError = status === 'invalid' || status === 'excess';
  const statusLabel = status === 'excess' ? ' · Excess' : status === 'invalid' ? ' · Invalid' : '';

  return (
    <div className="sidebar-progress-metric" aria-label={`${label} progress`}>
      <div className="sidebar-progress-metric__header flex items-center justify-between">
        <span
          className="text-xs font-semibold uppercase tracking-widest"
          style={{ color: 'var(--color-label-tertiary)', letterSpacing: '0.08em' }}
        >
          {label}
        </span>
        <span
          className="text-xs font-bold tabular-nums"
          style={{
            color: hasError ? 'var(--color-accent-red)' : complete ? 'var(--color-accent-green)' : 'var(--color-label-secondary)',
          }}
        >
          {formatProgressValue(displayValue)}/{formatProgressValue(safeTotal)}{statusLabel}
          {complete && ' ✓'}
        </span>
      </div>
      <div
        className="h-0.5 rounded-full overflow-hidden"
        style={{ background: 'var(--color-fill)' }}
      >
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${progress}%`,
            background: hasError ? 'var(--color-accent-red)' : complete ? 'var(--color-accent-green)' : 'var(--color-signature)',
          }}
        />
      </div>
    </div>
  );
}

function SidebarNavItem({ active, onClick, icon, label, beta, alpha, collapsed, disabled = false, disabledTitle = null, dataTour = null, notificationCount = 0 }) {
  const numericNotificationCount = Number(notificationCount);
  const unreadCount = Number.isFinite(numericNotificationCount)
    ? Math.max(0, Math.floor(numericNotificationCount))
    : 0;
  const hasNotification = !disabled && unreadCount > 0;
  const accessibleLabel = hasNotification
    ? `${label}, ${unreadCount} unread proposal updates`
    : label;

  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      className={`sidebar-nav-item${active ? ' active' : ''}${disabled ? ' is-disabled' : ''}`}
      data-tour={dataTour ?? `tab-${label.toLowerCase()}`}
      aria-current={active ? 'page' : undefined}
      aria-label={accessibleLabel}
      aria-disabled={disabled ? 'true' : undefined}
      disabled={disabled}
      title={disabled ? (disabledTitle ?? 'This section is not available for the connected platform.') : (collapsed ? accessibleLabel : undefined)}
    >
      <span className={`sidebar-nav-icon${hasNotification ? ' is-notifying' : ''}`}>
        {icon}
        {collapsed && hasNotification && <UnreadNotificationBadge count={unreadCount} />}
      </span>
      {!collapsed && (
        <span className="sidebar-nav-label">
          <span>{label}</span>
          <span className="sidebar-nav-label__meta">
            {beta && <BetaBadge />}
            {alpha && <AlphaBadge />}
            {hasNotification && <UnreadNotificationBadge count={unreadCount} />}
          </span>
        </span>
      )}
    </button>
  );
}

function UnreadNotificationBadge({ count }) {
  return (
    <span
      className="sidebar-nav-notification"
      aria-hidden="true"
      data-testid="sidebar-trade-notification"
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

function BetaBadge() {
  return <StatusBadge kind="beta" />;
}

function AlphaBadge() {
  return <StatusBadge kind="alpha" />;
}

function SidebarAction({ label, onClick, disabled, destructive, secondary, dataTour, title }) {
  return (
    <button
      type="button"
      data-tour={dataTour}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      title={title || undefined}
      className={`sidebar-action-item${destructive ? ' destructive' : ''}`}
      style={secondary && !destructive ? { color: 'var(--color-label-tertiary)' } : undefined}
    >
      {label}
    </button>
  );
}

function SidebarFooterLink({ href, label, ariaLabel, children, external = true, dataTour }) {
  return (
    <SidebarFooterIcon
      as="a"
      href={href}
      target={external ? '_blank' : undefined}
      rel={external ? 'noopener noreferrer' : undefined}
      aria-label={ariaLabel}
      data-tour={dataTour}
      title={label}
      label={label}
    >{children}</SidebarFooterIcon>
  );
}

function SidebarFooterButton({ label, ariaLabel, onClick, children }) {
  return (
    <SidebarFooterIcon
      as="button"
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      title={label}
      label={label}
    >{children}</SidebarFooterIcon>
  );
}

function SidebarFooterIcon({ as: elementType, label, children, ...props }) {
  const controlRef = useRef(null);
  const [tooltipPosition, setTooltipPosition] = useState(null);
  const [tooltipVisible, setTooltipVisible] = useState(false);
  const FooterElement = elementType;

  const updateTooltipPosition = useCallback(() => {
    const rect = controlRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTooltipPosition({
      left: `${rect.right + 8}px`,
      top: `${rect.top + rect.height / 2}px`,
    });
  }, []);

  useEffect(() => {
    if (!tooltipVisible) return undefined;

    const sidebar = controlRef.current?.closest('.app-sidebar');
    window.addEventListener('resize', updateTooltipPosition);
    sidebar?.addEventListener('scroll', updateTooltipPosition, { passive: true });

    return () => {
      window.removeEventListener('resize', updateTooltipPosition);
      sidebar?.removeEventListener('scroll', updateTooltipPosition);
    };
  }, [tooltipVisible, updateTooltipPosition]);

  const showTooltip = () => {
    updateTooltipPosition();
    setTooltipVisible(true);
  };

  return (
    <FooterElement
      {...props}
      ref={controlRef}
      className={`sidebar-footer-icon${tooltipVisible ? ' is-tooltip-visible' : ''}`}
      onMouseEnter={showTooltip}
      onFocus={showTooltip}
      onMouseLeave={() => setTooltipVisible(false)}
      onBlur={() => setTooltipVisible(false)}
      style={tooltipPosition ? {
        '--sidebar-footer-tooltip-left': tooltipPosition.left,
        '--sidebar-footer-tooltip-top': tooltipPosition.top,
      } : undefined}
    >
      {children}
      <span className="sidebar-footer-tooltip" aria-hidden="true">{label}</span>
    </FooterElement>
  );
}

function TourIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
      <path d="M10 8.5l6 3.5-6 3.5v-7z" fill="currentColor" />
    </svg>
  );
}

function DisplayIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 6h16M7 12h10M10 18h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="16" cy="6" r="2" fill="var(--color-bg)" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="9" cy="12" r="2" fill="var(--color-bg)" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="18" r="2" fill="var(--color-bg)" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function CompanionIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 26 26" fill="none" aria-hidden="true">
      <path d="M13 3l2.5 5 5.5.8-4 3.9.95 5.5L13 15.7l-4.95 2.5.95-5.5-4-3.9 5.5-.8z"
        stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

function TradeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 26 26" fill="none" aria-hidden="true">
      <path d="M5 9h11l-2-2 1.4-1.4L20.8 9l-5.4 3.4L14 11l2-2H5z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M21 17H10l2 2-1.4 1.4L5.2 17l5.4-3.4L12 15l-2 2h11z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

function DraftIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 26 26" fill="none" aria-hidden="true">
      <rect x="6" y="4" width="14" height="18" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 8h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M10 12h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M10 16h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function LeagueIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 26 26" fill="none" aria-hidden="true">
      <path d="M5 21V9l8-5 8 5v12" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M3.5 21h19" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M9 12h8M9 16h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function SeasonIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 26 26" fill="none" aria-hidden="true">
      <ellipse cx="13" cy="13" rx="9.5" ry="6" stroke="currentColor" strokeWidth="1.5" />
      <line x1="13" y1="7.2" x2="13" y2="18.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <line x1="10.2" y1="10.5" x2="15.8" y2="10.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
      <line x1="10.2" y1="13" x2="15.8" y2="13" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
      <line x1="10.2" y1="15.5" x2="15.8" y2="15.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

function PlayersIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 26 26" fill="none" aria-hidden="true">
      <circle cx="13" cy="8.5" r="4" stroke="currentColor" strokeWidth="1.5" />
      <path d="M4.5 23c0-4.69 3.81-8.5 8.5-8.5s8.5 3.81 8.5 8.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
