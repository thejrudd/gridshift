import Modal from './Modal';
import { BugIcon } from '@phosphor-icons/react/Bug';
import { ChatCircleTextIcon } from '@phosphor-icons/react/ChatCircleText';
import { CoffeeIcon } from '@phosphor-icons/react/Coffee';
import { GithubLogoIcon } from '@phosphor-icons/react/GithubLogo';
import { ShieldCheckIcon } from '@phosphor-icons/react/ShieldCheck';
import { CURRENT_RELEASE_URL, GITHUB_REPOSITORY_URL } from '../utils/appLinks.js';


export default function ActionSheet({
  onClose,
  predictionCount,
  predictionProgress = null,
  activeTab,
  onGuide,
  onDisplay,
  onNotifications = null,
  onLegal,
  onAppTour,
  onStatsExport,
  canExportStats = false,
  onExportJSON,
  onImportJSON,
  onRandom,
  onReset,
  canResetPredictions,
  onInstall,
  onMyTeam,
  favoriteTeam,
  league,
  leagueSeason,
  leagueSeasonOptions = [],
  leagueSeasonSwitching = null,
  onLeagueSeasonChange,
  hasLeague = false,
  onSwitchLeague,
  onDraftSync,
}) {
  const hasPicks = predictionCount > 0;
  const canReset = canResetPredictions ?? hasPicks;
  const isPredictions = activeTab === 'predictions';
  const showStatsExport = activeTab === 'fantasy' && canExportStats && Boolean(onStatsExport);
  const showLeagueControls = Boolean(league);
  const showDraftSync = activeTab === 'draft' && Boolean(onDraftSync);
  const showPredictionsSync = activeTab === 'predictions' && Boolean(onDraftSync);
  const years = leagueSeasonOptions?.length
    ? leagueSeasonOptions
    : league
      ? [String(league.season ?? leagueSeason)]
      : [];

  return (
    <Modal
      onClose={onClose}
      mobileSheet
      ariaLabel="Actions"
      containerClassName="action-sheet-modal"
      containerStyle={{ background: 'var(--color-bg-secondary)', maxWidth: '640px' }}
    >
      <div className="action-sheet-modal__scroll-region min-h-0 overflow-y-auto">

        <div className="action-sheet-heading">Actions</div>

        {/* Primary actions group */}
        <div className="px-4 py-2">
          {isPredictions && predictionProgress && (
            <div className="mb-3 grid grid-cols-2 gap-2" aria-label="Prediction progress">
              {[predictionProgress.primary, predictionProgress.secondary].map((metric) => {
                const hasError = metric.status === 'invalid' || metric.status === 'excess';
                return <div key={metric.label} className="px-3 py-2" style={{ background: 'var(--color-fill)', border: '1px solid var(--color-separator)' }}>
                  <span className="block text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--color-label-tertiary)' }}>{metric.label}</span>
                  <strong className="tabular-nums" style={{ color: hasError ? 'var(--color-accent-red)' : metric.status === 'complete' ? 'var(--color-accent-green)' : 'var(--color-label)' }}>
                    {metric.value}/{metric.total}{metric.status === 'excess' ? ' · Excess' : metric.status === 'invalid' ? ' · Invalid' : ''}
                  </strong>
                </div>;
              })}
            </div>
          )}
          {!hasLeague && onSwitchLeague && (
            <>
              <ActionRow label="Connect League" onClick={onSwitchLeague} />
              <Divider />
            </>
          )}
          {showLeagueControls && (
            <>
              <div className="px-1 pb-2 pt-1">
                <div
                  className="text-[length:var(--type-label)] font-bold uppercase"
                  style={{
                    color: 'var(--color-label-tertiary)',
                    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif",
                    letterSpacing: '0.14em',
                  }}
                >
                  League
                </div>
                <div className="mt-1 truncate text-sm font-semibold" style={{ color: 'var(--color-label)' }}>
                  {league.name ?? 'League'}
                </div>
              </div>
              {years.length > 1 && (
                <div className="flex flex-wrap gap-2 pb-3 pt-1">
                  {years.map((year) => {
                    const active = String(leagueSeason) === String(year);
                    const pending = leagueSeasonSwitching === String(year);

                    return (
                      <button
                        key={year}
                        type="button"
                        onClick={() => {
                          onLeagueSeasonChange?.(year);
                          onClose();
                        }}
                        disabled={leagueSeasonSwitching != null}
                        className="rounded px-3 py-1.5 text-xs font-bold transition-opacity"
                        style={{
                          background: active || pending ? 'var(--color-signature)' : 'var(--color-fill)',
                          color: active || pending ? 'var(--color-signature-fg)' : 'var(--color-label-secondary)',
                          border: '1px solid var(--color-separator)',
                          opacity: leagueSeasonSwitching != null && !pending ? 0.5 : 1,
                        }}
                        aria-pressed={active}
                      >
                        {year}
                      </button>
                    );
                  })}
                </div>
              )}
              <ActionRow label="Switch League" onClick={onSwitchLeague} />
              {showDraftSync && (
                <>
                  <Divider />
                  <ActionRow label="Draft Sync" onClick={onDraftSync} dataTour="draft-sync" />
                </>
              )}
              {showPredictionsSync && (
                <>
                  <Divider />
                  <ActionRow label="Device Sync" onClick={onDraftSync} />
                </>
              )}
              <Divider />
            </>
          )}
          {!showLeagueControls && showDraftSync && (
            <>
              <ActionRow label="Draft Sync" onClick={onDraftSync} dataTour="draft-sync" />
              <Divider />
            </>
          )}
          {!showLeagueControls && showPredictionsSync && (
            <>
              <ActionRow label="Device Sync" onClick={onDraftSync} />
              <Divider />
            </>
          )}
          <ActionRow
            label={favoriteTeam ? `My Team — ${favoriteTeam.toUpperCase()}` : 'My Team'}
            onClick={onMyTeam}
          />
          <Divider />
          <ActionRow label="Display" onClick={onDisplay} />
          <Divider />
          {onNotifications && (
            <>
              <ActionRow label="Notifications" onClick={onNotifications} />
              <Divider />
            </>
          )}
          <ActionRow label="Guide" onClick={onGuide} />
          {showStatsExport && (
            <>
              <Divider />
              <ActionRow label="Stats Export" onClick={onStatsExport} />
            </>
          )}
          <Divider />
          <ActionRow label="App Tour" onClick={onAppTour} />
          {isPredictions && (
            <>
              <Divider />
              <ActionRow label="Backup" onClick={onExportJSON} />
              <Divider />
              <ActionRow label="Restore" onClick={onImportJSON} />
              <Divider />
              <ActionRow label="Randomize Predictions" onClick={onRandom} />
            </>
          )}
          {onInstall && (
            <>
              <Divider />
              <ActionRow label="Install App" onClick={onInstall} />
            </>
          )}
        </div>

        {/* Destructive action — visually separated, predictions only */}
        {isPredictions && (
        <div className="px-4 pb-2 pt-1">
          <div
            className="rounded-xl overflow-hidden"
            style={{ background: 'var(--color-fill-tertiary)' }}
          >
            <ActionRow label="Reset Predictions" onClick={onReset} disabled={!canReset} destructive />
          </div>
        </div>
        )}

      </div>

      <div className="action-sheet-modal__footer">
        <div className="px-4 pb-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-4 rounded-xl font-semibold text-sm transition-opacity"
            style={{
              background: 'var(--color-fill)',
              color: 'var(--color-accent)',
            }}
          >
            Cancel
          </button>
        </div>

        <div className="action-sheet-footer-actions" role="group" aria-label="GridShift resources">
          <a
            href="https://buymeacoffee.com/gridshift"
            target="_blank"
            rel="noopener noreferrer"
            className="action-sheet-footer-icon"
            aria-label="Support GridShift"
            title="Support GridShift"
          >
            <CoffeeIcon size={19} weight="bold" aria-hidden="true" />
          </a>
          <a
            href="mailto:featurerequest@gridshiftapp.com"
            className="action-sheet-footer-icon"
            aria-label="Feature Request"
            title="Feature Request"
          >
            <ChatCircleTextIcon size={19} weight="bold" aria-hidden="true" />
          </a>
          <a
            href={GITHUB_REPOSITORY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="action-sheet-footer-icon"
            aria-label="About / GitHub"
            title="About / GitHub"
          >
            <GithubLogoIcon size={19} weight="bold" aria-hidden="true" />
          </a>
          <a
            href="https://github.com/thejrudd/gridshift/issues/new"
            target="_blank"
            rel="noopener noreferrer"
            className="action-sheet-footer-icon"
            aria-label="Report a bug"
            title="Report a bug"
          >
            <BugIcon size={19} weight="bold" aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={onLegal}
            className="action-sheet-footer-icon"
            aria-label="Privacy & Attributions"
            title="Privacy & Attributions"
          >
            <ShieldCheckIcon size={19} weight="bold" aria-hidden="true" />
          </button>
        </div>

        <a
          href={CURRENT_RELEASE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="block px-4 pb-3 pt-2 text-center text-xs font-semibold"
          style={{ color: 'var(--color-label-tertiary)', letterSpacing: '0.08em' }}
          aria-label={`View GridShift v${__APP_VERSION__} release on GitHub`}
          title={`View GridShift v${__APP_VERSION__} release on GitHub`}
        >
          v{__APP_VERSION__}
        </a>
      </div>
    </Modal>
  );
}

function ActionRow({ label, onClick, disabled, destructive, dataTour, title }) {
  return (
    <button
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      data-tour={dataTour}
      title={title || undefined}
      className="flex min-h-11 w-full items-center py-4 text-left transition-opacity"
      style={{
        color: disabled
          ? 'var(--color-label-tertiary)'
          : destructive
          ? 'var(--color-accent-red)'
          : 'var(--color-accent)',
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      <span className="text-sm font-medium">{label}</span>
    </button>
  );
}

function Divider() {
  return (
    <div
      className="h-px"
      style={{ background: 'var(--color-separator)' }}
    />
  );
}
