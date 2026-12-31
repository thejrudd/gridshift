import { describeAllowedRank } from '../../../utils/defensiveScoringMatchup.js';

const percent = value => `${Math.round(value * 100)}%`;
const PLAY_NOUN = { QB: 'Play', RB: 'Play', WR: 'Target', TE: 'Target' };

function ProfileRows({ title, rows, opponent, noun }) {
  return (
    <div className="pdd-pp" role="table" aria-label={title}>
      <div className="pdd-pp__r pdd-pp__r--h" role="row">
        <span role="columnheader">{title}</span>
        <span role="columnheader">How often</span>
        <span role="columnheader">Pts per {noun.toLowerCase()}</span>
        <span role="columnheader">{opponent} allows</span>
        <span role="columnheader">{opponent} rank</span>
      </div>
      {rows.map(row => (
        <div className="pdd-pp__r" role="row" key={row.id}>
          <span role="rowheader">{row.label}</span>
          <span className="pdd-pp__b" role="cell">
            <i><b style={{ width: percent(row.share) }} /></i>
            <span className="pmd-num">{percent(row.share)}</span>
          </span>
          <span className="pdd-pp__v pmd-num" role="cell">{row.each == null ? '—' : row.each.toFixed(2)}</span>
          <span className="pdd-pp__v pmd-num" role="cell">{row.allowed == null ? '—' : row.allowed.toFixed(2)}</span>
          <span className="pdd-pp__k" role="cell">{describeAllowedRank(row.rank, row.teamCount) ?? '—'}</span>
        </div>
      ))}
    </div>
  );
}

/* What the player does, beside what this week's opponent allows on the same
   plays. The facts stand alone when no play types are available. */
export default function PlayProfile({ facts, profile, opponent, position }) {
  return (
    <>
      <dl className="pdd-pf">
        {facts.map(fact => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd className="pmd-num">{fact.value}</dd>
          </div>
        ))}
      </dl>
      {profile && <ProfileRows title={`${PLAY_NOUN[position]} type`} rows={profile.rows} opponent={opponent} noun={PLAY_NOUN[position]} />}
      {profile?.looks.length > 0 && <ProfileRows title="Situation" rows={profile.looks} opponent={opponent} noun={PLAY_NOUN[position]} />}
    </>
  );
}
