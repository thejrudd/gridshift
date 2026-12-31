// The Heatmap's offensive line parts: the line details in the future-opponent
// dialog, and the dialog for one played game in a blocking stat view.
import { useLineStarters, useOffensiveLine } from '../../hooks/useOffensiveLine.js';
import { ordinal } from '../../utils/playerSeason/dashboardModel.js';
import { lineGameRate } from '../../utils/teamSeason/offensiveLineModel.js';
import LineStartersOut from './LineStartersOut.jsx';

/** A team's blocking grades and which usual starters are out. `emptyText` also turns on the loading and error text. */
export function HeatmapLineDetails({ team, season, emptyText = null }) {
  const { data, error } = useOffensiveLine({ season, team });
  const starters = useLineStarters({ season, team, data });
  const message = (text) => (emptyText ? <div className="companion-heatmap-blocking-empty" role="status">{text}</div> : null);
  if (!data) return message(error ?? 'Loading offensive line grades…');
  const grades = [['pass', 'pass blocking'], ['run', 'run blocking']].map(([group, label]) => {
    const list = data.grades[group] ?? [];
    return { group, label, count: list.length, grade: list.find((entry) => entry.id === team) };
  }).filter((entry) => entry.grade);
  if (!grades.length && !starters.some((starter) => starter.out)) return message(emptyText);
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
      <LineStartersOut starters={starters} />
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
