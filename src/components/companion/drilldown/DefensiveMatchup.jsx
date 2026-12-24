import { describeAllowedRank } from '../../../utils/defensiveScoringMatchup.js';
import { RankStrip } from './DrilldownCharts.jsx';
import { fmt } from './drilldownChartUtils.js';

/* One played week of a team defense or IDP player: points by scoring group,
   each stat behind them, and how generous that opponent is. */
export function DefensiveWeekBreakdown({ week, opponent, points, groups, rank, teamCount, poolLabel }) {
  const allows = describeAllowedRank(rank, teamCount);
  return (
    <div className="pdd-dw" role="region" aria-label={`Week ${week} points breakdown`}>
      {groups.map(group => (
        <div className="pdd-dw__g" key={group.id}>
          <i style={{ background: group.color }} />
          <span className="pdd-dw__l">{group.label}</span>
          <span className="pdd-dw__v pmd-num">{fmt(group.pts)}</span>
          {group.rows.map(row => (
            <div className="pdd-dw__r" key={row.key}>
              <span>{row.label}{row.count != null && ` × ${Number(row.count.toFixed(1))}`}</span>
              <span className="pmd-num">{fmt(row.pts)}</span>
            </div>
          ))}
        </div>
      ))}
      <div className="pdd-dw__t">
        <span>
          <b>Week {week} vs {opponent}</b>
          {allows && <span className="pdd-dw__c">{opponent} allows the {allows} pts to {poolLabel}</span>}
        </span>
        <b className="pmd-num">{fmt(points)}</b>
      </div>
    </div>
  );
}

/* The player's average in each scoring group beside how much this week's
   opponent allows there. */
export function DefensiveGroupRanks({ groups, teamCount, opponent, poolLabel }) {
  return (
    <div className="pdd-dg">
      {groups.map((group) => {
        const allows = describeAllowedRank(group.rank, teamCount);
        return (
          <div className="pdd-dg__g" key={group.id}>
            <i style={{ background: group.color }} />
            <span className="pdd-dw__l">{group.label} <span className="pdd-dg__a pmd-num">{group.average == null ? '—' : fmt(group.average)}</span></span>
            <span className="pdd-dg__k pmd-num">{allows ?? (group.rare ? 'Too rare to rank' : '')}</span>
            {allows && <RankStrip rank={group.rank} teamCount={teamCount} ariaLabel={`${opponent} allows the ${allows} ${group.label.toLowerCase()} points to ${poolLabel}.`} />}
          </div>
        );
      })}
    </div>
  );
}
