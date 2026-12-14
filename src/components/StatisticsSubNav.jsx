import { useRef } from 'react';
import StatusBadge from './ui/StatusBadge';

const VIEWS = [
  { id: 'stats', label: 'Stats' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'scores', label: 'Scores', beta: true },
  { id: 'standings', label: 'Standings' },
  { id: 'playoffs', label: 'Playoff Picture' },
];

export default function StatisticsSubNav({ activeView = 'stats', onViewChange }) {
  const tabsRef = useRef(null);

  const handleTabKeyDown = (event, currentIndex) => {
    let nextIndex = null;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = VIEWS.length - 1;
    if (event.key === 'ArrowRight') nextIndex = Math.min(VIEWS.length - 1, currentIndex + 1);
    if (event.key === 'ArrowLeft') nextIndex = Math.max(0, currentIndex - 1);
    if (nextIndex == null || nextIndex === currentIndex) return;

    event.preventDefault();
    onViewChange?.(VIEWS[nextIndex].id);
    window.requestAnimationFrame(() => {
      tabsRef.current?.querySelectorAll('[role="tab"]')[nextIndex]?.focus();
    });
  };

  return (
    <div ref={tabsRef} className="season-tabs" role="tablist" aria-label="Statistics views">
      {VIEWS.map(({ id, label, beta }, index) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={activeView === id}
          tabIndex={activeView === id ? 0 : -1}
          onClick={() => onViewChange?.(id)}
          onKeyDown={(event) => handleTabKeyDown(event, index)}
          className={`season-tab${activeView === id ? ' active' : ''}`}
          data-tour={`statistics-view-${id}`}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            {label}
            {beta && <StatusBadge kind="beta" size="sm" />}
          </span>
        </button>
      ))}
    </div>
  );
}
