import { useState } from 'react';
import Modal from './Modal';
import { TEAM_COLORS, TEAM_NAMES } from '../data/teamColors';
import { useTheme } from '../context/ThemeContext';
import { getBundledNflTeamLogoUrl } from '../utils/companionAssetVisuals';
import { useSleeperLeague } from '../context/SleeperContext';
import usePushNotifications, { PUSH_PHASE } from '../hooks/usePushNotifications';
import { getTeamAbbr } from '../utils/liveScoringFeed';
import { PUSH_TYPES } from '../utils/pushPreferences';
import './notifications.css';

const TEAMS = Object.entries(TEAM_NAMES)
  .map(([key, name]) => ({ id: getTeamAbbr(key), key, name, logo: getBundledNflTeamLogoUrl(key) }))
  .sort((left, right) => left.id.localeCompare(right.id));
const NFL_TYPES = PUSH_TYPES.filter((type) => type.group === 'nfl');
const FANTASY_TYPES = PUSH_TYPES.filter((type) => type.group === 'fantasy');

function Switch({ label, checked, onChange, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="notifications-switch"
      onClick={() => onChange(!checked)}
      disabled={disabled}
    >
      <span className="notifications-switch__label">{label}</span>
      <span className="notifications-switch__track" aria-hidden="true"><span /></span>
    </button>
  );
}

function Blocked({ phase }) {
  if (phase === PUSH_PHASE.NEEDS_INSTALL) {
    return (
      <div className="notifications-message">
        <strong>Add GridShift to your Home Screen</strong>
        <p>Tap Share, then Add to Home Screen. Open GridShift from the Home Screen and turn on notifications here.</p>
      </div>
    );
  }
  if (phase === PUSH_PHASE.DENIED) {
    return (
      <div className="notifications-message">
        <strong>Notifications are blocked</strong>
        <p>Allow notifications for GridShift in your browser or device settings, then reopen this screen.</p>
      </div>
    );
  }
  if (phase === PUSH_PHASE.UNSUPPORTED) {
    return (
      <div className="notifications-message">
        <strong>This browser cannot show notifications</strong>
      </div>
    );
  }
  return null;
}

export default function NotificationsModal({ onClose }) {
  const push = usePushNotifications();
  const { sleeperUser, leagues } = useSleeperLeague();
  const { darkMode } = useTheme();
  const [testSent, setTestSent] = useState(false);
  const { prefs, phase, busy } = push;
  const on = phase === PUSH_PHASE.ON;

  const setType = (id, value) => push.updatePrefs((current) => ({ ...current, types: { ...current.types, [id]: value } }));
  const toggleTeam = (id) => push.updatePrefs((current) => ({
    ...current,
    teams: current.teams.includes(id) ? current.teams.filter((team) => team !== id) : [...current.teams, id],
  }));
  const setLeague = (id, value) => push.updatePrefs((current) => ({ ...current, leagues: { ...current.leagues, [id]: value } }));
  const setQuiet = (quietHours) => push.updatePrefs((current) => ({ ...current, quietHours }));

  return (
    <Modal onClose={onClose} ariaLabel="Notifications" containerClassName="display-settings-modal notifications-modal"
      containerStyle={{ border: '1px solid var(--color-separator)' }}>
      <div className="display-settings-header">
        <h2 className="display-settings-title">Notifications</h2>
        <button type="button" className="display-settings-close" onClick={onClose} aria-label="Close notifications">×</button>
      </div>

      <div className="display-settings-options notifications-options">
        <Blocked phase={phase} />

        {(phase === PUSH_PHASE.OFF || on) && (
          <Switch
            label="Notifications"
            checked={on}
            disabled={busy}
            onChange={(value) => (value ? push.enable() : push.disable())}
          />
        )}

        {on && (
          <>
            <section className="notifications-section" aria-labelledby="notifications-nfl">
              <h3 id="notifications-nfl">NFL</h3>
              {NFL_TYPES.map((type) => (
                <Switch key={type.id} label={type.label} checked={prefs.types[type.id]} onChange={(value) => setType(type.id, value)} />
              ))}
              <div className="notifications-field">
                <span className="notifications-field__label">Teams</span>
                <div className="notifications-teams" role="group" aria-label="Teams">
                  {TEAMS.map((team) => (
                    <button
                      key={team.id}
                      type="button"
                      aria-pressed={prefs.teams.includes(team.id)}
                      aria-label={team.name}
                      title={team.name}
                      onClick={() => toggleTeam(team.id)}
                      style={{ '--team-color': darkMode ? TEAM_COLORS[team.key].darkPrimary : TEAM_COLORS[team.key].primary }}
                    >
                      {team.logo && <img src={team.logo} alt="" width="24" height="24" loading="lazy" decoding="async" />}
                      <span>{team.id}</span>
                    </button>
                  ))}
                </div>
              </div>
              {prefs.games.length > 0 && (
                <div className="notifications-field">
                  <span className="notifications-field__label">Games</span>
                  <ul className="notifications-games">
                    {prefs.games.map((game) => (
                      <li key={game.id}>
                        <span>{game.label ?? `Game ${game.id}`}</span>
                        <button type="button" onClick={() => push.unfollowGame(game.id)} aria-label={`Stop following ${game.label ?? 'this game'}`}>
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            <section className="notifications-section" aria-labelledby="notifications-fantasy">
              <h3 id="notifications-fantasy">Fantasy</h3>
              {!sleeperUser ? (
                <p className="notifications-note">Connect Sleeper to get alerts for your starters.</p>
              ) : (
                <>
                  {(leagues ?? []).map((league) => (
                    <Switch
                      key={league.league_id}
                      label={league.name ?? 'Sleeper league'}
                      checked={prefs.leagues[league.league_id] !== false}
                      onChange={(value) => setLeague(league.league_id, value)}
                    />
                  ))}
                  <div className="notifications-divider" />
                  {FANTASY_TYPES.map((type) => (
                    <Switch key={type.id} label={type.label} checked={prefs.types[type.id]} onChange={(value) => setType(type.id, value)} />
                  ))}
                </>
              )}
            </section>

            <section className="notifications-section" aria-labelledby="notifications-quiet">
              <h3 id="notifications-quiet">Quiet hours</h3>
              <Switch
                label="Quiet hours"
                checked={Boolean(prefs.quietHours)}
                onChange={(value) => setQuiet(value ? { start: '22:00', end: '08:00' } : null)}
              />
              {prefs.quietHours && (
                <div className="notifications-quiet">
                  <label>From
                    <input type="time" value={prefs.quietHours.start}
                      onChange={(event) => setQuiet({ ...prefs.quietHours, start: event.target.value })} />
                  </label>
                  <label>To
                    <input type="time" value={prefs.quietHours.end}
                      onChange={(event) => setQuiet({ ...prefs.quietHours, end: event.target.value })} />
                  </label>
                </div>
              )}
            </section>
          </>
        )}

        {push.error && <p role="alert" className="notifications-error">{push.error}</p>}
      </div>

      <div className="display-settings-footer">
        {on ? (
          <button type="button" className="notifications-secondary" disabled={busy}
            onClick={async () => setTestSent(await push.sendTest())}>
            {testSent ? 'Test sent' : 'Send test'}
          </button>
        ) : <span />}
        <button type="button" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}
