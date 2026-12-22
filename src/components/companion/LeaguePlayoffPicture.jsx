// Current-season playoff picture under League Standings: the race banner, the
// projected or live championship bracket, the lower bracket, and the key.
// Rules: docs/League Playoffs.md.
import { useEffect, useMemo, useState } from 'react';
import { getLiveMatchups } from '../../api/sleeperApi.js';
import { getStatisticsScoresEspnWeek } from '../../api/statisticsScoresApi.js';
import { useFantasyStats } from '../../context/SleeperContext.jsx';
import { getFantasyPlayoffPictureFor } from '../../hooks/useFantasyPlayoffPicture.js';
import { FANTASY_PLAYOFF_MARKS, getPlayoffRoundWeeks } from '../../utils/fantasyPlayoffPicture.js';
import { losersBracketPresentation } from '../../utils/leagueBracketFormat.js';
import { normalizeNflTeamAbbr } from '../../utils/draftAssistant/byeWeeks.js';
import { Bracket, LockGlyph } from './LeagueBracket.jsx';

const LIVE_REFRESH_MS = 60 * 1000;
const MARK_ORDER = ['bye', 'division', 'berth', 'eliminated'];
const NO_LIVE_TEAMS = {};

function scoreboardWeekIsFinal(payload) {
  const events = payload?.scoreboard?.events ?? [];
  return events.length > 0 && events.every((event) => event?.competitions?.[0]?.status?.type?.completed === true
    || event?.status?.type?.completed === true);
}

// NFL teams whose game is in progress, halftime included.
function scoreboardLiveTeams(payload) {
  return (payload?.scoreboard?.events ?? []).flatMap((event) => {
    const competition = event?.competitions?.[0];
    const state = competition?.status?.type?.state ?? event?.status?.type?.state;
    if (state !== 'in') return [];
    return (competition?.competitors ?? []).map((entry) => normalizeNflTeamAbbr(entry?.team?.abbreviation)).filter(Boolean);
  });
}

// Roster ids with at least one player in an NFL game that is in progress.
function findLiveRosterIds(matchupsByWeek, liveTeamsByWeek, players) {
  const rosterIds = new Set();
  Object.entries(liveTeamsByWeek).forEach(([week, teams]) => {
    const liveTeams = new Set(teams);
    (matchupsByWeek?.[week] ?? []).forEach((row) => {
      // A team defense uses the team abbreviation as its player id.
      const playing = (row?.players ?? row?.starters ?? [])
        .some((id) => liveTeams.has(normalizeNflTeamAbbr(players?.[id]?.team ?? id)));
      if (playing) rosterIds.add(String(row.roster_id));
    });
  });
  return rosterIds;
}

// An open game is tagged Live only while one of its rosters is playing.
function tagLiveRows(rows, liveRosterIds) {
  return rows.map((row) => (
    row.status === 'live' && ![row.team1, row.team2].some((team) => liveRosterIds.has(String(team?.rosterId)))
      ? { ...row, status: null }
      : row
  ));
}

// Playoff weeks that Sleeper has not scored yet. These are the weeks whose
// live scores and NFL finals can fill the bracket before Sleeper does.
function openPlayoffWeeks(format, lastScored, week) {
  if (!format || !Number.isFinite(week)) return [];
  const weeks = [];
  for (let round = 1; round <= format.rounds; round += 1) {
    getPlayoffRoundWeeks(format, round).forEach((entry) => {
      if (entry > lastScored && entry <= week) weeks.push(entry);
    });
  }
  return weeks;
}

