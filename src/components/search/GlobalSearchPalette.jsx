// ── Global search palette ──────────────────────────────────────────────────
// One search surface, reachable from anywhere with Cmd/Ctrl+K or the search
// button in the top bar or sidebar.
//
// Built on the shared Modal so it inherits Escape-to-close, body scroll locking,
// and useSheetHistory — which is what makes browser back close the palette
// rather than navigating away from the page behind it.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import Modal from '../Modal.jsx';
import GlobalSearchAnswerCard from './GlobalSearchAnswerCard.jsx';
import GlobalSearchGuide from './GlobalSearchGuide.jsx';
import GlobalSearchResultRow from './GlobalSearchResultRow.jsx';
import { isEmptyQuery, parseGlobalQuery } from '../../utils/globalSearch/parseIntent.js';
import { rankResults } from '../../utils/globalSearch/rank.js';
import { resolveAnswer } from '../../utils/globalSearch/answers/index.js';
import { actionOptionId, buildResultDetail } from '../../utils/globalSearch/detail.js';
import { buildSuggestionGroups } from '../../utils/globalSearch/suggestions.js';
import useLiveSearchAnswer from '../../hooks/useLiveSearchAnswer.js';
import useHistoricalSearchAnswer from '../../hooks/useHistoricalSearchAnswer.js';
import { CURRENT_SEASON } from '../../utils/playerApi.js';

const GROUP_LIMIT = 6;

// Hover selects on the first pointer *movement* over a row, with no delay and no
// height animation on the expansion.
//
// The earlier design animated the first expansion and waited 120 ms for hover
// intent, which looked considered and felt slow: every row you pointed at owed
// you a third of a second before it admitted it had been pointed at. Responding
// on the same frame is worth more than the transition was.
//
// The delay was there for a real reason — an expanding row shifts the rows below
// it out from under a sweeping cursor, which under `mouseenter` re-selects
// whatever lands beneath the pointer. Tracking `mousemove` instead of
// `mouseenter` is what makes removing the delay safe: a row that arrives under a
// stationary cursor generates no movement, so it cannot steal the selection.

