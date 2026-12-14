import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import { buildPlayoffPicture, PLAYOFF_CONFERENCES, PLAYOFF_SEED_COUNT } from '../utils/nflPlayoffPicture';
import { SCHEDULE_GAME_WINDOW_MS } from '../utils/scheduleResultsPolling';
import { getStartedScheduleWeeks } from '../utils/seasonScheduleResults';
import { formatRecord, getStandingRowStyle, getTeamName } from './statistics/standings/standingsFormat';
import { PlayoffMark, PlayoffMarkLegend } from './statistics/standings/standingsShared';

// Full two-sided bracket when the page has room for seven columns; below
// that, one conference at a time with the rounds stacked.
const FULL_BRACKET_MIN_WIDTH = 1000;
// Results load after the page opens; wait this long before calling them
// unavailable, so a fresh load does not flash the failure message.
const RESULTS_GRACE_MS = 10_000;

const teamLogo = (teamId) => `https://a.espncdn.com/i/teamlogos/nfl/500/${String(teamId).toLowerCase()}.png`;

function useContainerWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  // Measured before paint, so a wide page never flashes the stacked layout.
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    setWidth(node.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function formatGamesBack(value) {
  if (value == null) return '';
  if (value <= 0) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function LockIcon({ label = null }) {
  return (
    <svg
      className="statistics-playoffs-lock"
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

function MatchupTag({ set }) {
  return set
    ? <span className="statistics-playoffs-tag statistics-playoffs-tag--set">Set</span>
    : <span className="statistics-playoffs-tag">Projected</span>;
}

function TeamCard({ row, darkMode, onOpenSchedule, flip = false, showName = false }) {
  const name = getTeamName(row.team);
  const seedLabel = row.seedLocked ? `Seed ${row.seed}, clinched` : `Seed ${row.seed}`;
  return (
    <button
      type="button"
      className={`statistics-playoffs-card${flip ? ' statistics-playoffs-card--flip' : ''}`}
      style={getStandingRowStyle(row.team, darkMode)}
      aria-label={`${seedLabel}. ${name}, ${formatRecord(row.wins, row.losses, row.ties)}. View schedule`}
      onClick={() => onOpenSchedule?.(row.teamId)}
    >
      <span className="statistics-playoffs-card-seed" aria-hidden="true">
        {row.seedLocked && <LockIcon />}
        {row.seed}
      </span>
      <img
        src={teamLogo(row.teamId)}
        alt=""
        className="statistics-playoffs-card-logo"
        loading="lazy"
        decoding="async"
        onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }}
      />
      <span className="statistics-playoffs-card-copy">
        <span className="statistics-playoffs-card-code">
          {row.teamId}
          <PlayoffMark mark={row.mark} />
        </span>
        {showName && <span className="statistics-playoffs-card-name">{name}</span>}
      </span>
      <span className="statistics-playoffs-card-record">{formatRecord(row.wins, row.losses, row.ties)}</span>
    </button>
  );
}

function Slot({ children }) {
  return <div className="statistics-playoffs-slot">{children}</div>;
}

function RoundLabel({ children, tone = null }) {
  return <h3 className={`statistics-playoffs-label${tone ? ` statistics-playoffs-label--${tone}` : ''}`}>{children}</h3>;
}

function LockedCount({ count }) {
  return (
    <span className="statistics-playoffs-locked">
      <LockIcon />
      {count} of {PLAYOFF_SEED_COUNT} seeds locked
    </span>
  );
}

function Banner({ complete }) {
  return (
    <div className="statistics-playoffs-banner">
      <span className="statistics-playoffs-banner-chip">{complete ? 'Final' : 'Projected'}</span>
      <span>
        {complete
          ? 'The regular season is over. These seeds are final.'
          : 'If the regular season ended today. Seeds lock as teams clinch; the bracket is final after Week 18.'}
      </span>
    </div>
  );
}

function WildCardGame({ game, cardProps, flip = false }) {
  return (
    <li
      className={`statistics-playoffs-game${flip ? ' statistics-playoffs-game--flip' : ''}`}
      aria-label={`${getTeamName(game.away.team)} at ${getTeamName(game.home.team)}, ${game.set ? 'set' : 'projected'}`}
    >
      <MatchupTag set={game.set} />
      <TeamCard row={game.away} flip={flip} {...cardProps} />
      <TeamCard row={game.home} flip={flip} {...cardProps} />
    </li>
  );
}

function ByeEntry({ conference, cardProps, flip = false, showName = false }) {
  if (!conference.bye) return null;
  return (
    <div className={`statistics-playoffs-bye${flip ? ' statistics-playoffs-bye--flip' : ''}`}>
      <span className="statistics-playoffs-bye-label">Bye</span>
      <TeamCard row={conference.bye} flip={flip} showName={showName} {...cardProps} />
    </div>
  );
}

function DivisionalRound({ conference, cardProps, flip = false }) {
  return (
    <>
      <div className="statistics-playoffs-pair">
        <Slot>Lowest seed left</Slot>
        {conference.bye ? <TeamCard row={conference.bye} flip={flip} {...cardProps} /> : <Slot>1 seed</Slot>}
      </div>
      <div className="statistics-playoffs-pair">
        <Slot>Wild Card winner</Slot>
        <Slot>Wild Card winner</Slot>
      </div>
    </>
  );
}

function ChampionshipRound() {
  return (
    <div className="statistics-playoffs-pair">
      <Slot>Divisional winner</Slot>
      <Slot>Divisional winner</Slot>
    </div>
  );
}

function HuntRow({ row, onOpenSchedule }) {
  const name = getTeamName(row.team);
  return (
    <li>
      <button
        type="button"
        className="statistics-playoffs-hunt-row"
        aria-label={`${name}, ${formatRecord(row.wins, row.losses, row.ties)}, ${formatGamesBack(row.gamesBack)} games back. View schedule`}
        onClick={() => onOpenSchedule?.(row.teamId)}
      >
        <img src={teamLogo(row.teamId)} alt="" className="statistics-playoffs-hunt-logo" loading="lazy" decoding="async" />
        <span className="statistics-playoffs-hunt-code">{row.teamId}<PlayoffMark mark={row.mark} /></span>
        <span className="statistics-playoffs-hunt-record">{formatRecord(row.wins, row.losses, row.ties)}</span>
        <span className="statistics-playoffs-hunt-gb">{formatGamesBack(row.gamesBack)}</span>
      </button>
    </li>
  );
}

function HuntGroup({ title, rows, onOpenSchedule }) {
  if (!rows.length) return null;
  return (
    <div className="statistics-playoffs-hunt-group">
      <div className="statistics-playoffs-hunt-head">
        <RoundLabel>{title}</RoundLabel>
        <abbr className="statistics-playoffs-hunt-gb-head" title="Games behind the 7 seed">GB</abbr>
      </div>
      <ul className="statistics-playoffs-hunt-list">
        {rows.map((row) => <HuntRow key={row.teamId} row={row} onOpenSchedule={onOpenSchedule} />)}
      </ul>
    </div>
  );
}

function HuntSection({ conference, onOpenSchedule, title = null }) {
  const { bubble, hunt, eliminated } = conference;
  if (!bubble.length && !hunt.length && !eliminated.length) return null;
  return (
    <section className="statistics-playoffs-hunt" aria-label={`${conference.id} teams outside the seeds`}>
      {title && <h2 className="statistics-playoffs-conference-title">{title}</h2>}
      <HuntGroup title="On the bubble" rows={bubble} onOpenSchedule={onOpenSchedule} />
      <HuntGroup title="In the hunt" rows={hunt} onOpenSchedule={onOpenSchedule} />
      {eliminated.length > 0 && (
        <div className="statistics-playoffs-hunt-group">
          <RoundLabel>Eliminated</RoundLabel>
          <ul className="statistics-playoffs-eliminated">
            {eliminated.map((row) => (
              <li key={row.teamId} className="statistics-playoffs-eliminated-chip">
                <img src={teamLogo(row.teamId)} alt="" loading="lazy" decoding="async" />
                <abbr title={getTeamName(row.team)}>{row.teamId}</abbr>
                <PlayoffMark mark={row.mark} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function FullBracket({ afc, nfc, cardProps }) {
  const side = (conference, flip) => {
    const columns = [
      (
        <div key="wc" className="statistics-playoffs-round">
          <RoundLabel>Wild Card</RoundLabel>
          <ol className="statistics-playoffs-round-body">
            <li><ByeEntry conference={conference} cardProps={cardProps} flip={flip} /></li>
            {conference.wildCardGames.map((game) => (
              <WildCardGame key={game.id} game={game} cardProps={cardProps} flip={flip} />
            ))}
          </ol>
        </div>
      ),
      (
        <div key="div" className="statistics-playoffs-round">
          <RoundLabel>Divisional</RoundLabel>
          <div className="statistics-playoffs-round-body">
            <DivisionalRound conference={conference} cardProps={cardProps} flip={flip} />
          </div>
        </div>
      ),
      (
        <div key="conf" className="statistics-playoffs-round">
          <RoundLabel>{conference.id} Championship</RoundLabel>
          <div className="statistics-playoffs-round-body"><ChampionshipRound /></div>
        </div>
      ),
    ];
    return flip ? columns.reverse() : columns;
  };

  return (
    <>
      <div className="statistics-playoffs-heads">
        <div className="statistics-playoffs-head">
          <h2 className="statistics-playoffs-conference-title">{afc.id}</h2>
          <LockedCount count={afc.lockedSeeds} />
        </div>
        <div className="statistics-playoffs-head statistics-playoffs-head--flip">
          <h2 className="statistics-playoffs-conference-title">{nfc.id}</h2>
          <LockedCount count={nfc.lockedSeeds} />
        </div>
      </div>
      <div className="statistics-playoffs-bracket">
        {side(afc, false)}
        <div className="statistics-playoffs-round statistics-playoffs-final">
          <RoundLabel tone="final">Super Bowl</RoundLabel>
          <Slot>AFC champion</Slot>
          <span className="statistics-playoffs-vs" aria-hidden="true">VS</span>
          <Slot>NFC champion</Slot>
        </div>
        {side(nfc, true)}
      </div>
    </>
  );
}

function ConferenceBracket({ conference, cardProps }) {
  const cards = { ...cardProps, showName: true };
  return (
    <section className="statistics-playoffs-stack" aria-label={`${conference.id} bracket`}>
      <div className="statistics-playoffs-stack-head">
        <RoundLabel>Wild Card</RoundLabel>
        <LockedCount count={conference.lockedSeeds} />
      </div>
      <ByeEntry conference={conference} cardProps={cards} showName />
      <ol className="statistics-playoffs-stack-games">
        {conference.wildCardGames.map((game) => (
          <WildCardGame key={game.id} game={game} cardProps={cards} />
        ))}
      </ol>
      <RoundLabel>Divisional</RoundLabel>
      <div className="statistics-playoffs-stack-divisional">
        <DivisionalRound conference={conference} cardProps={cardProps} />
      </div>
      <RoundLabel>{conference.id} Championship</RoundLabel>
      <ChampionshipRound />
    </section>
  );
}

function ConferenceSwitch({ value, onChange }) {
  return (
    <div className="statistics-playoffs-switch" role="tablist" aria-label="Conference">
      {PLAYOFF_CONFERENCES.map((id) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          className={`statistics-playoffs-switch-tab${value === id ? ' active' : ''}`}
          onClick={() => onChange(id)}
        >
          {id}
        </button>
      ))}
    </div>
  );
}

function BracketKey({ marks, showGamesBack = false }) {
  return (
    <PlayoffMarkLegend
      marks={marks}
      leading={(
        <li>
          <span className="statistics-playoffs-key-lock"><LockIcon /></span>
          <span>Seed clinched</span>
        </li>
      )}
      trailing={(
        <>
          <li>
            <MatchupTag set />
            <span>Matchup final</span>
          </li>
          {showGamesBack && (
            <li>
              <span className="statistics-playoffs-hunt-gb-head" aria-hidden="true">GB</span>
              <span>Games behind the 7 seed</span>
            </li>
          )}
        </>
      )}
    />
  );
}

export default function StatisticsPlayoffPicture({ teams = [], scheduleData = {}, onOpenSchedule }) {
  const { darkMode } = useTheme();
  const [rootRef, width] = useContainerWidth();
  const [selectedConference, setSelectedConference] = useState(PLAYOFF_CONFERENCES[0]);
  const [openedAt] = useState(() => Date.now());
  const [graceOver, setGraceOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGraceOver(true), RESULTS_GRACE_MS);
    return () => clearTimeout(timer);
  }, []);
  const picture = useMemo(() => buildPlayoffPicture({ teams, scheduleData }), [teams, scheduleData]);
  const conferences = PLAYOFF_CONFERENCES
    .map((id) => picture.conferences[id])
    .filter((conference) => conference?.seeds?.length === PLAYOFF_SEED_COUNT);

  let body;
  if (conferences.length !== PLAYOFF_CONFERENCES.length) {
    body = <div className="statistics-playoffs-empty" role="status">The playoff picture is not available.</div>;
  } else if (picture.completedGames === 0) {
    // A Week 1 game that should be final by now means the results failed to
    // load, not that the season has not started.
    const resultsDue = getStartedScheduleWeeks(scheduleData, openedAt - SCHEDULE_GAME_WINDOW_MS).length > 0;
    body = (
      <div className="statistics-playoffs-empty" role="status">
        {!resultsDue
          ? 'The playoff picture starts after Week 1.'
          : (graceOver ? 'Game results are not available right now.' : 'Loading game results…')}
      </div>
    );
  } else {
    const [afc, nfc] = conferences;
    const cardProps = { darkMode, onOpenSchedule };
    const marks = conferences.flatMap((conference) => [
      ...conference.seeds, ...conference.bubble, ...conference.hunt, ...conference.eliminated,
    ].map((row) => row.mark));
    const showGamesBack = conferences.some((conference) => conference.bubble.length || conference.hunt.length);
    const wide = width >= FULL_BRACKET_MIN_WIDTH;
    const active = conferences.find((conference) => conference.id === selectedConference) ?? afc;

    body = wide ? (
      <>
        <Banner complete={picture.seasonComplete} />
        <FullBracket afc={afc} nfc={nfc} cardProps={cardProps} />
        <BracketKey marks={marks} showGamesBack={showGamesBack} />
        <div className="statistics-playoffs-hunt-grid">
          <HuntSection conference={afc} onOpenSchedule={onOpenSchedule} />
          <HuntSection conference={nfc} onOpenSchedule={onOpenSchedule} />
        </div>
      </>
    ) : (
      <>
        <ConferenceSwitch value={active.id} onChange={setSelectedConference} />
        <Banner complete={picture.seasonComplete} />
        <ConferenceBracket conference={active} cardProps={cardProps} />
        <HuntSection conference={active} onOpenSchedule={onOpenSchedule} />
        <section className="statistics-playoffs-stack statistics-playoffs-stack--final" aria-label="Super Bowl">
          <RoundLabel tone="final">Super Bowl</RoundLabel>
          <Slot>AFC champion</Slot>
          <Slot>NFC champion</Slot>
        </section>
        <BracketKey marks={marks} showGamesBack={showGamesBack} />
      </>
    );
  }

  return (
    <div ref={rootRef} className="statistics-playoffs" data-tour="statistics-playoffs">
      {body}
    </div>
  );
}