// Live scores and NFL finals for the open playoff weeks. The rest of the
// snapshot only moves when Sleeper scores a week, so only these weeks are
// polled, and only while the page is visible.
function useLivePlayoffWeeks({ snapshot, picture, leagueId, currentWeek }) {
  const [live, setLive] = useState({ key: null, rowsByWeek: {}, finalWeeks: [], liveTeamsByWeek: NO_LIVE_TEAMS });
  const week = Number(currentWeek);
  const lastScored = Number(snapshot?.league?.settings?.last_scored_leg ?? 0);
  const season = snapshot?.season ?? null;
  const weeks = useMemo(
    () => (picture?.phase === 'bracket' ? openPlayoffWeeks(picture.format, lastScored, week) : []),
    [lastScored, picture, week],
  );
  const liveKey = leagueId && weeks.length ? `${leagueId}|${season}|${weeks.join(',')}` : null;

  useEffect(() => {
    if (!liveKey) return undefined;
    let cancelled = false;
    const load = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      Promise.all(weeks.map((entry) => Promise.all([
        getLiveMatchups(leagueId, entry).catch(() => null),
        getStatisticsScoresEspnWeek({ season, phase: 'regular', week: entry }).catch(() => null),
      ]).then(([rows, scoreboard]) => ({ week: entry, rows, final: scoreboardWeekIsFinal(scoreboard), liveTeams: scoreboardLiveTeams(scoreboard) }))))
        .then((results) => {
          if (cancelled) return;
          setLive({
            key: liveKey,
            rowsByWeek: Object.fromEntries(results.filter((entry) => Array.isArray(entry.rows)).map((entry) => [entry.week, entry.rows])),
            finalWeeks: results.filter((entry) => entry.final).map((entry) => entry.week),
            liveTeamsByWeek: Object.fromEntries(results.filter((entry) => entry.liveTeams.length).map((entry) => [entry.week, entry.liveTeams])),
          });
        });
    };
    load();
    const id = window.setInterval(load, LIVE_REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [leagueId, liveKey, season, weeks]);

  return useMemo(() => {
    if (!liveKey || live.key !== liveKey || !snapshot) return { snapshot, finalWeeks: null, liveTeamsByWeek: NO_LIVE_TEAMS };
    return {
      snapshot: { ...snapshot, matchupsByWeek: { ...snapshot.matchupsByWeek, ...live.rowsByWeek } },
      finalWeeks: live.finalWeeks.length ? live.finalWeeks : null,
      liveTeamsByWeek: live.liveTeamsByWeek,
    };
  }, [live, liveKey, snapshot]);
}

function Key({ marks, showLock, showSet, showLive, showGamesBack }) {
  const used = MARK_ORDER.filter((mark) => marks.has(mark));
  if (!used.length && !showLock && !showSet && !showLive && !showGamesBack) return null;
  return (
    <ul className="statistics-standings-legend league-playoffs-key" aria-label="Playoff key">
      {used.map((mark) => (
        <li key={mark}>
          <span className="statistics-standings-mark" aria-hidden="true">{FANTASY_PLAYOFF_MARKS[mark].symbol}</span>
          <span>{FANTASY_PLAYOFF_MARKS[mark].label}</span>
        </li>
      ))}
      {showLock && (
        <li>
          <span className="league-playoffs-key-lock" aria-hidden="true"><LockGlyph /></span>
          <span>Seed locked</span>
        </li>
      )}
      {showSet && (
        <li>
          <span className="league-bracket-matchup__status is-set" aria-hidden="true">Set</span>
          <span>Both seeds locked</span>
        </li>
      )}
      {showLive && (
        <li>
          <span className="league-bracket-matchup__status is-live" aria-hidden="true">Live</span>
          <span>NFL games in progress</span>
        </li>
      )}
      {showGamesBack && (
        <li>
          <span className="league-playoffs-key-gb" aria-hidden="true">GB</span>
          <span>Games behind the last playoff seed</span>
        </li>
      )}
    </ul>
  );
}

// `children` (the regular-season table during the playoffs) sits between the
// brackets and the key, and still shows when there is no picture.
export default function LeaguePlayoffPicture({ data, onOpenRoster = null, onOpenMatchup = null, children = null }) {
  const live = useLivePlayoffWeeks({
    snapshot: data?.snapshot ?? null,
    picture: data?.picture ?? null,
    leagueId: data?.leagueId ?? null,
    currentWeek: data?.currentWeek ?? null,
  });
  const picture = useMemo(
    () => (live.snapshot === data?.snapshot && !live.finalWeeks
      ? data?.picture
      : getFantasyPlayoffPictureFor(live.snapshot, data?.currentWeek, live.finalWeeks)),
    [data?.currentWeek, data?.picture, data?.snapshot, live],
  );

  // The player list is only needed while an NFL game is in progress.
  const { players, loadPlayers } = useFantasyStats();
  const anyLive = Object.keys(live.liveTeamsByWeek).length > 0;
  useEffect(() => {
    if (anyLive && !players) void loadPlayers().catch(() => {});
  }, [anyLive, loadPlayers, players]);
  const { championship, championshipPlacement, consolation } = useMemo(() => {
    const liveRosterIds = findLiveRosterIds(live.snapshot?.matchupsByWeek, live.liveTeamsByWeek, players);
    return {
      championship: tagLiveRows(picture?.championship ?? [], liveRosterIds),
      championshipPlacement: tagLiveRows(picture?.championshipPlacement ?? [], liveRosterIds),
      consolation: tagLiveRows(picture?.consolation ?? [], liveRosterIds),
    };
  }, [live, picture, players]);

  const raceById = picture?.race ?? null;
  const decorate = useMemo(() => (team) => {
    const entry = raceById?.get(team.id);
    if (!entry) return null;
    const meta = entry.mark ? FANTASY_PLAYOFF_MARKS[entry.mark] : null;
    return { mark: meta?.symbol ?? null, markLabel: meta?.label ?? null, locked: entry.lockedSeed != null };
  }, [raceById]);

  if (!data?.enabled) return children;
  if (data.error) {
    return (
      <>
        <div className="gs-note gs-text-secondary league-playoffs-note">
          <span>The playoff picture is unavailable right now.</span>
          <button type="button" className="league-history-state-action" onClick={data.retry}>Try again</button>
        </div>
        {children}
      </>
    );
  }
  if (!picture?.visible) return children;

  const { format } = picture;
  // During the playoffs a team opens its matchup; before that, its roster.
  const bracketPhase = picture.phase === 'bracket';
  const openHandler = bracketPhase && typeof onOpenMatchup === 'function' ? onOpenMatchup : onOpenRoster;
  const openTeam = typeof openHandler === 'function'
    ? (team) => { if (team?.rosterId != null) openHandler(team.rosterId); }
    : null;
  const marks = new Set([...(picture.race?.values() ?? [])].map((entry) => entry.mark).filter(Boolean));
  const projectedRows = picture.projected;
  const showSet = !bracketPhase && projectedRows.some((row) => row.status === 'set');
  const showLive = bracketPhase && [...championship, ...championshipPlacement, ...consolation].some((row) => row.status === 'live');
  const showLock = picture.phase === 'race' && picture.lockedCount > 0;
  const losers = losersBracketPresentation(picture.losersBracketType);
  const bracketMeta = [
    `${format.playoffTeams}-team bracket`,
    format.byeCount > 0 ? `${format.byeCount} ${format.byeCount === 1 ? 'bye' : 'byes'}` : null,
    format.roundWeeks.every((length) => length === 2) ? 'Two weeks per round' : null,
    format.rounds > 1 && format.roundWeeks.at(-1) === 2 && format.roundWeeks[0] === 1 ? 'Two-week championship' : null,
    format.reseed ? 'Re-seeds each round' : null,
    // Sleeper publishes the lower bracket with the seeds; until then, name it.
    !bracketPhase && format.lowerBracket === 'toilet-bowl' ? 'Lower bracket: Toilet Bowl' : null,
    !bracketPhase && format.lowerBracket === 'consolation' ? 'Lower bracket: consolation' : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="league-playoffs" data-tour="league-playoffs">
      {picture.phase === 'race' && (
        <div className="statistics-playoffs-banner league-playoffs-banner">
          <span className="statistics-playoffs-banner-chip">Projected</span>
          <span className="statistics-playoffs-locked">
            <LockGlyph />
            {picture.lockedCount} of {format.playoffTeams} seeds locked
          </span>
        </div>
      )}
      <Bracket
        title={bracketPhase ? 'Championship bracket' : picture.phase === 'seeded' ? 'Playoff bracket' : 'Projected bracket'}
        meta={bracketMeta}
        rows={bracketPhase ? championship : projectedRows}
        placementGames={bracketPhase ? championshipPlacement : undefined}
        champion
        decorate={decorate}
        onOpenTeam={openTeam}
      />
      {bracketPhase && picture.hasConsolation && (
        <Bracket
          title={losers.title}
          meta={losers.liveMeta}
          rows={consolation}
          toiletBowl={picture.losersBracketType === 'toilet-bowl'}
          consolation={picture.losersBracketType === 'consolation'}
          onOpenTeam={openTeam}
        />
      )}
      {children}
      <Key
        marks={marks}
        showLock={showLock}
        showSet={showSet}
        showLive={showLive}
        showGamesBack={picture.phase === 'race' && picture.outside.some((row) => row.group !== 'eliminated')}
      />
    </div>
  );
}
