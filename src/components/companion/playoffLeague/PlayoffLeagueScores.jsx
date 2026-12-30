import { useState } from 'react';
import { PLAYOFF_LEAGUE_MODES } from '../../../utils/playoffLeague/playoffLeagueFormat.js';
import { formatPlayoffPoints } from '../../../utils/playoffLeague/playoffLeagueScores.js';
import { POSTSEASON_ROUNDS } from '../../../utils/nflPostseason.js';
import { PlayoffLineup, PlayoffTeamAvatar } from './PlayoffLeagueParts.jsx';
import { formatDraftStart, formatOrdinal, getPlayoffTeamStatus, getRoundLabel } from './playoffLeagueViews.js';

function Segments({ label, items, value, onChange }) {
  return (
    <div className="playoff-segments" role="group" aria-label={label}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          className="gs-focusable"
          aria-label={item.label}
          aria-pressed={item.value === value}
          disabled={item.disabled}
          onClick={() => onChange(item.value)}
        >
          {item.shortLabel ? (
            <>
              <span className="playoff-segments__long">{item.label}</span>
              <span className="playoff-segments__short" aria-hidden="true">{item.shortLabel}</span>
            </>
          ) : item.label}
        </button>
      ))}
    </div>
  );
}

/** Rounds that have not opened yet cannot be chosen. */
export function PlayoffRoundSelector({ round, currentRound, onChange }) {
  return (
    <Segments
      label="Playoff round"
      value={round}
      onChange={onChange}
      items={POSTSEASON_ROUNDS.map((entry) => ({
        value: entry.round,
        label: entry.label,
        shortLabel: entry.round === 3 ? 'Conf.' : null,
        disabled: entry.round > currentRound,
      }))}
    />
  );
}

export function PlayoffScoresNotice({ scores }) {
  if (!scores.stale) return null;
  const time = scores.updatedAt && new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(scores.updatedAt));
  return <p className="playoff-notice" role="status">{time ? `Scores from ${time}. Updates are delayed.` : 'Updates are delayed.'}</p>;
}

function PlayerCounts({ row, board }) {
  if (row.state === 'earlier') return <>{`Chopped in ${getRoundLabel(row.choppedRound)}`}</>;
  if (row.state === 'chopped') return <>Chopped</>;
  if (row.state === 'champion') return <>Champion</>;
  if (row.state === 'through') return <>Through</>;
  const parts = [];
  if (row.live > 0) parts.push(<span key="live" className="playoff-live">{`${row.live} live`}</span>);
  if (row.toPlay > 0) parts.push(<span key="play">{`${row.toPlay} to play`}</span>);
  if (parts.length === 0 && board.mode === PLAYOFF_LEAGUE_MODES.points && row.playerCount > 0) {
    parts.push(<span key="in">{`${row.stillIn} of ${row.playerCount} still in`}</span>);
  }
  if (row.estimated) parts.push(<span key="estimated">Estimated</span>);
  return parts;
}

function CutBar({ row, board }) {
  if (!board.line) return null;
  const width = (value) => `${Math.max(0, Math.min(100, (value / (board.maxPoints * 1.06)) * 100))}%`;
  return (
    <span className={`playoff-bar is-${row.state}${row.team.isMine ? ' is-mine' : ''}`} aria-hidden="true">
      <span className="playoff-bar__fill" style={{ width: width(row.points) }} />
      <span className="playoff-bar__line" style={{ left: width(board.line.score) }} />
    </span>
  );
}

function RowScore({ row, board, sortBy }) {
  if (board.mode === PLAYOFF_LEAGUE_MODES.chopped) {
    return (
      <>
        <strong>{formatPlayoffPoints(row.points)}</strong>
        {row.margin != null && <small>{`${formatPlayoffPoints(row.margin, { signed: true })} to cut`}</small>}
      </>
    );
  }
  const byRound = sortBy === 'round';
  return (
    <>
      <strong>{formatPlayoffPoints(byRound ? row.points : row.total)}</strong>
      <small>{byRound ? `${formatPlayoffPoints(row.total)} total` : `${formatPlayoffPoints(row.points, { signed: true })} this round`}</small>
    </>
  );
}

function getDivider(board) {
  if (!board.line) return `Chopped in ${getRoundLabel(board.round)}`;
  const { score, cut, final } = board.line;
  return `Cut line ${formatPlayoffPoints(score)} · ${final ? `Bottom ${cut} pending` : `Bottom ${cut} in danger`}`;
}

