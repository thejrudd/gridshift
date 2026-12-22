// Shared fantasy playoff bracket: League Standings (finished seasons) and
// the current-season playoff picture (projected, set, and live brackets).
import { useRef } from 'react';
import useHorizontalScrollCue from '../../hooks/useHorizontalScrollCue.js';
import HorizontalScrollCue from '../HorizontalScrollCue.jsx';
import { SectionHeader } from '../ui/Section.jsx';
import LeagueHistoryIcon from './LeagueHistoryIcon.jsx';
import { formatScore, ordinal } from '../../utils/leagueBracketFormat.js';

function SectionHeading({ title, meta, icon }) {
  return <SectionHeader title={title} meta={meta} icon={icon && <LeagueHistoryIcon name={icon} size="sm" />} />;
}

const STATUS_LABELS = { set: 'Set', projected: 'Projected', live: 'Live', final: 'Final' };

// Optional current-season decoration for one team row: a clinch mark, a seed
// lock, and a button that opens the team. Finished-season brackets pass none.
function TeamCell({ team, decorate, onOpenTeam, fallback }) {
  const meta = team && decorate ? decorate(team) : null;
  const name = (
    <>
      <strong title={team?.teamName ?? undefined} className={meta?.mark ? 'has-mark' : undefined}>
        <span>{team?.teamName ?? 'TBD'}</span>
        {meta?.mark && <abbr className="league-bracket-matchup__mark" title={meta.markLabel} aria-label={meta.markLabel}>{meta.mark}</abbr>}
      </strong>
      <small>{team?.managerName ?? fallback}</small>
    </>
  );
  if (team?.rosterId != null && typeof onOpenTeam === 'function') {
    return (
      <button type="button" className="league-bracket-matchup__team league-bracket-matchup__team-button" onClick={() => onOpenTeam(team)} aria-label={`Open ${team.teamName}`}>
        {name}
      </button>
    );
  }
  return <span className="league-bracket-matchup__team">{name}</span>;
}

