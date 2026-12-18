import { GROUP_TOOLTIP_MS, isTooltipGroup } from './tooltipTiming.js';

const actions = 'button,a[href],input,textarea,select,label,summary,[role=button],[role=link],[role=tab],[role=switch],[contenteditable=true]';
const custom = '[data-tooltip-custom],[data-tip],[data-tip-title],[data-hover-player]';

// Native title timing cannot be configured. Suppress the browser popup only
// while the target is active, then restore the original text on departure.
export function installTitleTooltips() {
  const events = new AbortController();
  const tip = document.createElement('div');
  tip.id = 'gridshift-title-tooltip';
  tip.setAttribute('role', 'tooltip');
  let current;
  let timer;
  let touch;

  function listen(target, event, listener) {
    target.addEventListener(event, listener, { capture: true, passive: true, signal: events.signal });
  }

  function dismiss() {
    clearTimeout(timer);
    tip.remove();
    if (!current) return;
    const { target } = current;
    target.removeAttribute('data-title-visible');
    const ids = target.getAttribute('aria-describedby')?.split(/\s+/);
    if (ids?.includes(tip.id)) {
      const rest = ids.filter(id => id !== tip.id).join(' ');
      if (rest) target.setAttribute('aria-describedby', rest);
      else target.removeAttribute('aria-describedby');
    }
    current.dismissed = true;
  }

  function clear() {
    if (!current) return;
    observer.disconnect();
    dismiss();
    const { target, text, addedLabel } = current;
    if (target.getAttribute('title') === '') target.setAttribute('title', text);
    if (addedLabel && target.getAttribute('aria-label') === text) target.removeAttribute('aria-label');
    current = null;
  }

  // A table can replace a row beneath a stationary pointer. Never show its old
  // value or write a stale title back over a newer value from React.
  const observer = new MutationObserver(() => {
    if (current && (!current.target.isConnected || current.target.getAttribute('title') !== '')) clear();
  });

  function reveal() {
    if (!current || current.dismissed) return;
    const { target, text } = current;
    if (!target.isConnected || target.getAttribute('title') !== '') return clear();
    const rect = target.getBoundingClientRect();
    if (target.matches('.sidebar-footer-icon')) {
      target.style.setProperty('--sidebar-footer-tooltip-left', (rect.right + 8) + 'px');
      target.style.setProperty('--sidebar-footer-tooltip-top', (rect.top + rect.height / 2) + 'px');
      target.dataset.titleVisible = '';
      return;
    }
    tip.textContent = text;
    (target.closest('dialog[open]') ?? document.body).append(tip);
    const center = rect.left + (rect.width - tip.offsetWidth) / 2;
    const above = rect.top - tip.offsetHeight - 8;
    tip.style.left = Math.max(8, Math.min(center, window.innerWidth - tip.offsetWidth - 8)) + 'px';
    tip.style.top = Math.max(8, Math.min(above >= 8 ? above : rect.bottom + 8, window.innerHeight - tip.offsetHeight - 8)) + 'px';
    if (target.getAttribute('aria-label') !== text) {
      const ids = target.getAttribute('aria-describedby') || '';
      target.setAttribute('aria-describedby', (ids + ' ' + tip.id).trim());
    }
  }

  function begin(target, mode) {
    if (current?.target === target && current.mode === mode) return;
    clear();
    const text = target?.getAttribute('title');
    if (!text?.trim()) return;
    const delayed = mode === 'hover' && isTooltipGroup(target);
    const addedLabel = !target.hasAttribute('aria-label') && !target.hasAttribute('aria-labelledby')
      && !target.textContent.trim() && target.matches(actions);
    if (addedLabel) target.setAttribute('aria-label', text);
    current = { target, text, mode, addedLabel };
    target.setAttribute('title', '');
    observer.observe(target, { attributes: true, attributeFilter: ['title'] });
    observer.observe(document.body, { subtree: true, childList: true });
    if (target.matches(custom) || (target.closest(custom) && !target.matches(actions))) return;
    if (delayed) timer = setTimeout(reveal, GROUP_TOOLTIP_MS);
    else reveal();
  }

  listen(document, 'pointerover', event => {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    const target = event.target.closest('[title]');
    if (target && current?.target === target) return;
    begin(target, 'hover');
  });
  listen(document, 'pointerout', event => {
    if (current?.mode !== 'hover') return;
    if (event.relatedTarget instanceof Node && event.relatedTarget.closest?.('[title]') === current.target) return;
    clear();
  });
  listen(document, 'focusin', event => {
    if (event.target.matches(':focus-visible')) begin(event.target.closest('[title]'), 'focus');
  });
  listen(document, 'focusout', () => {
    if (current?.mode === 'focus') clear();
  });
  listen(document, 'pointerdown', event => {
    const target = event.target.closest('[title]');
    const toggle = current?.mode === 'touch' && current.target === target;
    clear();
    touch = null;
    if (toggle || !target || !event.isPrimary || !['touch', 'pen'].includes(event.pointerType)) return;
    if (event.target.closest(actions) || event.composedPath().some(node => node instanceof Element && node.onclick)) return;
    touch = { target, id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  listen(document, 'pointerup', event => {
    if (touch?.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - touch.x, event.clientY - touch.y) < 10) begin(touch.target, 'touch');
    touch = null;
  });
  listen(document, 'keydown', event => {
    if (event.key === 'Escape') dismiss();
  });
  function reset() {
    touch = null;
    clear();
  }
  for (const name of ['scroll', 'resize', 'pointercancel', 'pagehide']) listen(window, name, reset);
  window.addEventListener('blur', reset, { signal: events.signal });
  listen(document, 'visibilitychange', reset);
  return () => {
    reset();
    events.abort();
  };
}
