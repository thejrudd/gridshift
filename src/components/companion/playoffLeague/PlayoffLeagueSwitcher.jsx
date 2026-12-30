import { useId, useState, useSyncExternalStore } from 'react';
import { getLeague } from '../../../api/sleeperApi.js';
import {
  assertPlayoffLeague,
  getPlayoffLeagueModeLabel,
  parsePlayoffLeagueInput,
  playoffLeagueError,
  toPlayoffLeagueError,
} from '../../../utils/playoffLeague/playoffLeagueFormat.js';
import StatusBadge from '../../ui/StatusBadge.jsx';
import {
  getSavedPlayoffLeagues,
  removePlayoffLeague,
  savePlayoffLeague,
  subscribeSavedPlayoffLeagues,
} from '../../../utils/playoffLeague/savedPlayoffLeagues.js';

/** Sleeper lists no Playoff Leagues for a user, so each one is added by ID and kept on this device. */
export default function PlayoffLeagueSwitcher({ activeId = null, onOpen, onRemove, renderAvatar }) {
  const id = useId();
  const { leagues } = useSyncExternalStore(subscribeSavedPlayoffLeagues, getSavedPlayoffLeagues);
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const add = async (event) => {
    event.preventDefault();
    if (loading) return;
    const parsed = parsePlayoffLeagueInput(value);
    if (parsed.error) {
      setError(playoffLeagueError(parsed.error).message);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const league = assertPlayoffLeague(await getLeague(parsed.leagueId));
      savePlayoffLeague(league);
      setValue('');
      onOpen(parsed.leagueId);
    } catch (reason) {
      setError(toPlayoffLeagueError(reason).message);
    } finally {
      setLoading(false);
    }
  };

  const remove = (leagueId) => {
    removePlayoffLeague(leagueId);
    onRemove?.(leagueId);
  };

  return (
    <section className="playoff-switcher" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`} className="gs-text-section">Playoff Leagues <StatusBadge kind="beta" size="sm" /></h3>
      {leagues.length > 0 && (
        <div className="companion-league-switcher__league-list">
          {leagues.map((league) => {
            const current = league.leagueId === activeId;
            const meta = [league.season, league.teams && `${league.teams} teams`, getPlayoffLeagueModeLabel(league.mode)].filter(Boolean).join(' · ');
            return (
              <div key={league.leagueId} className={`companion-league-switch-row${current ? ' is-current' : ''}`}>
                <button
                  type="button"
                  className="companion-league-switch-row__select"
                  aria-label={`${current ? 'Currently viewing' : 'View'} ${league.name}`}
                  onClick={() => onOpen(league.leagueId)}
                >
                  {renderAvatar(league)}
                  <div className="companion-league-switch-row__identity">
                    <div className="companion-league-switch-row__name-line">
                      <strong>{league.name}</strong>
                      {current && <span className="companion-league-switch-row__current">Viewing</span>}
                    </div>
                    <div className="companion-league-switch-row__meta">{meta}</div>
                  </div>
                  <span aria-hidden="true" className="companion-league-switch-row__chevron">›</span>
                </button>
                <button type="button" className="companion-league-switch-row__copy" aria-label={`Remove ${league.name}`} onClick={() => remove(league.leagueId)}>
                  Remove
                </button>
              </div>
            );
          })}
        </div>
      )}
      <form className="playoff-switcher__form" onSubmit={add} noValidate>
        <input
          type="text"
          value={value}
          onChange={(event) => { setValue(event.target.value); setError(null); }}
          placeholder="League ID or link"
          aria-label="Playoff League ID or link"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className="playoff-button" disabled={loading || !value.trim()}>{loading ? 'Adding…' : 'Add'}</button>
      </form>
      {error && <p id={`${id}-error`} className="playoff-switcher__error" role="alert">{error}</p>}
    </section>
  );
}
