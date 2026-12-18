import { ThemeContext } from './ThemeContext.jsx';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { TEAM_COLORS } from '../data/teamColors';
import { accentColors, applyDisplaySize } from '../utils/displayPreferences';
import { useAppearance } from '../hooks/useAppearance';

const systemTheme = () => window.matchMedia('(prefers-color-scheme: dark)');
function subscribe(listener) {
  const media = systemTheme();
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}
const readDark = () => systemTheme().matches;

export const ThemeProvider = ({ children }) => {
  const { appearance, updateAppearance, syncMessage } = useAppearance();
  const systemDark = useSyncExternalStore(subscribe, readDark, () => false);
  const darkMode = appearance.mode === 'system' ? systemDark : appearance.mode === 'dark';
  const colors = accentColors(appearance, darkMode, TEAM_COLORS);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', darkMode);
    root.dataset.style = appearance.style;
    applyDisplaySize(appearance.displaySize);
    root.style.setProperty('--color-signature', colors.fill);
    root.style.setProperty('--color-signature-fg', colors.foreground);
    root.style.setProperty('--signature-text', colors.text);
  }, [darkMode, appearance.style, appearance.displaySize, colors.fill, colors.foreground, colors.text]);

  return (
    <ThemeContext.Provider value={{
      ...appearance, colors, darkMode, updateAppearance, syncMessage,
      toggleDarkMode: () => updateAppearance({ mode: darkMode ? 'light' : 'dark' }),
      setFavoriteTeam: favoriteTeam => updateAppearance({ favoriteTeam }),
      setDisplaySize: displaySize => updateAppearance({ displaySize }),
    }}>
      {children}
    </ThemeContext.Provider>
  );
};
