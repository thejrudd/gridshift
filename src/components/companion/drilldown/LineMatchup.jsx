import { ordinal } from '../../../utils/playerSeason/dashboardModel.js';
import { separateMarkers, useChartWidth } from './drilldownChartUtils.js';
import LineStartersOut from '../LineStartersOut.jsx';

const NAMES = { pass: ['pass blocking', 'pass rush'], run: ['run blocking', 'run defense'] };
const MARKER_GAP = 58; // px between marker centers, so two tags never touch
const MARKER_INSET = 28; // px from the track's ends, half a tag

function RankTrack({ sides }) {
  const [ref, width] = useChartWidth();
  const span = width - 2 * MARKER_INSET;
  const spots = separateMarkers(
    sides.map(({ rank, count }) => MARKER_INSET + span * (count > 1 ? (count - rank) / (count - 1) : 0.5)),
    { gap: MARKER_GAP, min: MARKER_INSET, max: width - MARKER_INSET },
  );
  return (
    <div className="pdd-lm__track" ref={ref}>
      {sides.map(({ team, rank }, index) => (
        <span key={team} className={index ? 'is-front' : undefined} style={{ left: spots[index] }}>{team} {ordinal(rank)}</span>
      ))}
    </div>
  );
}

/* The player's offensive line beside the front it faces. `matchup` comes from
   buildLineMatchup; without grades only the starters who are out show. */
export default function LineMatchup({ matchup, starters, team, opponent }) {
  return (
    <>
      {matchup && (
        <>
          <dl className="pdd-lm__grades">
            {[[team, matchup.line], [opponent, matchup.front]].map(([name, grade], index) => (
              <div key={name}>
                <dt>{name} {NAMES[matchup.group][index]}</dt>
                <dd><b aria-label={`Grade ${grade.letter}`}>{grade.letter}</b> <span>{ordinal(grade.rank)} of {grade.count}</span></dd>
              </div>
            ))}
          </dl>
          <div className="pdd-lm__stats">
            {matchup.metrics.map(({ key, label, dp, suffix, line, front }) => (
              <div key={key} role="group" aria-label={label}>
                <div className="pdd-lm__stat">
                  <span>{label}</span>
                  <b className="pmd-num">{team} {line.value.toFixed(dp)}{suffix} · {opponent} {front.value.toFixed(dp)}{suffix}</b>
                </div>
                <RankTrack sides={[{ team, ...line }, { team: opponent, ...front }]} />
                <div className="pdd-lm__ends" aria-hidden="true"><span>Worst</span><span>Best</span></div>
              </div>
            ))}
          </div>
        </>
      )}
      <LineStartersOut starters={starters} team={team} />
    </>
  );
}