export default function GlobalSearchPalette({
  index,
  status = 'ready',
  darkMode = false,
  onClose,
  onNavigate,
  onCommand,
  onSelectPlayerId,
  onRoute,
  answerData = null,
  notice = null,
  onClearNotice,
  resolvingId = null,
  recents = null,
  onRecordSearch,
  onClearRecents,
  liveLeagueId = null,
}) {
  const [query, setQuery] = useState('');
  const [rawActiveIndex, setActiveIndex] = useState(0);
  // Which of the active row's actions the keyboard is on, stored against the
  // row it belongs to so moving to another row — by key, pointer, or a new
  // query — leaves the actions without an effect to reset it.
  const [actionFocus, setActionFocus] = useState({ row: null, position: null });
  const inputRef = useRef(null);
  const listRef = useRef(null);
  // Suppresses hover-driven selection while the arrow keys are driving, so a
  // stationary cursor the list scrolls under does not steal the selection.
  const keyboardNavRef = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const slots = useMemo(() => parseGlobalQuery(query), [query]);

  const groups = useMemo(() => {
    if (!index || isEmptyQuery(slots)) return [];
    return rankResults(index, slots, { groupLimit: GROUP_LIMIT });
  }, [index, slots]);

  const hasQuery = Boolean(query.trim());
  const fantasyLeague = answerData?.fantasyLeague ?? null;

  const historical = useHistoricalSearchAnswer({ slots, groups, query });

  const mergedGroups = useMemo(() => {
    if (!historical.playerEntries.length) return groups;
    return [
      ...groups,
      {
        kind: 'historical_player',
        label: 'Historical players',
        results: historical.playerEntries,
      },
    ];
  }, [groups, historical.playerEntries]);

  // Before anything is typed: what was opened last, your starters, and this
  // week's games. Same shape as typed results, so they render, expand and
  // keyboard-navigate identically.
  const suggestionGroups = useMemo(() => {
    if (hasQuery) return [];
    return buildSuggestionGroups({ index, recents, fantasyLeague });
  }, [fantasyLeague, hasQuery, index, recents]);

  const visibleGroups = hasQuery ? mergedGroups : suggestionGroups;

  // Flattened in render order, so arrow keys move across group boundaries the
  // way the list reads.
  const flatResults = useMemo(
    () => visibleGroups.flatMap((group) => group.results),
    [visibleGroups],
  );

  // Clamped during render rather than reset in an effect: the result list can
  // shrink between renders, and a stored index would briefly point past its end.
  const activeIndex = flatResults.length
    ? Math.min(rawActiveIndex, flatResults.length - 1)
    : 0;

  // Answers are additive: a resolver returning null (cold cache, or a query it
  // does not handle) simply means the result list stands on its own.
  const live = useLiveSearchAnswer({ slots, groups, index, leagueId: liveLeagueId });

  const staticAnswer = useMemo(() => {
    if (!answerData || !groups.length) return null;
    try {
      return resolveAnswer(slots, groups, answerData);
    } catch {
      // An answer is an enhancement; it must never take the result list down.
      return null;
    }
  }, [answerData, groups, slots]);

  const preferHistoricalAnswer = slots.season != null && slots.season < CURRENT_SEASON;
  // Historical year queries prefer SQLite historical answers; active-year queries prefer live/static answers.
  const answer = preferHistoricalAnswer
    ? (historical.answer ?? live.answer ?? staticAnswer)
    : (live.answer ?? staticAnswer ?? historical.answer);

  const activeDetail = useMemo(() => {
    const record = flatResults[activeIndex]?.record;
    if (!record) return null;
    return buildResultDetail(record, { index, answerData });
  }, [activeIndex, answerData, flatResults, index]);

  const activeActions = useMemo(() => activeDetail?.actions ?? [], [activeDetail]);
  const focusedAction = actionFocus.row === activeIndex
    && actionFocus.position != null
    && actionFocus.position < activeActions.length
    ? actionFocus.position
    : null;

  // A typo note only for a correction the results actually used. A word that
  // corrects into the vocabulary is also kept as typed ("target" → "targets",
  // "moss" → "most"); when the top result matched it as typed, announcing the
  // correction would describe a search that did not happen.
  const topTokens = flatResults[0]?.record?.tokens ?? [];
  const corrections = slots.compare
    ? [...slots.compare.left.corrections, ...slots.compare.right.corrections]
    : (slots.corrections ?? []);
  const correction = hasQuery
    ? corrections.find(({ from }) => !topTokens.includes(from)) ?? null
    : null;

  const handleSelect = useCallback((entry) => {
    if (!entry) return;
    onRecordSearch?.({ query, record: entry.record });
    if (entry.record.command) {
      onCommand?.(entry.record.command);
      return;
    }
    onNavigate?.(entry);
  }, [onCommand, onNavigate, onRecordSearch, query]);

  // Opening something from an answer card remembers the question that led there.
  const recordQuery = useCallback(() => {
    onRecordSearch?.({ query });
  }, [onRecordSearch, query]);

  const handleAnswerSelectPlayer = useCallback((sleeperId) => {
    recordQuery();
    onSelectPlayerId?.(sleeperId);
  }, [onSelectPlayerId, recordQuery]);

  const handleAnswerRoute = useCallback((route) => {
    recordQuery();
    onRoute?.(route);
  }, [onRoute, recordQuery]);

  const applyExample = useCallback((text) => {
    setQuery(text);
    setActiveIndex(0);
    inputRef.current?.focus();
  }, []);

  // A result's action: remembered like the result itself, then routed.
  const runAction = useCallback((entry, action) => {
    if (!entry || !action?.route) return;
    onRecordSearch?.({ query, record: entry.record });
    onRoute?.(action.route);
  }, [onRecordSearch, onRoute, query]);

  const handleKeyDown = useCallback((event) => {
    const input = event.currentTarget;
    const caretAtEnd = input.selectionStart === input.value.length
      && input.selectionEnd === input.value.length;
    const intoActions = (event.key === 'ArrowRight' && caretAtEnd)
      || (event.key === 'Tab' && !event.shiftKey);
    const outOfActions = (event.key === 'ArrowLeft' && focusedAction != null)
      || (event.key === 'Tab' && event.shiftKey && focusedAction != null);

    // → or Tab walks into the active result's actions and along them; ← or
    // Shift+Tab walks back out to the result. Off the end, Tab is left alone.
    if (intoActions && activeActions.length) {
      const next = focusedAction == null ? 0 : focusedAction + 1;
      if (next >= activeActions.length) {
        if (event.key === 'Tab') event.preventDefault();
        return;
      }
      event.preventDefault();
      setActionFocus({ row: activeIndex, position: next });
      return;
    }
    if (outOfActions) {
      event.preventDefault();
      setActionFocus({ row: activeIndex, position: focusedAction > 0 ? focusedAction - 1 : null });
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!flatResults.length) return;
      event.preventDefault();
      keyboardNavRef.current = true;
      setActiveIndex((previous) => {
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const next = previous + delta;
        if (next < 0) return flatResults.length - 1;
        if (next >= flatResults.length) return 0;
        return next;
      });
      return;
    }

    if (event.key === 'Enter') {
      if (!flatResults.length) return;
      event.preventDefault();
      if (focusedAction != null) {
        runAction(flatResults[activeIndex], activeActions[focusedAction]);
        return;
      }
      handleSelect(flatResults[activeIndex]);
    }
  }, [activeActions, activeIndex, flatResults, focusedAction, handleSelect, runAction]);

  // Keep the whole expanded row in view, detail included.
  useEffect(() => {
    if (!keyboardNavRef.current) return;
    const node = listRef.current?.querySelector('[data-active-shell="true"]');
    node?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, activeDetail]);

  // Pointer movement, not entry — see the note at the top of the file.
  const handlePointerMove = useCallback((position) => {
    keyboardNavRef.current = false;
    setActiveIndex((previous) => (previous === position ? previous : position));
  }, []);

  // An index that failed to load is reported, not silently shown as an empty
  // result list that looks like the query simply matched nothing.
  const failed = status === 'error';
  const loading = status === 'loading' || status === 'idle';
  const showGuide = !failed && (!hasQuery || (!mergedGroups.length && !answer && loading));
  const recentQueries = hasQuery ? [] : (recents?.queries ?? []);
  let flatCursor = -1;

  return (
    <Modal
      onClose={onClose}
      mobileSheet
      ariaLabel="Search GridShift"
      containerClassName="global-search-panel"
    >
      <div className="global-search">
        <div className="global-search__header">
          <svg
            className="global-search__icon"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <line x1="16.5" y1="16.5" x2="21" y2="21" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            className="global-search__input"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
              onClearNotice?.();
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search players, teams, weeks, your league…"
            aria-label="Search GridShift"
            role="combobox"
            aria-expanded={flatResults.length > 0}
            aria-controls="global-search-results"
            aria-activedescendant={
              focusedAction != null
                ? actionOptionId(focusedAction)
                : flatResults.length ? `global-search-option-${activeIndex}` : undefined
            }
            autoComplete="off"
            autoCorrect="off"
            spellCheck="false"
          />
          {query ? (
            <button
              type="button"
              className="global-search__clear"
              onClick={() => {
                setQuery('');
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
            >
              ×
            </button>
          ) : null}
        </div>

        {correction ? (
          <div className="global-search__correction">
            Showing results for <strong>{correction.to}</strong>
          </div>
        ) : null}

        {notice ? (
          <p className="global-search__notice" role="status">{notice}</p>
        ) : null}

        {hasQuery && live.unavailable && !notice ? (
          <p className="global-search__notice" role="status">Live scores aren’t available right now.</p>
        ) : null}

        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {hasQuery && !failed && !showGuide
            ? (flatResults.length === 0
              ? `No matches for ${query.trim()}`
              : `${flatResults.length} ${flatResults.length === 1 ? 'result' : 'results'}`)
            : ''}
        </div>

        <div className="global-search__results" ref={listRef}>
          {recentQueries.length ? (
            <div className="global-search__recent-queries">
              <div className="global-search__group-label global-search__recent-queries-label">
                <span>Recent searches</span>
                <button
                  type="button"
                  className="global-search__recent-clear"
                  onClick={() => {
                    onClearRecents?.();
                    inputRef.current?.focus();
                  }}
                >
                  Clear
                </button>
              </div>
              <div className="global-search-guide__chips">
                {recentQueries.map(({ text }) => (
                  <button
                    key={text}
                    type="button"
                    onClick={() => applyExample(text)}
                    className="global-search-guide__chip"
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {hasQuery && !failed && answer ? (
            <GlobalSearchAnswerCard
              answer={answer}
              onSelectPlayer={handleAnswerSelectPlayer}
              onRoute={handleAnswerRoute}
            />
          ) : null}

          {failed ? (
            <p className="global-search__empty">
              Search is unavailable — the index could not be loaded.
            </p>
          ) : null}

          {hasQuery && !showGuide && !failed && !mergedGroups.length && !answer ? (
            <p className="global-search__empty">
              No matches for “{query.trim()}”.
            </p>
          ) : null}

          <div
            id="global-search-results"
            role="listbox"
            aria-label="Search results"
          >
            {!failed && (hasQuery ? !showGuide : true) && visibleGroups.map((group) => {
              const groupLabelId = `global-search-group-${group.kind}`;
              return (
                <div key={group.kind} className="global-search__group" role="group" aria-labelledby={groupLabelId}>
                  <div id={groupLabelId} className="global-search__group-label" role="presentation">{group.label}</div>
                  {group.results.map((entry) => {
                    flatCursor += 1;
                    const position = flatCursor;
                    return (
                      <div
                        key={`${entry.record.kind}:${entry.record.id}`}
                        data-active-shell={position === activeIndex ? 'true' : undefined}
                        onMouseMove={() => handlePointerMove(position)}
                      >
                        <GlobalSearchResultRow
                          id={`global-search-option-${position}`}
                          entry={entry}
                          active={position === activeIndex}
                          resolving={entry.record.id === resolvingId}
                          detail={position === activeIndex ? activeDetail : null}
                          darkMode={darkMode}
                          onSelect={handleSelect}
                          onRoute={(route) => runAction(entry, { route })}
                          focusedAction={position === activeIndex ? focusedAction : null}
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          {showGuide ? <GlobalSearchGuide onExample={applyExample} /> : null}
        </div>

        <div className="global-search__footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> to move</span>
          <span><kbd>↵</kbd> to open</span>
          {activeActions.length ? <span><kbd>→</kbd> for actions</span> : null}
          <span><kbd>esc</kbd> to close</span>
        </div>
      </div>
    </Modal>
  );
}
