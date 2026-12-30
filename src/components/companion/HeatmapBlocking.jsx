// The Heatmap's offensive line parts: the line details in the future-opponent
// dialog, and the dialog for one played game in a blocking stat view.
import { useEffect, useState } from 'react';
import { useOffensiveLine } from '../../hooks/useOffensiveLine.js';
import { CURRENT_SEASON, fetchCurrentRoster } from '../../utils/playerApi.js';
import { ordinal } from '../../utils/playerSeason/dashboardModel.js';
import { lineGameRate, lineStartersTitle, lineStarterStatus } from '../../utils/teamSeason/offensiveLineModel.js';
import PlayerStatusBadge from './PlayerStatusBadge.jsx';

function useCurrentRoster(team, enabled) {
  const [result, setResult] = useState({ team: null, roster: [] });
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    fetchCurrentRoster(team)
      .then((roster) => { if (!cancelled) setResult({ team, roster }); })
      .catch(() => { /* without a roster the grades still show */ });
    return () => { cancelled = true; };
  }, [team, enabled]);
  return enabled && result.team === team ? result.roster : [];
}

/** A team's blocking grades and which usual starters are out. With nothing to say it shows `emptyText`, or nothing. */
export function HeatmapLineDetails({ team, season, emptyText = null }) {
  const { status, data } = useOffensiveLine({ season, team });
  const current = Number(season) === CURRENT_SEASON;
  const roster = useCurrentRoster(team, current);
  const empty = emptyText ? <div className="companion-heatmap-blocking-empty" role="status">{emptyText}</div> : null;
  if (!data) return status === 'error' ? empty : null;
  const grades = [['pass', 'pass blocking'], ['run', 'run blocking']].map(([group, label]) => {
    const list = data.grades[group] ?? [];
    return { group, label, count: list.length, grade: list.find((entry) => entry.id === team) };
  }).filter((entry) => entry.grade);
  const starters = lineStarterStatus(data.starters, roster, { current, games: data.games });
  const out = starters.filter((starter) => starter.out);
  if (!grades.length && !out.length) return empty;
  return (
    <section className="companion-heatmap-line" aria-label={`${team} offensive line`}>
      {grades.length > 0 && (
        <dl className="companion-heatmap-line__grades">
          {grades.map(({ group, label, count, grade }) => (
            <div key={group}>
              <dt>{team} {label}</dt>
              <dd>
                <b aria-label={`Grade ${grade.letter}`}>{grade.letter}</b>
                <span>{ordinal(grade.r)} of {count}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {out.length > 0 && (
        <div className="companion-heatmap-line__out">
          <h3>{lineStartersTitle(starters, { current })}</h3>
          <ul>
            {out.map((starter) => (
              <li key={starter.id}>
                <span>{starter.player.displayName} <small>{starter.player.position}</small></span>
                <PlayerStatusBadge status={starter.status} localContrast={false} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

const fixed = (value, suffix = '') => (value == null ? '—' : `${value.toFixed(1)}${suffix}`);
const GAME_ROWS = [
  ['QB hit %', (game) => fixed(lineGameRate([game], 'ol_qb_hit'), '%')],
  ['QB hits', (game) => game.hits ?? '—'],
  ['Sacked', (game) => game.sacked],
  ['Dropbacks', (game) => game.dropbacks],
  ['Yards before contact per carry', (game) => fixed(lineGameRate([game], 'ol_before_contact'))],
  ['Runs stopped for a loss', (game) => game.stuffed],
  ['Carries', (game) => game.rushAtt],
];

/** Both teams' blocking numbers in one played game, away team first like the dialog title. */
export function HeatmapBlockingGame({ teams, week, blocking }) {
  const sides = teams.map((team) => ({ team, game: blocking?.[team]?.[week] })).filter((side) => side.game);
  if (!sides.length) return <div className="companion-heatmap-blocking-empty">No blocking data for this game.</div>;
  return (
    <table className="companion-heatmap-blocking-game">
      <thead>
        <tr><th scope="col"><span className="sr-only">Stat</span></th>{sides.map(({ team }) => <th key={team} scope="col">{team}</th>)}</tr>
      </thead>
      <tbody>
        {GAME_ROWS.map(([label, read]) => (
          <tr key={label}><th scope="row">{label}</th>{sides.map(({ team, game }) => <td key={team}>{read(game)}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}
