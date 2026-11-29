import { useRef } from 'react';

const VIEWS = [
  { id: 'war-room', label: 'War Room' },
  { id: 'my-board', label: 'Board' },
  { id: 'results', label: 'Results' },
];

export default function DraftSubNav({ activeView, onViewChange, disabledViews = {}, resultsLabel = 'Results' }) {
  const tabsRef = useRef(null);

  const isViewDisabled = (view) => Boolean(view.disabled || disabledViews[view.id]?.disabled);

  const handleTabKeyDown = (event, currentIndex) => {
    let nextIndex = null;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = VIEWS.length - 1;
    if (event.key === 'ArrowRight') nextIndex = currentIndex + 1;
    if (event.key === 'ArrowLeft') nextIndex = currentIndex - 1;
    if (nextIndex == null) return;

    event.preventDefault();
    const direction = nextIndex < currentIndex ? -1 : 1;
    while (VIEWS[nextIndex] && isViewDisabled(VIEWS[nextIndex])) nextIndex += direction;
    if (!VIEWS[nextIndex] || nextIndex === currentIndex || isViewDisabled(VIEWS[nextIndex])) return;

    onViewChange(VIEWS[nextIndex].id);
    window.requestAnimationFrame(() => {
      tabsRef.current?.querySelectorAll('[role="tab"]')[nextIndex]?.focus();
    });
  };

  return (
    <div ref={tabsRef} className="season-tabs" role="tablist" aria-label="Draft views">
      {VIEWS.map((view, index) => {
        const { id, label, disabled } = view;
        const visibleLabel = id === 'results' ? resultsLabel : label;
        const dynamicDisabled = disabledViews[id] ?? null;
        const isDisabled = isViewDisabled(view);
        const title = disabled
          ? `${visibleLabel} is staged for future work`
          : dynamicDisabled?.reason;

        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeView === id}
            aria-disabled={isDisabled || undefined}
            tabIndex={activeView === id ? 0 : -1}
            disabled={isDisabled}
            onClick={() => {
              if (!isDisabled) onViewChange(id);
            }}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
            className={`season-tab${activeView === id ? ' active' : ''}${isDisabled ? ' is-disabled' : ''}`}
            data-tour={id === 'results' ? 'draft-view-results' : undefined}
            title={title}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              {visibleLabel}
              {disabled && (
                <span
                  className="draft-subnav-badge"
                  aria-hidden="true"
                >
                  Soon
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
