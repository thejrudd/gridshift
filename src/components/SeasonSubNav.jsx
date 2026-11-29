import { useRef } from 'react';

const VIEWS = [
  { id: 'predictions', label: 'Records' },
  { id: 'playoffs',    label: 'Playoffs' },
];

export default function SeasonSubNav({
  activeView,
  onViewChange,
  playoffsEnabled = true,
  playoffsReason = 'Complete all 32 team records in Records before opening Playoffs.',
}) {
  const tabsRef = useRef(null);

  const handleTabKeyDown = (event, currentIndex) => {
    let nextIndex = null;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = VIEWS.length - 1;
    if (event.key === 'ArrowRight') nextIndex = Math.min(VIEWS.length - 1, currentIndex + 1);
    if (event.key === 'ArrowLeft') nextIndex = Math.max(0, currentIndex - 1);
    if (nextIndex == null || nextIndex === currentIndex) return;

    event.preventDefault();
    onViewChange(VIEWS[nextIndex].id);
    window.requestAnimationFrame(() => {
      tabsRef.current?.querySelectorAll('[role="tab"]')[nextIndex]?.focus();
    });
  };

  return (
    <div className="season-tabs-wrap">
      <div ref={tabsRef} className="season-tabs" role="tablist" aria-label="Season views">
        {VIEWS.map(({ id, label }, index) => {
          const locked = id === 'playoffs' && !playoffsEnabled;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeView === id}
              aria-disabled={locked || undefined}
              tabIndex={activeView === id ? 0 : -1}
              title={locked ? playoffsReason : undefined}
              onClick={() => onViewChange(id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`season-tab${activeView === id ? ' active' : ''}${locked ? ' is-locked' : ''}`}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
