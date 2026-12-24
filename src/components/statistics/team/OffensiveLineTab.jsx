import { useOffensiveLine } from '../../../hooks/useOffensiveLine.js';
import { ordinal } from '../../../utils/playerSeason/dashboardModel.js';
import { lineStarterStatus, MIN_GRADED_GAMES } from '../../../utils/teamSeason/offensiveLineModel.js';
import PlayerStatusBadge from '../../companion/PlayerStatusBadge.jsx';
import { RankStrips, SectionHead } from '../player/DashboardParts.jsx';
import { tipAttrs } from '../player/dashboardUi.js';
import { Avatar } from './TeamTop.jsx';

const GROUPS = [['pass', 'Pass blocking'], ['run', 'Run blocking']];
const GRADE_TIP = 'C is the middle of the league. The quarterback, running backs, and play calls affect these stats too.';

function BlockingGrade({ group, title, data, team, teamName }) {
  const grades = data.grades[group] ?? [];
  const me = grades.find((entry) => entry.id === team);
  const strips = data.metrics.filter((metric) => metric.group === group).map((metric) => ({
    ...metric,
    vals: metric.vals.map((entry) => ({ ...entry, n: entry.id, t: `${data.season}` })),
  }));
  return (
    <section className="player-dash-block" aria-label={title}>
      <SectionHead title={title} />
      {me && (
        <div className="team-dash-line-grade" {...tipAttrs(`${title} grade`, GRADE_TIP)}>
          <span className="team-dash-line-grade__letter" aria-label={`Grade ${me.letter}`}>{me.letter}</span>
          <span className="team-dash-line-grade__rank"><b>{ordinal(me.r)}</b> of {grades.length}</span>
        </div>
      )}
      <RankStrips ranks={strips} playerId={team} playerName={teamName} />
    </section>
  );
}

function Starters({ data, roster, current, onOpenPlayer }) {
  const starters = lineStarterStatus(data.starters, roster, { current });
  if (!starters.length) return null;
  const out = starters.filter((starter) => starter.out).length;
  const title = current ? `${out} of ${starters.length} usual starters out` : 'Usual starters';
  return (
    <section className="player-dash-block" aria-label={title}>
      <SectionHead title={title} />
      <ul className="team-dash-line-starters">
        {starters.map((starter) => {
          const name = starter.player?.displayName ?? starter.name;
          const body = (
            <>
              <Avatar espnId={starter.player?.id} name={name} size={28} />
              <span className="team-dash-depth-cell__name">{name}</span>
              {starter.player?.position && <small className="team-dash-depth-cell__number">{starter.player.position}</small>}
            </>
          );
          return (
            <li key={starter.id} className={starter.out ? 'is-out' : undefined}>
              {starter.player
                ? <button type="button" className="team-dash-depth-cell is-starter" aria-label={`${name}. Open player page`} onClick={() => onOpenPlayer(starter.player)}>{body}</button>
                : <span className="team-dash-depth-cell is-starter">{body}</span>}
              {starter.status && <PlayerStatusBadge status={starter.status} localContrast={false} />}
              <span className="team-dash-line-starters__games">{starter.starts} of {data.games} games</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Blocking grades with league ranks, and the usual starters with their injury status. */
export function OffensiveLineTab({ team, teamName, season, current, roster, onOpenPlayer }) {
  const { status, data, error } = useOffensiveLine({ season, team });
  if (status === 'loading') return <div className="player-dash-state" role="status">Loading the offensive line…</div>;
  if (status === 'error') return <div className="player-dash-state" role="status">{error}</div>;
  const graded = data.grades.pass?.some((entry) => entry.id === team);
  if (!graded && !data.starters.length) {
    return <div className="player-dash-state" role="status">Offensive line grades start after {MIN_GRADED_GAMES} games.</div>;
  }
  return (
    <div className="player-dash-panel team-dash-line">
      {graded ? (
        <div className="player-dash-grid">
          {GROUPS.map(([group, title]) => <BlockingGrade key={group} group={group} title={title} data={data} team={team} teamName={teamName} />)}
        </div>
      ) : <div className="player-dash-state" role="status">Offensive line grades start after {MIN_GRADED_GAMES} games.</div>}
      <Starters data={data} roster={roster} current={current} onOpenPlayer={onOpenPlayer} />
    </div>
  );
}
