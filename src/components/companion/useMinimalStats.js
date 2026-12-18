import { useState } from 'react';
import { useTheme } from '../../context/ThemeContext';

export function useMinimalStats() {
  const { style } = useTheme();
  const [expanded, setExpanded] = useState({});

  return {
    minimal: style === 'minimal',
    anyShown: style !== 'minimal' || Object.values(expanded).some(Boolean),
    shows: (section) => style !== 'minimal' || Boolean(expanded[section]),
    toggle: (section) => setExpanded((current) => ({ ...current, [section]: !current[section] })),
  };
}