export function LockGlyph({ label = null }) {
  return (
    <svg
      className="league-bracket-lock"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label ?? undefined}
      aria-hidden={label ? undefined : 'true'}
    >
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function SeedCell({ seed, team, decorate }) {
  const locked = Boolean(team && decorate?.(team)?.locked);
  return (
    <span className={`league-bracket-matchup__seed${locked ? ' is-locked' : ''}`} title={locked ? 'Seed locked' : undefined}>
      {locked && <LockGlyph label="Seed locked" />}
      {seed ?? '—'}
    </span>
  );
}

function matchupSides(matchup, preserveOrder = false) {
  const sides = [
    { team: matchup.team1, seed: matchup.team1Seed, score: matchup.team1Score },
    { team: matchup.team2, seed: matchup.team2Seed, score: matchup.team2Score },
  ];
  return preserveOrder
    ? sides
    : sides.sort((left, right) => (left.seed ?? Number.POSITIVE_INFINITY) - (right.seed ?? Number.POSITIVE_INFINITY));
}

function toiletBowlOutcome(matchup) {
  if (matchup.team1Score == null || matchup.team2Score == null || matchup.team1Score === matchup.team2Score) {
    return matchup.winner ?? matchup.loser ?? null;
  }
  return matchup.team1Score < matchup.team2Score ? matchup.team1 : matchup.team2;
}

function isToiletBowlFinal(matchup) {
  const outcome = toiletBowlOutcome(matchup);
  return Boolean(outcome?.id && matchup.winner?.id && outcome.id === matchup.winner.id);
}

function sortBracketMatchups(matchups, { toiletBowl = false, terminal = false } = {}) {
  return [...matchups].sort((left, right) => {
    if (toiletBowl && terminal) {
      const placementOrder = (right.placement ?? Number.NEGATIVE_INFINITY) - (left.placement ?? Number.NEGATIVE_INFINITY);
      if (placementOrder) return placementOrder;
      const leftMain = Number(isToiletBowlFinal(left));
      const rightMain = Number(isToiletBowlFinal(right));
      if (leftMain !== rightMain) return rightMain - leftMain;
    } else if (terminal && left.placement != null && right.placement != null && left.placement !== right.placement) {
      return left.placement - right.placement;
    }
    const leftSeed = Math.min(left.team1Seed ?? Number.POSITIVE_INFINITY, left.team2Seed ?? Number.POSITIVE_INFINITY);
    const rightSeed = Math.min(right.team1Seed ?? Number.POSITIVE_INFINITY, right.team2Seed ?? Number.POSITIVE_INFINITY);
    return leftSeed - rightSeed || left.id.localeCompare(right.id);
  });
}

function orderRoundsByProgression(roundEntries, toiletBowl = false) {
  const ordered = roundEntries.map(([round, matchups], index) => [
    round,
    sortBracketMatchups(matchups, { toiletBowl, terminal: index === roundEntries.length - 1 }),
  ]);
  for (let roundIndex = ordered.length - 2; roundIndex >= 0; roundIndex -= 1) {
    const current = ordered[roundIndex][1];
    const next = ordered[roundIndex + 1][1];
    const remaining = new Set(current);
    const progressionOrder = [];

    next.forEach((nextMatchup) => {
      [nextMatchup.team1Source, nextMatchup.team2Source].forEach((source) => {
        if (!source?.matchupId) return;
        const feeder = current.find((matchup) => remaining.has(matchup) && matchup.id === source.matchupId);
        if (!feeder) return;
        progressionOrder.push(feeder);
        remaining.delete(feeder);
      });
    });

    ordered[roundIndex][1] = [...progressionOrder, ...current.filter((matchup) => remaining.has(matchup))];
  }
  return ordered;
}

function BracketMatch({ matchup, title, final = false, minor = false, winnerLabel = '', toiletBowl = false, preserveOrder = toiletBowl, decorate = null, onOpenTeam = null }) {
  if (matchup.isBye) {
    return (
      <article className="league-bracket-matchup is-bye">
        <div className="league-bracket-matchup__bye-row">
          <SeedCell seed={matchup.team1Seed} team={matchup.team1} decorate={decorate} />
          <TeamCell team={matchup.team1} decorate={decorate} onOpenTeam={onOpenTeam} fallback="Awaiting result" />
          <span className="league-bracket-matchup__bye">BYE</span>
        </div>
      </article>
    );
  }
  const sides = matchupSides(matchup, preserveOrder);
  const outcome = toiletBowl ? toiletBowlOutcome(matchup) : matchup.winner;
  const status = matchup.status ? STATUS_LABELS[matchup.status] : null;
  return (
    <article className={`league-bracket-matchup${final ? ' is-final' : ''}${minor ? ' is-minor' : ''}${matchup.winner ? ' has-result' : ''}${matchup.status ? ` is-${matchup.status}` : ''}`}>
      {winnerLabel && outcome && (
        <div className={`league-champion-banner${toiletBowl ? ' is-toilet-bowl' : ''}`}>
          {toiletBowl
            ? <span className="league-toilet-bowl-glyph" aria-hidden="true">🚽</span>
            : <LeagueHistoryIcon name="trophy" tone="signature" variant="medallion" />}
          <span><small>{winnerLabel}</small><strong title={outcome.teamName}>{outcome.teamName}</strong></span>
        </div>
      )}
      {(title || status) && (
        <span className="league-bracket-matchup__cap">
          {title}
          {status && <span className={`league-bracket-matchup__status is-${matchup.status}`}>{status}</span>}
        </span>
      )}
      {sides.map((side, index) => {
        const winner = side.team?.id && side.team.id === outcome?.id;
        return (
          <div key={side.team?.id ?? index} className={winner ? 'is-winner' : ''}>
            <SeedCell seed={side.seed} team={side.team} decorate={decorate} />
            <TeamCell team={side.team} decorate={decorate} onOpenTeam={onOpenTeam} fallback={matchup.pendingLabel ?? (matchup.status === 'projected' || matchup.status === 'set' ? 'To be decided' : 'Awaiting result')} />
            <span className="league-bracket-matchup__score">{formatScore(side.score)}</span>
          </div>
        );
      })}
    </article>
  );
}

// "· Weeks 15–16" for a two-week round, "· Week 15" otherwise.
function roundWeekLabel(matchup) {
  const weeks = matchup?.weeks;
  if (Array.isArray(weeks) && weeks.length > 1) return ` · Weeks ${weeks[0]}–${weeks[weeks.length - 1]}`;
  return matchup?.week ? ` · Week ${matchup.week}` : '';
}

function collectBracketAncestors(rows, finalMatch) {
  const rowsById = new Map(rows.map((matchup) => [matchup.id, matchup]));
  const ids = new Set();
  const visit = (matchup) => {
    if (!matchup?.id || ids.has(matchup.id)) return;
    ids.add(matchup.id);
    [matchup.team1Source, matchup.team2Source].forEach((source) => visit(rowsById.get(source?.matchupId)));
  };
  visit(finalMatch);
  return ids;
}

function BracketGrid({ rows, allRounds, gridColumns, finalMatch = null, champion = false, toiletBowl = false, consolation = false, thirdPlace = null, placementLane = false, decorate = null, onOpenTeam = null }) {
  const rounds = new Map();
  rows.forEach((matchup) => {
    if (!rounds.has(matchup.round)) rounds.set(matchup.round, []);
    rounds.get(matchup.round).push(matchup);
  });
  const roundEntries = [...rounds.entries()].sort(([left], [right]) => left - right);
  const orderedRounds = orderRoundsByProgression(roundEntries, toiletBowl);
  const totalRows = Math.max(2, ...orderedRounds.map(([, matchups]) => matchups.length * 2));
  const lastRoundColumn = 1 + (allRounds.length - 1) * 2;
  const cells = [];

  orderedRounds.forEach(([round, matchups], roundIndex) => {
    const absoluteRoundIndex = allRounds.indexOf(round);
    const column = 1 + absoluteRoundIndex * 2;
    const matchSpan = Math.max(1, Math.floor(totalRows / Math.max(1, matchups.length)));
    if (!placementLane) {
      const roundName = absoluteRoundIndex === allRounds.length - 1
        ? toiletBowl || consolation ? 'Finals' : 'Championship'
        : absoluteRoundIndex === allRounds.length - 2
          ? toiletBowl ? `Round ${round}` : 'Semifinals'
          : `Round ${round}`;
      cells.push(
        <span className="league-bracket-round__label" key={`${round}-label`} style={{ gridColumn: column, gridRow: 1 }}>
          {roundName}{roundWeekLabel(matchups[0])}
        </span>,
      );
    }
    matchups.forEach((matchup, matchupIndex) => {
      const isFinal = matchup === finalMatch;
      cells.push(
        <div
          className="league-bracket-cell"
          data-bracket-matchup={matchup.id}
          data-bracket-lane={placementLane ? 'placement' : 'main'}
          data-bracket-round={matchup.round}
          key={matchup.id}
          style={{ gridColumn: column, gridRow: `${2 + matchupIndex * matchSpan} / span ${matchSpan}` }}
        >
          <BracketMatch
            matchup={matchup}
            final={isFinal}
            minor={Boolean(matchup.placement) && !isFinal}
            title={matchup.placement && !isFinal ? `${ordinal(matchup.placement)} place${matchup.week ? ` · Week ${matchup.week}` : ''}` : ''}
            winnerLabel={isFinal ? (toiletBowl ? 'Toilet Bowl winner' : champion ? 'League champion' : consolation ? 'Consolation winner' : '') : ''}
            toiletBowl={toiletBowl && !placementLane}
            preserveOrder={toiletBowl}
            decorate={decorate}
            onOpenTeam={onOpenTeam}
          />
        </div>,
      );
    });
    if (roundIndex < orderedRounds.length - 1) {
      const nextMatchups = orderedRounds[roundIndex + 1][1];
      const connectorSpan = Math.max(1, Math.floor(totalRows / Math.max(1, nextMatchups.length)));
      const currentMatchupIds = new Set(matchups.map((matchup) => matchup.id));
      const drawnPairs = new Set();
      nextMatchups.forEach((matchup, matchupIndex) => {
        const feederMatchupIds = [matchup.team1Source, matchup.team2Source]
          .map((source) => source?.matchupId)
          .filter((matchupId) => matchupId && currentMatchupIds.has(matchupId));
        const feederCount = feederMatchupIds.length;
        if (feederCount === 0) return;
        // Two games can feed two places (their winners and their losers). Lines
        // for both would overlap, so only the first place gets them.
        const feederKey = [...feederMatchupIds].sort().join(',');
        if (feederCount === 2 && drawnPairs.has(feederKey)) return;
        drawnPairs.add(feederKey);
        const feederCenters = feederMatchupIds
          .map((id) => matchups.findIndex((candidate) => candidate.id === id))
          .map((index) => ((index * matchSpan + matchSpan / 2) / totalRows) * 100)
          .sort((left, right) => left - right);
        const sourceCenter = feederCount === 1 ? feederCenters[0] : null;
        const targetCenter = ((matchupIndex * connectorSpan + connectorSpan / 2) / totalRows) * 100;
        const offsetSingleFeeder = sourceCenter != null && Math.abs(sourceCenter - targetCenter) > 0.01;
        // The plain pair connector spans the target's own rows with its ends a
        // quarter in. Rounds of uneven size need the real card positions.
        const quarter = (connectorSpan / totalRows) * 25;
        const offsetPair = feederCount === 2 && (Math.abs(feederCenters[0] - (targetCenter - quarter)) > 0.01
          || Math.abs(feederCenters[1] - (targetCenter + quarter)) > 0.01);
        const connectorClass = offsetSingleFeeder
          ? ` is-single-offset ${sourceCenter < targetCenter ? 'is-source-above' : 'is-source-below'}`
          : offsetPair ? ' is-pair-offset' : feederCount < 2 ? ' is-straight' : '';
        const connectorStyle = offsetPair ? {
          gridColumn: column + 1,
          gridRow: `2 / span ${totalRows}`,
          '--rail-top': `${feederCenters[0]}%`,
          '--rail-height': `${feederCenters[1] - feederCenters[0]}%`,
          '--rail-target': `${targetCenter}%`,
          // Level with a feeder, the line starts at that card.
          '--rail-start': feederCenters.some((center) => Math.abs(center - targetCenter) < 0.01) ? '0%' : '55%',
        } : offsetSingleFeeder
          ? {
            gridColumn: column + 1,
            gridRow: `2 / span ${totalRows}`,
            '--rail-top': `${Math.min(sourceCenter, targetCenter)}%`,
            '--rail-height': `${Math.abs(sourceCenter - targetCenter)}%`,
            '--rail-target': `${targetCenter}%`,
          }
          : { gridColumn: column + 1, gridRow: `${2 + matchupIndex * connectorSpan} / span ${connectorSpan}` };
        cells.push(
          <span
            aria-hidden="true"
            className={`league-bracket-connector${connectorClass}`}
            data-source-matchups={feederMatchupIds.join(',')}
            data-target-matchup={matchup.id}
            key={`${round}-connector-${matchup.id}`}
            style={connectorStyle}
          />,
        );
      });
    }
  });

  if (champion && thirdPlace) {
    cells.push(
      <div className="league-bracket-cell league-bracket-third" key="third-place" style={{ gridColumn: lastRoundColumn, gridRow: totalRows + 2 }}>
        <BracketMatch matchup={thirdPlace} title={`Third place${thirdPlace.week ? ` · Week ${thirdPlace.week}` : ''}`} minor decorate={decorate} onOpenTeam={onOpenTeam} />
      </div>,
    );
  }

  return (
    <div
      className={`league-bracket-layout${placementLane ? ' is-placement-lane' : ''}${orderedRounds.length === 1 ? ' has-one-round' : ''}`}
      style={{ gridTemplateColumns: gridColumns, gridTemplateRows: `auto repeat(${totalRows}, minmax(52px, 1fr)) auto` }}
    >
      {cells}
    </div>
  );
}

// `placementGames` are games outside the title path, such as 5th place in the
// championship bracket. A lower bracket sorts out its own.
export function Bracket({ title, rows, placementGames = [], champion = false, toiletBowl = false, consolation = false, meta = 'Verified Sleeper bracket', decorate = null, onOpenTeam = null, children = null }) {
  const viewportRef = useRef(null);
  const thirdPlace = champion ? rows.find((matchup) => matchup.placement === 3) ?? null : null;
  const bracketRows = rows.filter((matchup) => matchup !== thirdPlace);
  const allRounds = [...new Set(bracketRows.map((matchup) => matchup.round))].sort((left, right) => left - right);
  const terminalRound = allRounds.at(-1);
  const terminalMatches = sortBracketMatchups(
    bracketRows.filter((matchup) => matchup.round === terminalRound),
    { toiletBowl, terminal: true },
  );
  // A consolation bracket's final decides its best place: the lowest
  // placement number in the last round.
  const consolationFinal = consolation
    ? terminalMatches
      .filter((matchup) => matchup.placement != null)
      .sort((left, right) => left.placement - right.placement)[0] ?? null
    : null;
  const finalMatch = toiletBowl
    ? terminalMatches.find(isToiletBowlFinal) ?? terminalMatches[0] ?? null
    : consolationFinal
      ?? bracketRows.find((matchup) => matchup.placement === 1)
      ?? terminalMatches.find((matchup) => matchup.winner)
      ?? null;
  // Lower brackets narrow to their final; the other games form the placement lane.
  const splitLanes = (toiletBowl || consolation) && finalMatch != null;
  const mainIds = splitLanes ? collectBracketAncestors(bracketRows, finalMatch) : new Set(bracketRows.map((matchup) => matchup.id));
  // Every first-round game plays for the final, also when a re-seeded bracket
  // has no links between its rounds.
  if (splitLanes) bracketRows.filter((matchup) => matchup.round === allRounds[0]).forEach((matchup) => mainIds.add(matchup.id));
  const mainRows = bracketRows.filter((matchup) => mainIds.has(matchup.id));
  const placementRows = splitLanes ? bracketRows.filter((matchup) => !mainIds.has(matchup.id)) : placementGames;
  const gridColumns = allRounds.map((_, index) => (
    index === allRounds.length - 1
      ? 'minmax(var(--league-bracket-card-width), 1.05fr)'
      : 'minmax(var(--league-bracket-card-width), 1fr)'
  )).join(' 36px ');
  const minimumWidth = `calc(${allRounds.map(() => 'var(--league-bracket-card-width)').join(' + ')} + ${Math.max(0, allRounds.length - 1) * 36}px)`;
  const scrollCue = useHorizontalScrollCue(viewportRef, [minimumWidth, placementRows.length]);

  return (
    <section className="gs-section league-bracket-section">
      <SectionHeading title={title} meta={meta} icon="trophy" />
      {children}
      <div className="league-bracket-viewport-shell">
        <div ref={viewportRef} className="league-bracket-viewport">
          <div className="league-bracket-stack" style={{ minWidth: minimumWidth }}>
            <BracketGrid
              rows={mainRows}
              allRounds={allRounds}
              gridColumns={gridColumns}
              finalMatch={finalMatch}
              champion={champion}
              toiletBowl={toiletBowl}
              consolation={consolation}
              thirdPlace={thirdPlace}
              decorate={decorate}
              onOpenTeam={onOpenTeam}
            />
            {placementRows.length > 0 && (
              <div className="league-bracket-placement">
                <span className="league-bracket-placement__label">Placement games</span>
                <BracketGrid rows={placementRows} allRounds={allRounds} gridColumns={gridColumns} toiletBowl={toiletBowl} placementLane decorate={decorate} onOpenTeam={onOpenTeam} />
              </div>
            )}
          </div>
        </div>
        <HorizontalScrollCue
          left={scrollCue.left}
          right={scrollCue.right}
          targetRef={viewportRef}
          label={`${title} bracket`}
          className="horizontal-scroll-cue--league-bracket"
        />
      </div>
    </section>
  );
}
