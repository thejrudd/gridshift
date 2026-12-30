import { useEffect, useState } from 'react';
import { useFantasyStats } from '../../../context/SleeperContext';
import { getPlayoffLeagueMode, getPlayoffLeagueModeLabel } from '../../../utils/playoffLeague/playoffLeagueFormat.js';
import EmptyState from '../../ui/EmptyState.jsx';
import { PageHeader } from '../../ui/Section.jsx';
import { SkeletonCard } from '../../ui/Skeleton.jsx';
import PlayoffLeagueDraft from './PlayoffLeagueDraft.jsx';
import { PlayoffLineup, PlayoffTeamAvatar } from './PlayoffLeagueParts.jsx';
import PlayoffLeagueRankings from './PlayoffLeagueRankings.jsx';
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

function PlayoffTeamList({ teams, players, onOpenPlayer }) {
  const [openIds, setOpenIds] = useState(() => new Set());
  const toggle = (rosterId) => setOpenIds((current) => {
    const next = new Set(current);
    if (!next.delete(rosterId)) next.add(rosterId);
    return next;
  });

  return (
    <ul className="playoff-list">
      {teams.map((team) => {
        const open = openIds.has(team.rosterId);
        const panelId = `playoff-team-${team.rosterId}`;
        const identity = (
          <>
            <PlayoffTeamAvatar team={team} />
            <span className="playoff-team__identity">
              <strong>{team.name}</strong>
              {team.manager && team.manager !== team.name && <small>{team.manager}</small>}
            </span>
          </>
        );
        return (
          <li key={team.rosterId} className={`playoff-team${team.isMine ? ' is-mine' : ''}`}>
            {team.playerCount > 0 ? (
              <button
                type="button"
                className="playoff-team__summary gs-focusable"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => toggle(team.rosterId)}
              >
                {identity}
                <svg className="playoff-team__chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>
            ) : <div className="playoff-team__summary">{identity}</div>}
            {/* Photos load only for an open team. */}
            {open && (
              <div id={panelId} className="playoff-team__panel">
                <PlayoffLineup team={team} players={players} onOpenPlayer={onOpenPlayer} headingAs="h3" />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const VIEW_TITLES = { scores: 'Scores', rankings: 'Rankings', draft: 'Draft' };

export default function PlayoffLeague({ data, view, onViewChange, onSwitchLeague, onOpenPlayer, nflTeams, nflSchedule }) {
  const { players, loadPlayers } = useFantasyStats();
  const { snapshot, error, teams, myTeam, retry } = data;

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
  const activeView = resolvePlayoffLeagueView(view, myTeam);
  const isTeamView = activeView === 'team';
  const shared = { players, onOpenPlayer };
  return (
    <div className="page-frame-readable playoff-page" data-testid="playoff-league">
      <PageHeader
        eyebrow={`${league.name} · ${getPlayoffLeagueModeLabel(getPlayoffLeagueMode(league))}`}
        title={isTeamView ? myTeam.name : VIEW_TITLES[activeView]}
      />
      {isTeamView && (myTeam.playerCount > 0
        ? <PlayoffLineup team={myTeam} {...shared} />
        : <DraftPending draft={draft} onOpenDraft={() => onViewChange('draft')} />)}
      {activeView === 'scores' && <PlayoffTeamList teams={teams} {...shared} />}
      {activeView === 'rankings' && (
        <PlayoffLeagueRankings key={league.league_id} league={league} teams={teams} nflTeams={nflTeams} nflSchedule={nflSchedule} {...shared} />
      )}
      {activeView === 'draft' && <PlayoffLeagueDraft draft={draft} picks={picks} teams={teams} {...shared} />}
    </div>
  );
}
