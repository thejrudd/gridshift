import { useEffect, useRef, useState } from 'react';
import { GROUP_TOOLTIP_MS } from '../../../utils/tooltipTiming.js';
import { filterScoringPlays } from '../../../utils/matchupReplay.js';
import { buildPlayPointsBreakdown } from '../../../utils/matchupPlayBreakdown.js';
import MatchupPlayPointsCard from './MatchupPlayPointsCard.jsx';

// The Matchups scoring plays list: newest first, up to the replay moment.
// Clicking a play rewinds the page to it. Rules: docs/Fantasy Live.md.

const POINTS_CARD_ID = 'matchup-play-points';

const SIDE_OPTIONS = [
  { id: 'all', label: 'Both' },
  { id: 'mine', label: 'Mine' },
  { id: 'opp', label: 'Theirs' },
];

// A combined row (two rostered players on one snap) breaks its points down
// per player, each section adding up to that player's share.
function buildRowPointsBreakdown(event, scoringSettings) {
  if (!event.contributors || event.contributors.length < 2) return buildPlayPointsBreakdown(event, scoringSettings);
  const sections = [...event.contributors]
    .sort((left, right) => (Number(right.pts) || 0) - (Number(left.pts) || 0))
    .map((contributor) => ({
      key: String(contributor.playerId),
      name: contributor.playerName,
      ...buildPlayPointsBreakdown({ ...contributor, play: event.play }, scoringSettings),
    }));
  return { rows: [], sections, total: event.sideGroups?.length > 1 ? null : Number(event.pts) || 0 };
}

function signed(value, digits = 2) {
  const numeric = Number(value) || 0;
  return `${numeric >= 0 ? '+' : '−'}${Math.abs(numeric).toFixed(digits)}`;
}

// Every play shows its change in your win chance: whole points from 1% up, a
// tenth below that (most single plays move it by less than 1%), and 0% when
// it did not move.
function formatSwing(value) {
  const magnitude = Math.abs(value);
  if (magnitude < 0.05) return 'Win 0%';
  return `Win ${signed(value, magnitude < 1 ? 1 : 0)}%`;
}

