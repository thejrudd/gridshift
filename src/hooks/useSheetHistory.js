import { useEffect, useRef } from 'react';

let sheetCounter = 0;
const activeSheetStack = [];
// Cleanup defers popping history entries by one macrotask so a StrictMode
// remount (cleanup + immediate re-run) can cancel its pending pop and reclaim
// the same entry, and nested sheets unmounting together coalesce into a single
// balanced history.go(-N) instead of overwriting each other or double-popping.
const pendingCloseIds = new Set();
let pendingFlushTimer = null;

function removeFromActiveStack(id) {
  const index = activeSheetStack.lastIndexOf(id);
  if (index !== -1) activeSheetStack.splice(index, 1);
  pendingCloseIds.delete(id);
}

function flushPendingBacks() {
  pendingFlushTimer = null;
  if (typeof window === 'undefined') {
    pendingCloseIds.clear();
    return;
  }
  if (activeSheetStack.length === 0 || pendingCloseIds.size === 0) {
    pendingCloseIds.clear();
    return;
  }

  const topId = activeSheetStack[activeSheetStack.length - 1];
  if (window.history.state?._sheet !== topId) {
    // History moved elsewhere while sheets were closing; drop stale entries
    // without popping the user's new location.
    for (const staleId of Array.from(pendingCloseIds)) {
      removeFromActiveStack(staleId);
    }
    return;
  }

  let popCount = 0;
  while (activeSheetStack.length > 0 && pendingCloseIds.has(activeSheetStack[activeSheetStack.length - 1])) {
    const poppedId = activeSheetStack.pop();
    pendingCloseIds.delete(poppedId);
    popCount += 1;
  }

  if (popCount === 1) {
    window.history.back();
  } else if (popCount > 1) {
    window.history.go(-popCount);
  }
}

function schedulePendingBackFlush() {
  if (pendingFlushTimer != null || typeof window === 'undefined') return;
  pendingFlushTimer = window.setTimeout(flushPendingBacks, 0);
}

/**
 * Makes browser back close an open sheet/modal instead of leaving the page,
 * matching how routed views (player/team pages) already behave.
 *
 * On open: pushes a same-URL history entry tagged `_sheet`. Pressing back pops
 * that entry — the popstate listener sees the tag is gone and calls onClose.
 * On programmatic close (X, Escape, selection): the cleanup consumes the
 * still-present tagged entry with history.back()/go(-N) so the stack stays balanced.
 * If the app navigated while the sheet was open, do not consume the entry on
 * cleanup. This includes route updates made with replaceState: they preserve
 * the sheet tag but change the URL, so going back would otherwise undo the
 * selection that closed the sheet.
 */
export default function useSheetHistory(isOpen, onClose) {
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined;

    let id = null;
    for (let i = activeSheetStack.length - 1; i >= 0; i -= 1) {
      const candidate = activeSheetStack[i];
      if (pendingCloseIds.has(candidate)) {
        pendingCloseIds.delete(candidate);
        id = candidate;
        break;
      }
    }

    if (id != null) {
      if (pendingCloseIds.size === 0 && pendingFlushTimer != null) {
        window.clearTimeout(pendingFlushTimer);
        pendingFlushTimer = null;
      }
    } else {
      sheetCounter += 1;
      id = `sheet-${sheetCounter}`;
      activeSheetStack.push(id);
      const baseState = window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
      window.history.pushState({ ...baseState, _sheet: id }, '', window.location.href);
    }
    const openedLocation = `${window.location.pathname}${window.location.search}${window.location.hash}`;

    const tracker = { poppedByBack: false };
    const onPopState = () => {
      const currentSheetId = window.history.state?._sheet;
      const myIndex = activeSheetStack.lastIndexOf(id);
      if (myIndex === -1) return;
      const currentIndex = currentSheetId ? activeSheetStack.lastIndexOf(currentSheetId) : -1;
      if (currentIndex >= myIndex) return; // still on or above our entry
      tracker.poppedByBack = true;
      removeFromActiveStack(id);
      closeRef.current?.();
    };
    window.addEventListener('popstate', onPopState);

    return () => {
      window.removeEventListener('popstate', onPopState);
      const locationChanged = `${window.location.pathname}${window.location.search}${window.location.hash}` !== openedLocation;
      if (tracker.poppedByBack || locationChanged) {
        removeFromActiveStack(id);
        return;
      }
      if (activeSheetStack.includes(id)) {
        pendingCloseIds.add(id);
        schedulePendingBackFlush();
      }
    };
  }, [isOpen]);
}
