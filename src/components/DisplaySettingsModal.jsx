import Modal from './Modal';
import { useTheme } from '../context/ThemeContext';
import { TEAM_NAMES } from '../data/teamColors';
import './appearance.css';

const accents = {
  gold: 'GridShift gold', team: 'Favorite team', blue: 'Ocean blue', green: 'Evergreen',
  violet: 'Violet', coral: 'Coral', custom: 'Custom',
};

export default function DisplaySettingsModal({ onClose }) {
  const theme = useTheme();
  const { favoriteTeam, colors, updateAppearance } = theme;
  const select = (field, label, options) => (
    <select aria-label={label} value={theme[field]} onChange={e => updateAppearance({ [field]: e.target.value })}>
      {Object.entries(options).map(([key, name]) => (
        <option key={key} value={key}>{key === 'team' && favoriteTeam ? name + ' · ' + TEAM_NAMES[favoriteTeam] : name}</option>
      ))}
    </select>
  );
  return (
    <Modal onClose={onClose} ariaLabel="Display settings" containerClassName="display-settings-modal"
      containerStyle={{ border: '1px solid var(--color-separator)' }}>
      <div className="display-settings-header">
        <h2 className="display-settings-title">Appearance</h2>
        <button type="button" className="display-settings-close" onClick={onClose} aria-label="Close display settings">×</button>
      </div>
      <div className="display-settings-options appearance-options">
        <label>Style{select('style', 'Style', { classic: 'GridShift Classic', minimal: 'Minimal' })}</label>
        <label>Spacing{select('displaySize', 'Spacing', { compact: 'Compact', comfortable: 'Comfortable', large: 'Large' })}</label>
        <label>Appearance{select('mode', 'Appearance', { system: 'System', light: 'Light', dark: 'Dark' })}</label>
        <div>Accent color
          <div className="appearance-picker">
            {select('accent', 'Accent color', accents)}
            <input type="color" aria-label="Custom color" value={colors.selected}
              onChange={e => updateAppearance({ accent: 'custom', customColor: e.target.value })} />
          </div>
        </div>
        {theme.accent === 'team' && <label className="appearance-wide">Favorite team
          <select value={favoriteTeam ?? ''} onChange={e => theme.setFavoriteTeam(e.target.value || null)}>
            <option value="">No favorite · GridShift gold</option>
            {Object.entries(TEAM_NAMES).sort((a, b) => a[1].localeCompare(b[1])).map(([key, name]) =>
              <option key={key} value={key}>{name}</option>)}
          </select>
        </label>}
        <p className="appearance-wide">Selected {colors.selected.toUpperCase()} · Text {colors.text.toUpperCase()}</p>
        {theme.syncMessage && <p role="status" className="appearance-wide">{theme.syncMessage}</p>}
      </div>
      <div className="display-settings-footer"><button type="button" onClick={onClose}>Done</button></div>
    </Modal>
  );
}
