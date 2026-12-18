import './MinimalStats.css';

export function MinimalStatsToggle({ stats, section, className = '' }) {
  if (!stats.minimal) return null;

  const expanded = stats.shows(section);
  const label = expanded ? 'Hide stats' : 'Show stats';

  return (
    <button
      type="button"
      className={`gs-focusable companion-stats-toggle ${className}`}
      aria-expanded={expanded}
      aria-label={`${label} for ${section}`}
      onClick={() => stats.toggle(section)}
    >
      {label} <span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
  );
}
