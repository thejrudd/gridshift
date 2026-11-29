import { useEffect, useRef } from 'react';
import HorizontalScrollCue from './HorizontalScrollCue';
import useHorizontalScrollCue from '../hooks/useHorizontalScrollCue';
import StatusBadge from './ui/StatusBadge';

const VIEWS = [
  { id: 'agent', label: 'Agent' },
  { id: 'intelligence', label: 'Intelligence' },
  { id: 'upgrade', label: 'Upgrades' },
  { id: 'history', label: 'History' },
  { id: 'inbox', label: 'Proposals', alpha: true },
];

export default function TradeSubNav({ activeView, onViewChange, onViewIntent, unreadCount = 0 }) {
  const tabsRef = useRef(null);
  const scrollCue = useHorizontalScrollCue(tabsRef, [activeView, unreadCount]);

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

  useEffect(() => {
    const rail = tabsRef.current;
    const activeTab = rail?.querySelector('.season-tab.active');
    if (!rail || !activeTab) return;
    const railRect = rail.getBoundingClientRect();
    const tabRect = activeTab.getBoundingClientRect();
    if (tabRect.right > railRect.right) {
      rail.scrollLeft += tabRect.right - railRect.right + 24;
    } else if (tabRect.left < railRect.left) {
      rail.scrollLeft -= railRect.left - tabRect.left + 24;
    }
  }, [activeView]);

  return (
    <div className="companion-subnav-tabs-shell">
      <div ref={tabsRef} className="season-tabs" role="tablist" aria-label="Trade views">
        {VIEWS.map(({ id, label, beta, alpha }, index) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeView === id}
            tabIndex={activeView === id ? 0 : -1}
            onClick={() => onViewChange(id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
            onMouseEnter={() => (id === 'intelligence' || id === 'upgrade') && onViewIntent?.(id)}
            onFocus={() => (id === 'intelligence' || id === 'upgrade') && onViewIntent?.(id)}
            onTouchStart={() => (id === 'intelligence' || id === 'upgrade') && onViewIntent?.(id)}
            className={`season-tab${activeView === id ? ' active' : ''}`}
            data-tour={id === 'history' ? 'trade-view-history' : id === 'inbox' ? 'trade-view-proposals' : undefined}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              {label}
              {id === 'inbox' && unreadCount > 0 && <span aria-label={`${unreadCount} unread proposal updates`} title={`${unreadCount} unread proposal updates`} style={{ minWidth: 18, height: 18, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px', borderRadius: 999, background: 'var(--color-signature)', color: 'var(--color-signature-fg)', fontSize: 'var(--type-micro)', lineHeight: 1 }}>{unreadCount > 99 ? '99+' : unreadCount}</span>}
              {beta && <StatusBadge kind="beta" size="sm" />}
              {alpha && <StatusBadge kind="alpha" size="sm" />}
            </span>
          </button>
        ))}
      </div>
      <HorizontalScrollCue
        left={scrollCue.left}
        right={scrollCue.right}
        className="horizontal-scroll-cue--nav"
        targetRef={tabsRef}
        label="Trade views"
      />
    </div>
  );
}
