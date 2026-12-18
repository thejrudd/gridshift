import { useCallback, useEffect, useMemo, useRef } from 'react';
import { GROUP_TOOLTIP_MS, isTooltipGroup } from '../../../utils/tooltipTiming.js';
import { DashboardTipContext } from './dashboardUi.js';

// One tooltip for the whole player dashboard. Elements opt in with
// `data-tip-title` and `data-tip` (plain text; "\n" starts a new line); see
// `tipAttrs` in dashboardUi.js.
//
// Mouse: follows the pointer on hover. Keyboard: shows on focus-visible.
// Touch: tapping an element that only carries details pins the tooltip above
// it; tapping it again, tapping elsewhere, scrolling, or Escape closes it.
// Elements that also act (buttons, links, switches) keep acting on tap.

const TIP_SELECTOR = '[data-tip],[data-tip-title]';
const ACTION_SELECTOR = 'button, a, select, input, label, [role="button"], [role="switch"]';

export function DashboardTipProvider({ rootRef, children }) {
  const tipRef = useRef(null);
  const hoverRef = useRef(null);
  const timerRef = useRef(null);
  const pinnedRef = useRef(null);
  const pointerRef = useRef('mouse');

  const render = useCallback((title, body) => {
    const tip = tipRef.current;
    if (!tip) return;
    tip.replaceChildren();
    if (title) {
      const heading = document.createElement('span');
      heading.className = 'player-dash-tip__title';
      heading.textContent = title;
      tip.appendChild(heading);
    }
    String(body ?? '').split('\n').filter(Boolean).forEach((line) => {
      const row = document.createElement('span');
      row.className = 'player-dash-tip__line';
      row.textContent = line;
      tip.appendChild(row);
    });
  }, []);

  const place = useCallback((x, y, above) => {
    const tip = tipRef.current;
    if (!tip) return;
    const rect = tip.getBoundingClientRect();
    let left;
    let top;
    if (above) {
      left = Math.min(x - rect.width / 2, window.innerWidth - rect.width - 8);
      top = y - rect.height - 18;
      if (top < 8) top = y + 26;
    } else {
      left = x + 14;
      top = y + 14;
      if (left + rect.width > window.innerWidth - 8) left = x - rect.width - 14;
      if (top + rect.height > window.innerHeight - 8) top = y - rect.height - 14;
    }
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${Math.max(8, top)}px`;
  }, []);

  const show = useCallback((title, body, x, y, above = false) => {
    render(title, body);
    tipRef.current?.classList.add('is-visible');
    place(x, y, above);
  }, [place, render]);

  const hide = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = null;
    hoverRef.current = null;
    tipRef.current?.classList.remove('is-visible');
    const pinned = pinnedRef.current;
    if (pinned) {
      pinned.el.classList.remove('is-tip-pinned');
      pinned.onRelease?.();
      pinnedRef.current = null;
    }
  }, []);

  const pin = useCallback((el, title, body, x, y, onRelease) => {
    hide();
    pinnedRef.current = { el, onRelease };
    el.classList.add('is-tip-pinned');
    show(title, body, x, y, true);
  }, [hide, show]);

  const isTouch = useCallback(() => pointerRef.current !== 'mouse', []);
  const pinnedElement = useCallback(() => pinnedRef.current?.el ?? null, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const read = (el) => [el.getAttribute('data-tip-title'), el.getAttribute('data-tip')];

    const onPointerDown = (event) => { pointerRef.current = event.pointerType || 'mouse'; };
    const trigger = (target) => target?.closest?.(TIP_SELECTOR);
    const onPointerOver = (event) => {
      if (event.pointerType !== 'mouse') return;
      const el = trigger(event.target);
      if (!el || !root.contains(el) || trigger(event.relatedTarget) === el) return;
      hide();
      const hover = { el, x: event.clientX, y: event.clientY };
      hoverRef.current = hover;
      const reveal = () => {
        timerRef.current = null;
        if (hoverRef.current === hover && root.contains(el)) {
          show(...read(el), hover.x, hover.y);
        }
      };
      if (isTooltipGroup(el, TIP_SELECTOR)) timerRef.current = setTimeout(reveal, GROUP_TOOLTIP_MS);
      else reveal();
    };
    const onPointerMove = (event) => {
      const hover = hoverRef.current;
      if (event.pointerType !== 'mouse' || !hover || trigger(event.target) !== hover.el) return;
      hover.x = event.clientX;
      hover.y = event.clientY;
      if (timerRef.current == null) place(hover.x, hover.y, false);
    };
    const onPointerOut = (event) => {
      const hover = hoverRef.current;
      if (event.pointerType === 'mouse' && hover && trigger(event.relatedTarget) !== hover.el) hide();
    };
    const onFocusIn = (event) => {
      const el = trigger(event.target);
      if (!el || !event.target.matches(':focus-visible')) return;
      hide();
      const rect = el.getBoundingClientRect();
      show(...read(el), rect.left + rect.width / 2, rect.bottom);
    };
    const onClick = (event) => {
      if (pointerRef.current === 'mouse' || !event.detail) return;
      const el = trigger(event.target);
      if (el && root.contains(el) && !el.closest(ACTION_SELECTOR)) {
        if (pinnedRef.current?.el === el) hide();
        else {
          const [title, body] = read(el);
          pin(el, title, body, event.clientX, event.clientY);
        }
        return;
      }
      if (pinnedRef.current && !pinnedRef.current.el.contains(event.target)) hide();
    };
    const onKey = (event) => { if (event.key === 'Escape') hide(); };

    window.addEventListener('pointerdown', onPointerDown, true);
    root.addEventListener('pointerover', onPointerOver);
    root.addEventListener('pointermove', onPointerMove);
    root.addEventListener('pointerout', onPointerOut);
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', hide);
    document.addEventListener('click', onClick);
    window.addEventListener('scroll', hide, { capture: true, passive: true });
    window.addEventListener('resize', hide);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      root.removeEventListener('pointerover', onPointerOver);
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerout', onPointerOut);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', hide);
      document.removeEventListener('click', onClick);
      window.removeEventListener('scroll', hide, { capture: true });
      window.removeEventListener('resize', hide);
      document.removeEventListener('keydown', onKey);
      hide();
    };
  }, [hide, pin, place, rootRef, show]);

  const value = useMemo(() => ({ show, hide, pin, isTouch, pinnedElement }), [hide, isTouch, pin, pinnedElement, show]);

  return (
    <DashboardTipContext.Provider value={value}>
      {children}
      <div ref={tipRef} className="player-dash-tip" role="status" aria-live="polite" />
    </DashboardTipContext.Provider>
  );
}
