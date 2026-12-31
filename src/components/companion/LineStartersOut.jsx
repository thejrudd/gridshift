import { lineStartersTitle } from '../../utils/teamSeason/offensiveLineModel.js';
import PlayerStatusBadge from './PlayerStatusBadge.jsx';

/** The usual starting linemen who are out, or nothing. `team` names the line when two teams are on screen. */
export default function LineStartersOut({ starters, team = null }) {
  const out = starters.filter((starter) => starter.out);
  if (!out.length) return null;
  return (
    <div className="companion-line-out">
      <h4>{team && `${team}: `}{lineStartersTitle(starters)}</h4>
      <ul>
        {out.map((starter) => (
          <li key={starter.id}>
            <span>{starter.player.displayName} <small>{starter.player.position}</small></span>
            <PlayerStatusBadge status={starter.status} localContrast={false} />
          </li>
        ))}
      </ul>
    </div>
  );
}
