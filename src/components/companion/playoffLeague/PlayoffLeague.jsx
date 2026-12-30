import { useEffect, useMemo, useState } from 'react';
import { useFantasyStats } from '../../../context/SleeperContext';
import usePlayoffScores from '../../../hooks/usePlayoffScores.js';
import { getPlayoffLeagueMode, getPlayoffLeagueModeLabel } from '../../../utils/playoffLeague/playoffLeagueFormat.js';
import { buildPlayoffScoreboard } from '../../../utils/playoffLeague/playoffLeagueScores.js';
import EmptyState from '../../ui/EmptyState.jsx';
import { PageHeader } from '../../ui/Section.jsx';
import { SkeletonCard } from '../../ui/Skeleton.jsx';
import StatusBadge from '../../ui/StatusBadge.jsx';
import PlayoffLeagueDraft from './PlayoffLeagueDraft.jsx';
import { PlayoffLineup, PlayoffTeamAvatar } from './PlayoffLeagueParts.jsx';
import PlayoffLeagueRankings from './PlayoffLeagueRankings.jsx';
import { PlayoffMyTeam, PlayoffRoundSelector, PlayoffScoreboard, PlayoffScoresNotice } from './PlayoffLeagueScores.jsx';
import { formatDraftStart, resolvePlayoffLeagueView } from './playoffLeagueViews.js';

function DraftPending({ draft, onOpenDraft }) {
  const start = formatDraftStart(draft?.start_time);
  return (
    <EmptyState
      title={draft?.status === 'pre_draft' && start ? `Draft starts ${start}` : 'No players drafted yet'}
      action={<button type="button" className="playoff-button" onClick={onOpenDraft}>Open draft</button>}
    />
  );
}

/** Before the draft there are no players and no scores. */
function PlayoffTeamList({ teams }) {
  return (
    <ul className="playoff-list">
      {teams.map((team) => (
        <li key={team.rosterId} className={`playoff-team${team.isMine ? ' is-mine' : ''}`}>
          <div className="playoff-team__summary">
            <PlayoffTeamAvatar team={team} />
            <span className="playoff-team__identity">
              <strong>{team.name}</strong>
              {team.manager && team.manager !== team.name && <small>{team.manager}</small>}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function LoadingRows() {
  return (
    <div className="playoff-list" role="status" aria-label="Loading scores">
      {Array.from({ length: 6 }, (_, index) => <SkeletonCard key={index} height="68px" />)}
    </div>
  );
}

/** My Team and Scores share one round, one refresh, and one set of numbers. */
function PlayoffScoreViews({ view, league, teams, players, onOpenPlayer, scores }) {
  const [picked, setPicked] = useState(null);
  const [sortBy, setSortBy] = useState('total');
  const { data, currentRound } = scores;
  const isTeamView = view === 'team';
  const ready = Boolean(data && players);
  const currentBoard = useMemo(
    () => (ready ? buildPlayoffScoreboard({ league, teams, players, data, round: currentRound, sortBy }) : null),
    [currentRound, data, league, players, ready, sortBy, teams],
  );
  // A chopped team opens on the round it went out in, with its last lineup.
  const round = picked ?? (isTeamView ? currentBoard?.mine?.choppedRound : null) ?? currentRound;
  const board = useMemo(
    () => (!ready || round === currentRound
      ? currentBoard
      : buildPlayoffScoreboard({ league, teams, players, data, round, sortBy })),
    [currentBoard, currentRound, data, league, players, ready, round, sortBy, teams],
  );

  if (scores.failed) {
    return (
      <EmptyState
        title="Sleeper did not return scores."
        action={<button type="button" className="playoff-button" onClick={scores.retry}>Try again</button>}
      />
    );
  }
  if (!board) return <LoadingRows />;
  return (
    <>
      <PlayoffRoundSelector round={round} currentRound={currentRound} onChange={setPicked} />
      <PlayoffScoresNotice scores={scores} />
      {isTeamView
        ? <PlayoffMyTeam board={board} players={players} onOpenPlayer={onOpenPlayer} />
        : <PlayoffScoreboard board={board} sortBy={sortBy} onSortChange={setSortBy} players={players} onOpenPlayer={onOpenPlayer} />}
    </>
  );
}

const VIEW_TITLES = { scores: 'Scores', rankings: 'Rankings', draft: 'Draft' };

export default function PlayoffLeague({ data, view, onViewChange, onSwitchLeague, onOpenPlayer, nflTeams, nflSchedule }) {
  const { players, loadPlayers } = useFantasyStats();
  const { snapshot, error, teams, myTeam, retry } = data;
  const drafted = snapshot?.draft?.status === 'complete' || ['in_season', 'complete'].includes(snapshot?.league.status);
  const activeView = snapshot ? resolvePlayoffLeagueView(view, myTeam) : null;
  const isScoreView = activeView === 'team' || activeView === 'scores';
  const scores = usePlayoffScores(snapshot?.league, drafted && isScoreView);

  useEffect(() => {
    if (!players) void loadPlayers().catch(() => {});
  }, [loadPlayers, players]);

  if (error) {
    return (
      <EmptyState
        title={error.message}
        action={error.code === 'network'
          ? <button type="button" className="playoff-button" onClick={retry}>Try again</button>
          : <button type="button" className="playoff-button" onClick={onSwitchLeague}>Choose a league</button>}
      />
    );
  }

  if (!snapshot) {
    return (
      <div className="page-frame-readable playoff-page playoff-list" role="status" aria-label="Loading Playoff League">
        {Array.from({ length: 6 }, (_, index) => <SkeletonCard key={index} height="68px" />)}
      </div>
    );
  }

  const { league, draft, picks } = snapshot;
  const isTeamView = activeView === 'team';
  const shared = { players, onOpenPlayer };
  return (
    <div className="page-frame-readable playoff-page" data-testid="playoff-league">
      <PageHeader
        eyebrow={<>{`${league.name} · ${getPlayoffLeagueModeLabel(getPlayoffLeagueMode(league))}`} <StatusBadge kind="beta" size="sm" /></>}
        title={isTeamView ? myTeam.name : VIEW_TITLES[activeView]}
      />
      {drafted && isScoreView && <PlayoffScoreViews view={activeView} league={league} teams={teams} scores={scores} {...shared} />}
      {!drafted && isTeamView && (myTeam.playerCount > 0
        ? <PlayoffLineup team={myTeam} {...shared} />
        : <DraftPending draft={draft} onOpenDraft={() => onViewChange('draft')} />)}
      {!drafted && activeView === 'scores' && <PlayoffTeamList teams={teams} />}
      {activeView === 'rankings' && (
        <PlayoffLeagueRankings key={league.league_id} league={league} teams={teams} nflTeams={nflTeams} nflSchedule={nflSchedule} {...shared} />
      )}
      {activeView === 'draft' && <PlayoffLeagueDraft draft={draft} picks={picks} teams={teams} {...shared} />}
    </div>
  );
}
