import { getTeamVisualTheme } from '../../../utils/teamVisualTheme';

export function getTeamName(team = {}) {
  return team.name || [team.city, team.nickname].filter(Boolean).join(' ') || team.id || 'TBD';
}

export function formatRecord(wins = 0, losses = 0, ties = 0) {
  return ties > 0 ? `${wins}-${losses}-${ties}` : `${wins}-${losses}`;
}

export function getStandingRowStyle(team, darkMode) {
  const theme = getTeamVisualTheme(team?.id, darkMode, { logoSide: 'start' });
  if (!theme?.gradient) return undefined;

  return {
    '--statistics-standings-row-bg': theme.gradient,
    '--statistics-standings-row-fg': theme.gradientFullForeground ?? theme.gradientForeground,
    '--statistics-standings-row-muted': theme.gradientFullMuted ?? theme.gradientMuted,
    '--statistics-standings-row-border': theme.borderColor,
  };
}
