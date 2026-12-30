import { useEffect, useMemo, useState } from 'react';
import { useFantasyStats } from '../../../context/SleeperContext';
import { getPositionFilterLabel } from '../../../utils/leaguePositions.js';
import { buildPlayoffPicture } from '../../../utils/nflPlayoffPicture.js';
import {
  buildPlayoffField,
  buildPlayoffRankings,
  buildRegularSeasonPoints,
  filterPlayoffRankings,
} from '../../../utils/playoffLeague/playoffLeagueModel.js';
import EmptyState from '../../ui/EmptyState.jsx';
import LoadingSwap from '../../ui/LoadingSwap.jsx';
import Section from '../../ui/Section.jsx';
import { SkeletonCard } from '../../ui/Skeleton.jsx';
import { CompanionPlayerMetric } from '../CompanionPlayerRow.jsx';
import { CompanionSearchField, CompanionSelectorButton, CompanionSelectorRail } from '../CompanionSelectorControls.jsx';
import { PlayoffPlayerRow } from './PlayoffLeagueParts.jsx';

const PAGE_SIZE = 50;

export default function PlayoffLeagueRankings({ league, teams, players, nflTeams, nflSchedule, onOpenPlayer }) {
  const { loadStatsForSeason } = useFantasyStats();
  const season = String(league.season);
  const [stats, setStats] = useState(null);
  const [failed, setFailed] = useState(false);
  const [position, setPosition] = useState('ALL');
  const [query, setQuery] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const ready = stats?.season === season;

  useEffect(() => {
    if (ready || failed) return undefined;
    let cancelled = false;
    loadStatsForSeason(season)
      .then((pkg) => { if (!cancelled) setStats({ season, weeklyStats: pkg?.weeklyStats ?? {} }); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [failed, loadStatsForSeason, ready, season]);

  const field = useMemo(() => (
    String(nflSchedule?.season) === season
      ? buildPlayoffField(buildPlayoffPicture({ teams: nflTeams, scheduleData: nflSchedule }))
      : null
  ), [nflSchedule, nflTeams, season]);
  const points = useMemo(
    () => (ready && players ? buildRegularSeasonPoints({ league, weeklyStats: stats.weeklyStats, players }) : null),
    [league, players, ready, stats],
  );
  const { filters, rows } = useMemo(
    () => buildPlayoffRankings({ league, points, players, teams, field }),
    [field, league, players, points, teams],
  );
  const visible = useMemo(
    () => filterPlayoffRankings(rows, { position, query, availableOnly }),
    [availableOnly, position, query, rows],
  );
  const drafted = teams.some((team) => team.playerCount > 0);

  const change = (setter) => (value) => {
    setter(value);
    setLimit(PAGE_SIZE);
  };

  if (failed) {
    return (
      <EmptyState
        title="Sleeper did not return player stats."
        action={<button type="button" className="playoff-button" onClick={() => setFailed(false)}>Try again</button>}
      />
    );
  }

  return (
    <Section title="Regular season" meta={field?.complete ? '14 playoff teams' : null}>
      <div className="playoff-filters">
        <CompanionSelectorRail ariaLabel="Position">
          {filters.map((filter) => (
            <CompanionSelectorButton key={filter} active={filter === position} onClick={() => change(setPosition)(filter)}>
              {getPositionFilterLabel(filter)}
            </CompanionSelectorButton>
          ))}
        </CompanionSelectorRail>
        <div className="playoff-filters__search">
          <CompanionSearchField
            value={query}
            onChange={(event) => change(setQuery)(event.target.value)}
            placeholder="Search players"
            inputProps={{ 'aria-label': 'Search players' }}
          />
          {drafted && (
            <CompanionSelectorButton
              active={availableOnly}
              aria-pressed={availableOnly}
              onClick={() => change(setAvailableOnly)(!availableOnly)}
            >
              Available
            </CompanionSelectorButton>
          )}
        </div>
      </div>
      <LoadingSwap
        loading={!points}
        className="playoff-list"
        skeletonClassName="playoff-list"
        skeleton={Array.from({ length: 8 }, (_, index) => <SkeletonCard key={index} height="68px" />)}
      >
        {visible.slice(0, limit).map((row) => (
          <PlayoffPlayerRow
            key={row.playerId}
            playerId={row.playerId}
            players={players}
            meta={drafted ? [row.owner?.name ?? 'Available'] : []}
            leading={<span className="playoff-rank">{row.rank}</span>}
            columns={[
              <CompanionPlayerMetric key="average" label="AVG" value={row.average.toFixed(1)} className="playoff-rankings__average" />,
              <CompanionPlayerMetric key="points" label="PTS" value={row.points.toFixed(1)} />,
            ]}
            onOpenPlayer={onOpenPlayer}
          />
        ))}
        {visible.length === 0 && <EmptyState title="No players match." />}
        {visible.length > limit && (
          <button type="button" className="playoff-button" onClick={() => setLimit(limit + PAGE_SIZE)}>Show more</button>
        )}
      </LoadingSwap>
    </Section>
  );
}
