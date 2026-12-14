import { PLAYOFF_MARKS, PLAYOFF_MARK_ORDER } from '../../../utils/nflPlayoffPicture';
import { getTeamName } from './standingsFormat';

// Shared team identity and playoff marks for Statistics Standings and the
// Playoff Picture. Formatting and row theming live in standingsFormat.js.

const teamLogo = (teamId) => `https://a.espncdn.com/i/teamlogos/nfl/500/${String(teamId).toLowerCase()}.png`;

export function PlayoffMark({ mark }) {
  if (!mark) return null;
  return (
    <abbr className="statistics-standings-mark" title={mark.label} aria-label={mark.label}>
      {mark.code}
    </abbr>
  );
}

export function PlayoffSeed({ seed }) {
  if (!seed) return null;
  return (
    <span className="statistics-standings-seed" title={`Seed ${seed}`} aria-label={`Seed ${seed}`}>
      {seed}
    </span>
  );
}

export function TeamIdentity({ team, compact, mark = null, seed = null }) {
  const name = getTeamName(team);
  return (
    <span className="statistics-standings-team">
      {team?.id && (
        <img
          src={teamLogo(team.id)}
          alt=""
          className="statistics-standings-team-logo"
          loading="lazy"
          decoding="async"
          onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }}
        />
      )}
      <span className="statistics-standings-team-copy">
        <span className="statistics-standings-team-line">
          <abbr className="statistics-standings-team-code" title={name}>{team?.id ?? 'TBD'}</abbr>
          <PlayoffMark mark={mark} />
        </span>
        {!compact && <span className="statistics-standings-team-name">{name}</span>}
      </span>
      <PlayoffSeed seed={seed} />
    </span>
  );
}

// Lists only the marks in use, so the key stays short. Touch screens have no
// hover title, so this key is how a mark is read on every device.
export function PlayoffMarkLegend({ marks = [], showSeed = false, leading = null, trailing = null }) {
  const used = new Set(marks.filter(Boolean).map((mark) => mark.id));
  const items = PLAYOFF_MARK_ORDER.filter((id) => used.has(id)).map((id) => PLAYOFF_MARKS[id]);
  if (!items.length && !showSeed && !leading && !trailing) return null;
  return (
    <ul className="statistics-standings-legend" aria-label="Playoff key">
      {leading}
      {showSeed && (
        <li>
          <span className="statistics-standings-seed" aria-hidden="true">1</span>
          <span>Playoff seed</span>
        </li>
      )}
      {items.map((mark) => (
        <li key={mark.id}>
          <span className="statistics-standings-mark" aria-hidden="true">{mark.code}</span>
          <span>{mark.label}</span>
        </li>
      ))}
      {trailing}
    </ul>
  );
}