function ScoreRow({ row, board, sortBy, open, onToggle, players, onOpenPlayer }) {
  const { team } = row;
  const panelId = `playoff-team-${team.rosterId}`;
  const inDanger = ['danger', 'pending', 'chopped'].includes(row.state);
  const content = (
    <>
      <span className="playoff-team__rank">{row.rank ?? '–'}</span>
      <PlayoffTeamAvatar team={team} />
      <span className="playoff-team__identity">
        <strong>{team.name}</strong>
        <small><PlayerCounts row={row} board={board} /></small>
      </span>
      <span className="playoff-team__score"><RowScore row={row} board={board} sortBy={sortBy} /></span>
      <CutBar row={row} board={board} />
      {row.playerCount > 0 && (
        <svg className="playoff-team__chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      )}
    </>
  );
  return (
    <li
      className={`playoff-team${team.isMine ? ' is-mine' : ''}${inDanger ? ' is-danger' : ''}`}
      data-state={row.state ?? undefined}
      data-testid="playoff-score-row"
    >
      {row.playerCount > 0 ? (
        <button type="button" className="playoff-team__summary is-score gs-focusable" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
          {content}
        </button>
      ) : <div className="playoff-team__summary is-score">{content}</div>}
      {/* Photos load only for an open team. */}
      {open && row.playerCount > 0 && (
        <div id={panelId} className="playoff-team__panel">
          <PlayoffLineup team={row} players={players} onOpenPlayer={onOpenPlayer} headingAs="h3" />
        </div>
      )}
    </li>
  );
}

const SORTS = [{ value: 'total', label: 'Total points' }, { value: 'round', label: 'This round' }];

export function PlayoffScoreboard({ board, sortBy, onSortChange, players, onOpenPlayer }) {
  const [openIds, setOpenIds] = useState(() => new Set());
  const toggle = (rosterId) => setOpenIds((current) => {
    const next = new Set(current);
    if (!next.delete(rosterId)) next.add(rosterId);
    return next;
  });
  const isPoints = board.mode !== PLAYOFF_LEAGUE_MODES.chopped;
  const start = !board.started && formatDraftStart(Date.parse(board.games.firstKickoff));
  const status = board.mine ? getPlayoffTeamStatus(board.mine, board) : null;
  const renderRow = (row) => (
    <ScoreRow
      key={row.team.rosterId}
      row={row}
      board={board}
      sortBy={sortBy}
      open={openIds.has(row.team.rosterId)}
      onToggle={() => toggle(row.team.rosterId)}
      players={players}
      onOpenPlayer={onOpenPlayer}
    />
  );
  const mineRank = isPoints ? board.mine?.totalRank : board.mine?.rank;
  return (
    <>
      {(status || start || !isPoints) && (
        <div className="playoff-summary" data-testid="playoff-summary">
          {status && mineRank != null && board.started && <strong className="playoff-summary__rank">{formatOrdinal(mineRank)}</strong>}
          <span>
            {status && <strong>{status}</strong>}
            {start && <strong>{`Starts ${start}`}</strong>}
            {!isPoints && <small>{`${board.teamsLeft} teams left`}</small>}
          </span>
        </div>
      )}
      {isPoints && <Segments label="Sort teams by" items={SORTS} value={sortBy} onChange={onSortChange} />}
      <ul className="playoff-list playoff-scoreboard">
        {board.rows.map((row, index) => (
          index === board.dividerIndex
            ? [<li key="cut" className="playoff-cut" data-testid="playoff-cut"><span>{getDivider(board)}</span></li>, renderRow(row)]
            : renderRow(row)
        ))}
        {board.earlier.length > 0 && <li key="earlier" className="playoff-cut is-earlier"><span>Chopped earlier</span></li>}
        {board.earlier.map(renderRow)}
      </ul>
    </>
  );
}

export function PlayoffMyTeam({ board, players, onOpenPlayer }) {
  const row = board.mine;
  const isPoints = board.mode !== PLAYOFF_LEAGUE_MODES.chopped;
  const start = !board.started && formatDraftStart(Date.parse(board.games.firstKickoff));
  const status = getPlayoffTeamStatus(row, board);
  const rank = isPoints ? row.totalRank : row.rank;
  const place = board.started && rank != null ? `${formatOrdinal(rank)} of ${board.rows.length}` : null;
  return (
    <>
      <div className="playoff-hero" data-testid="playoff-hero">
        <span className="playoff-hero__text">
          <strong>{[place, status].filter(Boolean).join(' · ') || (start && `Starts ${start}`)}</strong>
          <small><PlayerCounts row={row} board={board} /></small>
        </span>
        <span className="playoff-hero__points">{formatPlayoffPoints(isPoints ? row.total : row.points)}</span>
        <CutBar row={row} board={board} />
        {board.line && <small className="playoff-hero__cut">{`Cut line ${formatPlayoffPoints(board.line.score)}`}</small>}
      </div>
      {isPoints && board.round > 1 && (
        <dl className="playoff-facts">
          {row.roundScores.map((points, index) => (
            <div key={getRoundLabel(index + 1)}>
              <dt className="gs-text-meta">{getRoundLabel(index + 1)}</dt>
              <dd>{formatPlayoffPoints(points)}</dd>
            </div>
          ))}
        </dl>
      )}
      <PlayoffLineup team={row} players={players} onOpenPlayer={onOpenPlayer} />
    </>
  );
}
