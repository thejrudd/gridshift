import { useMemo } from 'react';
import useLeagueHistoryData from '../../hooks/useLeagueHistoryData.js';
import { buildFinalPlacements, buildSeasonStandings, normalizeSeasonBrackets } from '../../utils/leagueHistory.js';
import DataTable from '../ui/DataTable.jsx';
import Section, { PageHeader, SectionHeader } from '../ui/Section.jsx';
import LeagueHistoryIcon from './LeagueHistoryIcon.jsx';
import LeagueHistoryState from './LeagueHistoryState.jsx';
import useFantasyPlayoffPicture from '../../hooks/useFantasyPlayoffPicture.js';
import { FANTASY_PLAYOFF_MARKS } from '../../utils/fantasyPlayoffPicture.js';
import { Bracket, LockGlyph } from './LeagueBracket.jsx';
import LeaguePlayoffPicture from './LeaguePlayoffPicture.jsx';
import { formatScore, losersBracketPresentation, ordinal } from '../../utils/leagueBracketFormat.js';
import { getFantasyPlayoffFormat } from '../../utils/fantasyPlayoffFormat.js';

function formatGamesBack(value) {
  if (value == null || value <= 0) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function SectionHeading({ title, meta, icon, id }) {
  return <SectionHeader id={id} title={title} meta={meta} icon={icon && <LeagueHistoryIcon name={icon} size="sm" />} />;
}

function StandingRow({ row, playoffTeamCount, historical, divisionLeader, leagueMedianEnabled, onOpenRoster, race = null, gamesBack }) {
  const inPlayoffs = playoffTeamCount > 0 && row.seed <= playoffTeamCount;
  const locked = race?.lockedSeed != null && race.lockedSeed === row.seed;
  const markMeta = race?.mark ? FANTASY_PLAYOFF_MARKS[race.mark] : null;
  const seedClass = `league-seed${inPlayoffs ? ' is-playoff-seed' : ''}${divisionLeader ? ' is-division-leader' : ''}${locked ? ' is-locked' : ''}`;
  const seedLabel = [divisionLeader && 'Division leader', inPlayoffs && (historical ? 'Made playoffs' : 'Playoff spot'), locked && 'Seed locked'].filter(Boolean).join(', ');
  const canOpen = typeof onOpenRoster === 'function' && row.rosterId != null;
  const name = markMeta ? (
    <strong className="gs-text-row-title has-mark" title={row.teamName}>
      <span>{row.teamName}</span>
      <abbr className="league-standing-mark" title={markMeta.label} aria-label={markMeta.label}>{markMeta.symbol}</abbr>
    </strong>
  ) : <strong className="gs-text-row-title" title={row.teamName}>{row.teamName}</strong>;
  return (
    <tr className={inPlayoffs ? 'is-playoff-team' : ''}>
      <td className="is-center"><span className={seedClass} title={seedLabel || undefined} aria-label={seedLabel ? `Seed ${row.seed}, ${seedLabel}` : undefined}>{row.seed}{locked && <LockGlyph />}</span></td>
      <td className="is-start league-standing-team">
        {canOpen ? (
          <button type="button" className="league-standing-team__link" onClick={() => onOpenRoster(row.rosterId)} aria-label={`Open ${row.teamName} roster`}>
            {name}
            <small className="gs-text-secondary" title={row.managerName}>{row.managerName}</small>
          </button>
        ) : (
          <>
            {name}
            <small className="gs-text-secondary" title={row.managerName}>{row.managerName}</small>
          </>
        )}
      </td>
      <td className="is-center league-standing-record"><b>{row.wins}</b><span>-</span><em>{row.losses}</em>{row.ties > 0 && <><span>-</span><i>{row.ties}</i></>}</td>
      {leagueMedianEnabled && (
        <td className="is-center is-desktop-only league-standing-record" title="Record vs. weekly league median">
          <b>{row.medianWins ?? 0}</b><span>-</span><em>{row.medianLosses ?? 0}</em>{(row.medianTies ?? 0) > 0 && <><span>-</span><i>{row.medianTies}</i></>}
        </td>
      )}
      <td className="is-center is-desktop-only"><span className="league-standing-form" aria-label={`Recent form: ${row.recentForm.join(', ') || 'none'}`}>{row.recentForm.map((result, index) => <i key={`${result}-${index}`} className={`is-${result.toLowerCase()}`} title={result === 'W' ? 'Win' : result === 'L' ? 'Loss' : 'Tie'} />)}</span></td>
      {gamesBack !== undefined && <td className="is-center league-standing-gb">{formatGamesBack(gamesBack)}</td>}
      <td>{formatScore(row.pointsFor)}</td>
      <td className="is-desktop-only">{formatScore(row.pointsAgainst)}</td>
    </tr>
  );
}

function StandingsHead({ leagueMedianEnabled, showGamesBack }) {
  return (
    <thead>
      <tr>
        <th className="is-center">Seed</th>
        <th className="is-start">Team</th>
        <th className="is-center">Record</th>
        {leagueMedianEnabled && <th className="is-center is-desktop-only" title="Record vs. weekly league median">vs Med</th>}
        <th className="is-center is-desktop-only">Last 5</th>
        {showGamesBack && <th className="is-center"><abbr title="Games behind the last playoff seed">GB</abbr></th>}
        <th>PF</th>
        <th className="is-desktop-only">PA</th>
      </tr>
    </thead>
  );
}

function divisionLeaderId(division, multipleDivisions) {
  if (!multipleDivisions || !division.rows.length) return null;
  return division.rows.reduce((best, row) => (row.seed < best.seed ? row : best)).participantId;
}

/** One table for every division: a single sticky column header, with each
    division as a label row, so the header is never repeated down the page. */
function StandingsTable({ divisions, historical, playoffTeamCount, leagueMedianEnabled = false, onOpenRoster, race = null, gamesBackById = null }) {
  const multipleDivisions = divisions.length > 1;
  const showGamesBack = Boolean(gamesBackById);
  return (
    <DataTable className="league-standings-table is-combined" scrollClassName="league-standings-table-scroll is-combined">
      <StandingsHead leagueMedianEnabled={leagueMedianEnabled} showGamesBack={showGamesBack} />
      {divisions.map((division) => {
        const leaderId = divisionLeaderId(division, multipleDivisions);
        return (
          <tbody key={division.id}>
            {multipleDivisions && (
              <tr className="league-standings-division-row">
                {/* Same cell pattern as a data row, so the phone layout's
                    hidden desktop-only columns never widen this row. */}
                <th colSpan={2} scope="rowgroup" className="is-start">{division.label}</th>
                <td />
                {leagueMedianEnabled && <td className="is-desktop-only" />}
                <td className="is-desktop-only" />{showGamesBack && <td />}<td /><td className="is-desktop-only" />
              </tr>
            )}
            {division.rows.map((row) => (
              <StandingRow
                key={row.participantId}
                row={row}
                historical={historical}
                playoffTeamCount={playoffTeamCount}
                divisionLeader={row.participantId === leaderId}
                leagueMedianEnabled={leagueMedianEnabled}
                onOpenRoster={onOpenRoster}
                race={race?.get(row.participantId) ?? null}
                gamesBack={showGamesBack ? (gamesBackById.get(row.participantId) ?? null) : undefined}
              />
            ))}
          </tbody>
        );
      })}
    </DataTable>
  );
}

function StandingsLegend({ historical, showDivisionLeader, latestMedian = null }) {
  return (
    <div className="league-standings-legend">
      <span aria-hidden="true"><i className="league-seed is-playoff-seed" />{historical ? 'Made playoffs' : 'Playoff spot'}</span>
      {showDivisionLeader && <span aria-hidden="true"><i className="league-seed is-division-leader" />Division leader</span>}
      {latestMedian && (
        <span className="gs-text-secondary">
          Wk {latestMedian.week} median <strong>{formatScore(latestMedian.median)}</strong>
        </span>
      )}
    </div>
  );
}

function FinalPlacementRows({ rows }) {
  return (
    <div className="league-final-placements" data-testid="league-final-placements">
      {rows.map((row) => (
        <div className="league-final-placement" key={row.participantId}>
          <span className="league-final-placement__rank">{ordinal(row.placement)}</span>
          <span className="league-final-placement__team">
            <strong title={row.teamName}>{row.teamName}</strong>
            <small>{row.managerName}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

export default function CompanionStandings({ onOpenRoster = null, onOpenMatchup = null }) {
  const history = useLeagueHistoryData();
  const playoffs = useFantasyPlayoffPicture();
  const snapshot = history.snapshots?.find((entry) => String(entry.season) === history.season) ?? null;
  const historical = Boolean(snapshot?.completed);
  // The playoff picture belongs to the current season only; marks show once
  // the first team clinches or is eliminated.
  const livePlayoffs = !historical && playoffs.enabled && String(playoffs.snapshot?.season ?? '') === String(history.season);
  const picture = livePlayoffs && playoffs.picture?.visible ? playoffs.picture : null;
  const gamesBackById = useMemo(() => {
    if (picture?.phase !== 'race') return null;
    return new Map(picture.outside.map((row) => [row.participantId, row.gamesBack]));
  }, [picture]);
  // Always the regular-season table: playoff weeks never change it.
  const standings = useMemo(() => snapshot ? buildSeasonStandings(snapshot, { historical: true }) : null, [snapshot]);
  const brackets = useMemo(() => snapshot ? normalizeSeasonBrackets(snapshot) : null, [snapshot]);
  const finalPlacements = useMemo(
    () => historical && snapshot ? buildFinalPlacements(snapshot, brackets) : null,
    [brackets, historical, snapshot],
  );
  const hasStandings = Boolean(standings?.rows?.length && standings.throughWeek > 0);
  const format = useMemo(() => getFantasyPlayoffFormat(snapshot?.league), [snapshot]);
  const regularSeasonFinal = historical || Boolean(format && standings?.throughWeek >= format.regularSeasonWeeks);
  // Once the playoffs begin, the brackets lead and the table moves below them.
  const playoffsFirst = historical
    ? Boolean(brackets?.hasChampionship)
    : Boolean(format && playoffs.enabled && (regularSeasonFinal || Number(playoffs.currentWeek) >= format.playoffStart));
  // Wait for the bracket, so the table does not jump down when it arrives.
  const loading = history.loading || (!historical && playoffsFirst && playoffs.loading);
  const state = <LeagueHistoryState loading={loading} error={history.error} empty={!hasStandings} noun="Standings" season={history.season} priorSeasonCount={Math.max(0, history.eligibleLeagueHistory.length - 1)} onRetry={history.retry} />;
  if (loading || history.error || !hasStandings) {
    return <div className="league-history-page league-history-page--state" data-tour="league-standings-content">{state}</div>;
  }
  const playoffTeamCount = standings.playoffTeamCount || Math.min(4, standings.rows.length);
  const losersBracket = losersBracketPresentation(brackets?.losersBracketType);
  const legend = (
    <StandingsLegend
      historical={regularSeasonFinal}
      showDivisionLeader={standings.divisions.length > 1}
      latestMedian={standings.leagueMedianEnabled ? standings.latestMedian : null}
    />
  );
  const standingsTable = (
    <>
      {!playoffsFirst && legend}
      <StandingsTable
        divisions={standings.divisions}
        historical={regularSeasonFinal}
        playoffTeamCount={playoffTeamCount}
        leagueMedianEnabled={Boolean(standings.leagueMedianEnabled)}
        onOpenRoster={historical ? null : onOpenRoster}
        race={picture?.race ?? null}
        gamesBackById={gamesBackById}
      />
      {playoffsFirst && legend}
    </>
  );
  const regularSeason = playoffsFirst ? (
    <Section
      className="league-regular-season"
      headingId="league-regular-season-title"
      title="Regular season"
      meta={`Through Week ${standings.throughWeek}${standings.leagueMedianEnabled ? ' · Includes league median' : ''}`}
    >
      {standingsTable}
    </Section>
  ) : null;
  const showPicture = !historical && playoffs.enabled && String(history.season) === String(playoffs.snapshot?.season ?? history.season);
  return (
    <div className="league-history-page league-standings-page" data-tour="league-standings-content">
      <PageHeader
        eyebrow={playoffsFirst ? 'Playoffs' : historical ? 'Final table' : 'Frozen live table'}
        title={`${history.season} Standings`}
        description={playoffsFirst ? null : (
          <>
            Results through completed <strong>Week {standings.throughWeek}</strong>.
            {standings.leagueMedianEnabled ? ' Includes extra weekly matchup vs. league median.' : ''} In-progress scoring never changes this order.
          </>
        )}
      />
      {!playoffsFirst && <div>{standingsTable}</div>}
      {showPicture && (
        <LeaguePlayoffPicture data={playoffs} onOpenRoster={onOpenRoster} onOpenMatchup={onOpenMatchup}>
          {regularSeason}
        </LeaguePlayoffPicture>
      )}
      {historical && brackets?.hasChampionship && <Bracket title="Championship playoff" rows={brackets.championship} placementGames={brackets.championshipPlacement} champion />}
      {historical && brackets?.hasConsolation && <Bracket title={losersBracket.title} meta={losersBracket.meta} rows={brackets.consolation} toiletBowl={brackets.losersBracketType === 'toilet-bowl'} consolation={brackets.losersBracketType === 'consolation'} />}
      {historical && finalPlacements?.complete && (
        <Section className="league-final-placements-section" headingId="league-final-placements-title" title="Final placement" meta={`${finalPlacements.totalTeams}-team postseason finish`} icon={<LeagueHistoryIcon name="trophy" size="sm" />}>
          <FinalPlacementRows rows={finalPlacements.rows} />
        </Section>
      )}
      {!showPicture && regularSeason}
    </div>
  );
}