export default function MatchupScoringPlays({
  events,
  at,
  axis,
  side,
  bigOnly,
  bigPlayThreshold,
  selectedPlayId,
  onSideChange,
  onBigOnlyChange,
  onSelectPlay,
  scrollRequest = 0,
  sideColors,
  // True only during the page's reveal window: rows stagger in with the rest
  // of Matchups, and rows that mount later (scrubbing, new plays) do not move.
  revealing = false,
  // The league's scoring, for the per-play points breakdown.
  scoringSettings = null,
}) {
  const listRef = useRef(null);
  const handledScrollRef = useRef(scrollRequest);
  // `{ id, anchor, point }`: the play, the points cell the card sits under from
  // keyboard focus, and where the mouse opened it (the card then follows it).
  const [pointsTarget, setPointsTarget] = useState(null);
  const pointsOpenRef = useRef(null);
  const pointsTimerRef = useRef(null);
  // The pointer that started the current press: a touch or pen tap on the
  // points opens the card instead of replaying from the play.
  const pressPointerRef = useRef('mouse');
  // Every play up to live stays listed while replaying, so a selected play
  // never becomes a ceiling: the ones after the replay moment are dimmed and
  // still reachable by scrolling up.
  const shown = filterScoringPlays(
    events,
    { side, bigOnly, bigPlayThreshold, sideOf: (event) => event.side },
  ).slice().sort((left, right) => (Number(right.progress) || 0) - (Number(left.progress) || 0));
  const isAfter = (event) => at != null && Number(event.progress) > at + 1e-6;
  const soFar = at == null ? shown.length : shown.filter((event) => !isAfter(event)).length;

  // A selection made on the chart jumps the list to its row (centred, clear of
  // the sticky bars) when the Scoring plays tab is open. A click in the list
  // itself never moves the page.
  useEffect(() => {
    if (scrollRequest === handledScrollRef.current) return;
    handledScrollRef.current = scrollRequest;
    const list = listRef.current;
    if (!selectedPlayId || !list || list.closest('.is-inactive')) return;
    const row = list.querySelector(`[data-play-id="${CSS.escape(String(selectedPlayId))}"]`);
    row?.scrollIntoView({ block: 'center' });
  }, [scrollRequest, selectedPlayId]);

  // Points breakdown card. A mouse hover or keyboard focus opens it like every
  // Matchups hover card: gated on the event's pointer type (not a hover media
  // query), never by a tap's focus, and closed by a click or a scroll. Touch
  // and pen open it by tapping the play's points (togglePointsFromTap).
  const showPoints = (playId, row, point = null) => {
    globalThis.clearTimeout(pointsTimerRef.current);
    const target = { id: playId, anchor: row.querySelector('.matchup-play__points') ?? row, point };
    const open = () => {
      if (!row.isConnected) return;
      pointsOpenRef.current = playId;
      setPointsTarget(target);
    };
    if (point && shown.length > 1) {
      pointsOpenRef.current = null;
      setPointsTarget(null);
      pointsTimerRef.current = globalThis.setTimeout(open, GROUP_TOOLTIP_MS);
    } else {
      open();
    }
  };
  const hidePoints = () => {
    globalThis.clearTimeout(pointsTimerRef.current);
    pointsOpenRef.current = null;
    setPointsTarget(null);
  };
  // Touch and pen open the card on a tap of the play's points, at once and
  // under them; tapping them again (or anywhere else) closes it.
  const togglePointsFromTap = (playId, row) => {
    globalThis.clearTimeout(pointsTimerRef.current);
    if (pointsOpenRef.current === playId) {
      hidePoints();
      return;
    }
    pointsOpenRef.current = playId;
    setPointsTarget({ id: playId, anchor: row.querySelector('.matchup-play__points') ?? row, point: null, tapped: true });
  };
  useEffect(() => () => globalThis.clearTimeout(pointsTimerRef.current), []);
  useEffect(() => {
    const close = () => {
      globalThis.clearTimeout(pointsTimerRef.current);
      pointsOpenRef.current = null;
      setPointsTarget(null);
    };
    const closeOnOutsidePress = (pointer) => {
      if (!pointsTarget.anchor?.contains(pointer.target)) close();
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', closeOnEscape);
    globalThis.addEventListener('scroll', close, { capture: true, passive: true });
    if (pointsTarget?.tapped) globalThis.addEventListener('pointerdown', closeOnOutsidePress, { capture: true });
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      globalThis.removeEventListener('scroll', close, { capture: true });
      globalThis.removeEventListener('pointerdown', closeOnOutsidePress, { capture: true });
    };
  }, [pointsTarget]);
  // A filter change can take the hovered play out of the list.
  const pointsEvent = pointsTarget ? shown.find((event) => event.id === pointsTarget.id) ?? null : null;

  return (
    <section className="matchup-live-section" id="matchup-scoring-plays" data-panel="plays" aria-labelledby="matchup-scoring-plays-title">
      <div className="matchup-live-label">
        <h2 id="matchup-scoring-plays-title">Scoring plays</h2>
        <span className="matchup-live-label__scope">
          {at == null
            ? `${shown.length} ${shown.length === 1 ? 'play' : 'plays'}`
            : `${soFar} of ${shown.length} ${shown.length === 1 ? 'play' : 'plays'} so far`}
        </span>
        <div className="matchup-live-label__controls" role="group" aria-label="Filter plays">
          {SIDE_OPTIONS.map((option) => (
            <button key={option.id} type="button" className="matchup-live-chip" aria-pressed={side === option.id} onClick={() => onSideChange(option.id)}>
              {option.label}
            </button>
          ))}
          <button type="button" className="matchup-live-chip" aria-pressed={bigOnly} onClick={() => onBigOnlyChange(!bigOnly)}>
            Big plays
          </button>
        </div>
      </div>
      <ul className={`matchup-plays${revealing ? ' gridshift-reveal gridshift-reveal--auto' : ''}`} ref={listRef}>
        {shown.length === 0 && (
          <li className="matchup-plays__empty">{events.length ? 'No plays match these filters.' : 'No scoring plays yet.'}</li>
        )}
        {shown.map((event) => {
          const window = axis.windowAt(Number(event.progress));
          const selected = selectedPlayId === event.id;
          const after = isAfter(event);
          const negative = Number(event.pts) < 0;
          const sharedSides = event.sideGroups?.length > 1;
          const meta = [window?.label, event.glance?.clock, event.runningTotal != null && Number.isFinite(Number(event.runningTotal)) ? `${Number(event.runningTotal).toFixed(1)} total` : null]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={event.id}>
              <button
                type="button"
                className={`matchup-play${sharedSides ? ' matchup-play--shared' : ''}${selected ? ' is-selected' : ''}${after ? ' is-after' : ''}${negative && !sharedSides ? ' is-negative' : ''}${event.kind === 'td' ? ' is-td' : ''}`}
                style={{ '--matchup-play-side': sharedSides ? 'var(--color-signature)' : sideColors[event.side] }}
                data-play-id={event.id}
                aria-pressed={selected}
                aria-label={sharedSides ? `${event.description ?? ''}, ${event.sideGroups.map((part) => `${part.side === 'mine' ? 'Yours' : 'Theirs'}: ${part.playerName}, ${signed(part.pts)} points`).join(', ')}${after ? ', after this moment' : ''}. Replay from this play.` : `${event.playerName}, ${event.description ?? ''}, ${signed(event.pts)} points${after ? ', after this moment' : ''}. Replay from this play.`}
                aria-describedby={pointsEvent?.id === event.id ? POINTS_CARD_ID : undefined}
                onPointerDown={(pointer) => { pressPointerRef.current = pointer.pointerType; }}
                onClick={(click) => {
                  if (pressPointerRef.current !== 'mouse' && click.target.closest?.('.matchup-play__points')) {
                    togglePointsFromTap(event.id, click.currentTarget);
                    return;
                  }
                  hidePoints();
                  onSelectPlay(event.id, 'list');
                }}
                onPointerEnter={(pointer) => {
                  if (pointer.pointerType === 'mouse') showPoints(event.id, pointer.currentTarget, { x: pointer.clientX, y: pointer.clientY });
                }}
                onPointerLeave={(pointer) => { if (pointer.pointerType === 'mouse') hidePoints(); }}
                onFocus={(focus) => { if (focus.currentTarget.matches?.(':focus-visible')) showPoints(event.id, focus.currentTarget); }}
                onPointerCancel={hidePoints}
                onBlur={hidePoints}
              >
                <span className="matchup-play__main">
                  <span className="matchup-play__who">
                    {!sharedSides && <span className="matchup-play__name">{event.playerName}</span>}
                    <span className="matchup-play__desc">{event.description}</span>
                    {event.status === 'pending' && <span className="matchup-play__tag">Pending</span>}
                    {event.source === 'stat-update' && <span className="matchup-play__tag">Stat update</span>}
                  </span>
                  {sharedSides && <span className="matchup-play__sides">{event.sideGroups.map((part) => (
                    <span key={part.side} className={side !== 'all' && side !== part.side ? 'is-muted' : ''}>
                      <b>{part.side === 'mine' ? 'Yours' : 'Theirs'}</b> {part.playerName} <strong className={Number(part.pts) < 0 ? 'is-negative' : ''}>{signed(part.pts)}</strong>
                    </span>
                  ))}</span>}
                  <span className="matchup-play__meta">{meta}</span>
                </span>
                <span className="matchup-play__points">
                  {!sharedSides && <span className="matchup-play__points-value">{signed(event.pts)}</span>}
                  {Number.isFinite(Number(event.swingMine)) && (
                    <small>{formatSwing(Number(event.swingMine))}</small>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {pointsEvent && (
        <MatchupPlayPointsCard
          id={POINTS_CARD_ID}
          breakdown={buildRowPointsBreakdown(pointsEvent, scoringSettings)}
          anchor={pointsTarget.anchor}
          point={pointsTarget.point}
          accent={sideColors[pointsEvent.side]}
        />
      )}
    </section>
  );
}
