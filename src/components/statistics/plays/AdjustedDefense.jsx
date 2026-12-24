import { formatAdjusted, rankAdjusted } from '../../../utils/playTypes/playProfile.js';
import { ordinal } from '../../../utils/playerSeason/dashboardModel.js';
import { SectionHead } from '../player/DashboardParts.jsx';

const KINDS = [['all', 'Overall'], ['pass', 'Pass'], ['run', 'Run']];

/** All 32 defenses by opponent-adjusted play value; the page's own team is marked. */
export default function AdjustedDefense({ insights, team, teams = {} }) {
  const ranked = KINDS.map(([kind]) => new Map(rankAdjusted(insights, 'defense', kind).map((row) => [row.team, row])));
  return (
    <div className="player-dash-block">
      <SectionHead title="Adjusted defense" />
      <p className="player-dash-coverage">Every play against the league average for its down, distance, and field position, corrected for the opponents faced. A negative number is a better defense.</p>
      <div className="player-dash-table-wrap">
        <table className="player-dash-table adjusted-defense">
          <thead><tr><th scope="col">Defense</th>{KINDS.map(([kind, label]) => <th key={kind} scope="col">{label}</th>)}</tr></thead>
          <tbody>
            {[...ranked[0].keys()].map((abbr) => (
              <tr key={abbr} className={abbr === team ? 'is-me' : undefined}>
                <th scope="row"><span className="adjusted-defense__name">{teams[abbr]?.name ?? abbr}</span><span className="adjusted-defense__abbr">{abbr}</span></th>
                {ranked.map((rows, index) => {
                  const row = rows.get(abbr);
                  return <td key={KINDS[index][0]}>{formatAdjusted(row?.value)} <span className="player-dash-faint">{row ? ordinal(row.rank) : ''}</span></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
