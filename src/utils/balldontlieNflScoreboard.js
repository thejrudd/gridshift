import { NFL_SEASON_PHASES } from './espnNflScoreboard.js';
import {
  POSTSEASON_PHASE,
  POSTSEASON_ROUNDS,
  getPostseasonRound,
  isPlayoffMatchup,
  toSeasonWeek,
} from './nflPostseason.js';
import { CLOCK_QUARTER_STATUS, classifyNflGameStatus, readLivePeriod } from './nflGameStatus.js';
import { reconcileProviderClockAnchor } from './providerAnchoredGameClock.js';
import { NFL_SCOREBOARD_TIME_ZONE } from './statisticsScoresGrouping.js';
import {
  NON_SNAP_SLUGS,
  canonicalTeam,
  isNonSnapPlay,
  isTurnoverOnDowns,
} from './nflPlays/fieldGeometry.js';
import { buildPlayerNumbers, collectPlayNames } from './nflPlays/playNarrative.js';
import { enrichPlaySequenceContext } from './nflPlays/playSequenceContext.js';
import { normalizeCanonicalPlay } from './playByPlay/normalizePlay.js';
import { getElapsedSeconds, parseClockSeconds } from './playByPlay/gameClock.js';
import { sortPlaysChronologically } from './playByPlay/playOrder.js';
import { buildPlayerQuarterStats, getStatisticsPlayerKey } from './statisticsPlayerQuarterStats.js';
import { formatPlayerHeight, formatPlayerWeight } from './playerMeasurements.js';

export const BDL_SEASON_TYPES = Object.freeze({
  [NFL_SEASON_PHASES.PRESEASON]: 1,
  [NFL_SEASON_PHASES.REGULAR]: 2,
});

const PRESEASON_WEEK_COUNT = 4;
const REGULAR_WEEK_COUNT = 18;
const PRESEASON_WEEK_FALLBACKS = [
  { label: 'Hall of Fame Weekend', shortLabel: 'HOF' },
  { label: 'Preseason Week 1', shortLabel: 'Pre Wk 1' },
  { label: 'Preseason Week 2', shortLabel: 'Pre Wk 2' },
  { label: 'Preseason Week 3', shortLabel: 'Pre Wk 3' },
];

function firstString(...values) {
  return values.find((value) => typeof value === 'string' && value.trim())?.trim() ?? null;
}

function asScore(value) {
  if (value == null || value === '') return null;
  const score = Number(value);
  return Number.isFinite(score) && score >= 0 ? score : null;
}

function formatDate(value, options) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: NFL_SCOREBOARD_TIME_ZONE,
    ...options,
  }).format(date);
}

function teamFromBdl(team, fallback = 'TBD') {
  const id = firstString(team?.abbreviation, team?.name, fallback)?.toUpperCase() ?? fallback;
  return {
    id,
    name: firstString(team?.full_name, team?.name, id) ?? id,
  };
}

function getLiveClock(game) {
  const status = firstString(game?.status) ?? '';
  const statusMatch = CLOCK_QUARTER_STATUS.exec(status);
  const period = readLivePeriod(game);
  return {
    period: period == null ? null : String(period),
    clock: firstString(game?.time, game?.clock, statusMatch?.[1]),
  };
}

// The shared lifecycle classifier (`nflGameStatus.js`), also behind Fantasy
// Live's isLiveGame / isFinalGame.
function getStatus(game) {
  return classifyNflGameStatus(game);
}

function getStatusLabel(game, status) {
  if (status === 'scheduled') return firstString(game?.status, 'Scheduled') ?? 'Scheduled';
  if (status === 'final') {
    const raw = firstString(game?.status);
    return raw && /final|complete/i.test(raw) ? raw : 'Final';
  }
  if (status === 'halftime') return 'Halftime';
  if (status === 'live') {
    const { period, clock } = getLiveClock(game);
    if (period && clock) return `Q${period} · ${clock}`;
  }
  return firstString(game?.status, status) ?? status;
}

function getQuarterScores(game, side) {
  const prefix = side === 'away' ? 'visitor_team' : 'home_team';
  const values = [1, 2, 3, 4].map((quarter) => asScore(game?.[`${prefix}_q${quarter}`]));
  const overtime = asScore(game?.[`${prefix}_ot`]);
  if (overtime != null) values.push(overtime);
  return values.some((value) => value != null) ? values : null;
}

function normalizeBdlGame(game, {
  phase = NFL_SEASON_PHASES.REGULAR,
  detailsAvailable = true,
  playByPlayAvailable = null,
} = {}) {
  if (!game?.id || !game?.visitor_team || !game?.home_team) return null;

  const away = teamFromBdl(game.visitor_team);
  const home = teamFromBdl(game.home_team);
  const status = getStatus(game);
  const kickoff = firstString(game.date);
  const quarterScores = {
    away: getQuarterScores(game, 'away'),
    home: getQuarterScores(game, 'home'),
  };
  const liveClock = getLiveClock(game);
  const live = status === 'live' && (liveClock.period || liveClock.clock)
    ? {
      period: liveClock.period,
      clock: liveClock.clock,
      possession: null,
      downDistance: null,
      fieldPosition: null,
      redZone: false,
      awayTimeouts: null,
      homeTimeouts: null,
    }
    : null;

  return {
    id: `bdl-${game.id}`,
    provider: 'balldontlie',
    providerGameId: String(game.id),
    bdlGameId: String(game.id),
    phase,
    week: Number.isInteger(Number(game.week)) ? Number(game.week) : null,
    status,
    statusLabel: getStatusLabel(game, status),
    slot: kickoff ? kickoff.slice(0, 10) : `game-${game.id}`,
    slotLabel: formatDate(kickoff, { weekday: 'long' }) ?? 'Game Day',
    dateLabel: formatDate(kickoff, { weekday: 'short', month: 'short', day: 'numeric' }) ?? 'Date TBD',
    kickoffLabel: formatDate(kickoff, { hour: 'numeric', minute: '2-digit' }) ?? 'Time TBD',
    kickoff,
    network: 'TV TBD',
    broadcasts: [],
    venue: firstString(game.venue, 'Venue TBD') ?? 'Venue TBD',
    location: firstString(game.venue, 'Venue TBD') ?? 'Venue TBD',
    venueCountry: null,
    neutralSite: false,
    detailsAvailable,
    playByPlayAvailable,
    away,
    home,
    awayTeam: away.id,
    homeTeam: home.id,
    records: { away: null, home: null },
    score: {
      away: status === 'scheduled' ? null : asScore(game.visitor_team_score),
      home: status === 'scheduled' ? null : asScore(game.home_team_score),
    },
    quarterScores,
    awayScore: status === 'scheduled' ? null : asScore(game.visitor_team_score),
    homeScore: status === 'scheduled' ? null : asScore(game.home_team_score),
    completed: status === 'final',
    live,
  };
}

function finiteAgeMs(value) {
  if (value == null || value === '') return null;
  const age = Number(value);
  return Number.isFinite(age) && age >= 0 ? age : null;
}

// The server's own sample age for a live payload: `freshness.ageMs`, else the
// cache's. Receipt minus this age is the fetch moment in this device's clock.
function payloadAgeMs(payload) {
  return finiteAgeMs(payload?.freshness?.ageMs) ?? finiteAgeMs(payload?.cache?.ageMs);
}

function attachInitialBdlClockAnchor(game, payload, { receivedAt = null } = {}) {
  if (!game?.live?.clock) return game;
  const providerFetchedAt = payload?.freshness?.providerFetchedAt;
  const ageMs = payloadAgeMs(payload);
  // `freshness.receivedAt` is the server's clock. Paired with the sample age,
  // only this device's own receipt gives a skew-free anchor.
  const observedAt = ageMs != null
    ? receivedAt ?? Date.now()
    : payload?.freshness?.receivedAt ?? providerFetchedAt;
  if (!providerFetchedAt && !observedAt) return game;
  return reconcileProviderClockAnchor(null, game, {
    observedAt,
    providerFetchedAt,
    ageMs,
    feedStale: payload?.freshness?.stale === true || payload?.cache?.stale === true,
  });
}

function getBdlGamePhase(game) {
  const explicitPhase = String(game?.season_type ?? game?.seasonType ?? '').trim().toLowerCase();
  if (explicitPhase === '1' || explicitPhase.includes('pre')) return NFL_SEASON_PHASES.PRESEASON;
  if (explicitPhase === '2' || explicitPhase.includes('reg')) return NFL_SEASON_PHASES.REGULAR;
  if (explicitPhase === '3' || explicitPhase.includes('post')) return POSTSEASON_PHASE;
  if (game?.postseason === true) return POSTSEASON_PHASE;
  const kickoff = new Date(game?.date ?? '');
  if (Number.isNaN(kickoff.getTime())) return null;
  const month = kickoff.getUTCMonth();
  return month === 6 || month === 7
    ? NFL_SEASON_PHASES.PRESEASON
    : NFL_SEASON_PHASES.REGULAR;
}

function isHallOfFameGame(game) {
  const context = [game?.venue, game?.location]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return context.includes('hall of fame') || context.includes('canton');
}

function getRawGames(payload) {
  if (Array.isArray(payload)) return payload;
  return payload?.data ?? payload?.games ?? [];
}

function makeWeek(week, phase, games) {
  const preseasonFallback = PRESEASON_WEEK_FALLBACKS[week - 1];
  const label = phase === NFL_SEASON_PHASES.PRESEASON
    ? preseasonFallback?.label ?? `Preseason Week ${week}`
    : `Week ${week}`;
  const shortLabel = phase === NFL_SEASON_PHASES.PRESEASON
    ? preseasonFallback?.shortLabel ?? `P${week}`
    : `W${week}`;
  const datedGames = games.filter((game) => Number.isFinite(Date.parse(game.kickoff)));
  const dates = datedGames.map((game) => Date.parse(game.kickoff)).sort((left, right) => left - right);
  const dateRange = dates.length
    ? dates.length === 1
      ? formatDate(dates[0], { month: 'short', day: 'numeric' })
      : `${formatDate(dates[0], { month: 'short', day: 'numeric' })}–${formatDate(dates.at(-1), { day: 'numeric' })}`
    : null;
  return {
    id: `${phase === NFL_SEASON_PHASES.PRESEASON ? 'pre' : 'reg'}-${week}`,
    week,
    label,
    shortLabel,
    phase,
    dateRange,
    games: games.sort((left, right) => Date.parse(left.kickoff) - Date.parse(right.kickoff)),
  };
}

export function normalizeBdlScoreboardGame(game, options) {
  return normalizeBdlGame(game, options);
}

export function normalizeBdlScoreboardWeek(payload, {
  season = new Date().getFullYear(),
  phase = NFL_SEASON_PHASES.REGULAR,
  week = 1,
  receivedAt = null,
} = {}) {
  const normalizedSeason = normalizeBdlScoreboardSeason(payload, { season, phase, receivedAt });
  if (phase === NFL_SEASON_PHASES.PRESEASON) {
    const sourceGames = getRawGames(payload)
      .filter((game) => getBdlGamePhase(game) === phase);
    const hasProviderWeeks = sourceGames.some((game) => Number.isInteger(Number(game?.week)));
    const derivedGames = normalizedSeason.weeks.find((entry) => entry.week === week)?.games ?? [];
    const providerGames = normalizedSeason.games.filter((game) => game.week === week);
    const legacyOrdinaryGames = week > 1
      ? derivedGames.filter((game) => Number(game.week) === 1 && !isHallOfFameGame(game))
      : [];
    const games = !hasProviderWeeks || week === 1
      ? derivedGames
      : [...providerGames, ...legacyOrdinaryGames.filter((game) => (
        !providerGames.some((providerGame) => providerGame.id === game.id)
      ))];
    return {
      ...makeWeek(week, phase, [...games]),
      season,
    };
  }
  return {
    ...(normalizedSeason.weeks.find((entry) => entry.week === week) ?? makeWeek(week, phase, [])),
    season,
  };
}

export function normalizeBdlScoreboardSeason(payload, {
  season = new Date().getFullYear(),
  phase = NFL_SEASON_PHASES.REGULAR,
  // This device's receipt of the payload (default: now), for the clock anchor.
  receivedAt = null,
} = {}) {
  const weekCount = phase === NFL_SEASON_PHASES.PRESEASON ? PRESEASON_WEEK_COUNT : REGULAR_WEEK_COUNT;
  const capabilities = payload?.capabilities ?? null;
  const detailsAvailable = capabilities
    ? capabilities.stats === true
      || capabilities.teamStats === true
      || capabilities.plays === true
    : true;
  const playByPlayAvailable = capabilities ? capabilities.plays === true : null;
  const normalizePhaseGames = (gamePhase) => getRawGames(payload)
    .filter((game) => getBdlGamePhase(game) === gamePhase)
    .map((game) => normalizeBdlGame(game, { phase: gamePhase, detailsAvailable, playByPlayAvailable }))
    .filter(Boolean)
    .map((game) => attachInitialBdlClockAnchor(game, payload, { receivedAt }));
  const games = normalizePhaseGames(phase);
  if (phase === NFL_SEASON_PHASES.PRESEASON) {
    const sortedGames = [...games].sort((left, right) => Date.parse(left.kickoff) - Date.parse(right.kickoff));
    const ordinaryGames = sortedGames.filter((game) => !isHallOfFameGame(game));
    const firstOrdinaryKickoff = Date.parse(ordinaryGames[0]?.kickoff ?? '');
    const grouped = new Map();
    sortedGames.forEach((game) => {
      const kickoff = Date.parse(game.kickoff);
      const dateWeek = Number.isFinite(firstOrdinaryKickoff) && Number.isFinite(kickoff)
        ? Math.floor((kickoff - firstOrdinaryKickoff) / (7 * 24 * 60 * 60 * 1000)) + 2
        : 2;
      const week = isHallOfFameGame(game) ? 1 : Math.min(4, Math.max(2, dateWeek));
      grouped.set(week, [...(grouped.get(week) ?? []), game]);
    });
    const weeks = Array.from({ length: PRESEASON_WEEK_COUNT }, (_, index) => makeWeek(index + 1, phase, grouped.get(index + 1) ?? []));
    return {
      season,
      phase,
      weeks,
      games: weeks.flatMap((week) => week.games),
      provider: 'balldontlie',
      metadata: {
        provider: 'balldontlie',
        totalGames: sortedGames.length,
        fetchedAt: new Date().toISOString(),
      },
    };
  }
  const postseasonGames = normalizePhaseGames(POSTSEASON_PHASE)
    .filter((game) => isPlayoffMatchup(game.away.id, game.home.id));
  const weeks = [
    ...Array.from({ length: weekCount }, (_, index) => {
      const week = index + 1;
      return makeWeek(week, phase, games.filter((game) => game.week === week));
    }),
    // The rounds follow Week 18; one with no decided matchup is left out.
    ...POSTSEASON_ROUNDS.map(({ round, ...labels }) => {
      const week = toSeasonWeek(round);
      const roundGames = postseasonGames
        .filter((game) => getPostseasonRound(game.week) === round)
        .map((game) => ({ ...game, week }));
      return { ...makeWeek(week, POSTSEASON_PHASE, roundGames), ...labels };
    }).filter((week) => week.games.length > 0),
  ];
  return {
    season,
    phase,
    weeks,
    provider: 'balldontlie',
    metadata: {
      provider: 'balldontlie',
      totalGames: weeks.reduce((total, week) => total + week.games.length, 0),
      fetchedAt: new Date().toISOString(),
    },
  };
}

// Timeouts counted from the play feed apply only to the half they were counted
// in; across halftime the scoreboard's own period decides.
function withPlayFeedTimeouts(game, timeouts) {
  const counted = Number(timeouts?.period);
  const current = Number(game?.live?.period);
  if (!game?.live || !Number.isFinite(counted) || !Number.isFinite(current)) return game;
  const half = (period) => (period <= 2 ? 1 : period <= 4 ? 2 : period);
  if (half(counted) !== half(current)) return game;
  return {
    ...game,
    live: { ...game.live, awayTimeouts: timeouts.away, homeTimeouts: timeouts.home, timeoutsFromPlays: true },
  };
}

export function overlayBdlScoreboardWeek(seasonData, payload, weekNumber, {
  observedAt = Date.now(),
  providerFetchedAt = payload?.freshness?.providerFetchedAt
    ?? payload?.freshness?.receivedAt
    ?? payload?.cache?.fetchedAt,
  ageMs = payloadAgeMs(payload),
} = {}) {
  const replacement = normalizeBdlScoreboardWeek(payload, {
    season: seasonData?.season,
    phase: seasonData?.phase ?? NFL_SEASON_PHASES.REGULAR,
    week: weekNumber,
    receivedAt: observedAt,
  });
  const feedStale = payload?.freshness?.stale === true || payload?.cache?.stale === true;
  const liveSnapshotsByGameId = new Map((payload?.liveGameSnapshots ?? [])
    .filter((snapshot) => snapshot?.gameId != null)
    .map((snapshot) => [String(snapshot.gameId), snapshot]));
  const weeks = (seasonData?.weeks ?? []).map((week) => {
    if (week.week !== weekNumber) return week;

    const previousByProviderId = new Map((week.games ?? [])
      .filter((game) => game?.bdlGameId != null || game?.providerGameId != null)
      .map((game) => [String(game.bdlGameId ?? game.providerGameId), game]));
    const replacementIds = new Set();
    const games = (replacement.games ?? []).map((game) => {
      const providerId = String(game.bdlGameId ?? game.providerGameId);
      replacementIds.add(providerId);
      const previousGame = previousByProviderId.get(providerId) ?? null;
      const merged = {
        ...previousGame,
        ...game,
        id: previousGame?.id ?? game.id,
        provider: 'balldontlie',
        providerGameId: previousGame?.providerGameId ?? game.providerGameId,
        bdlGameId: previousGame?.bdlGameId ?? game.bdlGameId,
        scoreboardProvider: 'balldontlie',
        detailsProvider: previousGame?.detailsProvider ?? 'balldontlie',
        detailsAvailable: previousGame?.detailsAvailable ?? game.detailsAvailable,
        asOf: payload?.freshness?.providerFetchedAt
          ?? payload?.freshness?.receivedAt
          ?? payload?.cache?.fetchedAt
          ?? previousGame?.asOf,
        network: game.network === 'TV TBD' ? previousGame?.network ?? game.network : game.network,
        broadcasts: game.broadcasts?.length ? game.broadcasts : previousGame?.broadcasts ?? [],
      };
      const liveSnapshot = liveSnapshotsByGameId.get(providerId);
      const latestPlay = liveSnapshot?.latestPlay
        ? buildBdlLatestPlaySample(liveSnapshot.latestPlay, merged, {
          observedAt,
          providerFetchedAt: liveSnapshot.freshness?.providerFetchedAt
            ?? liveSnapshot.freshness?.receivedAt
            ?? liveSnapshot.cache?.fetchedAt
            ?? providerFetchedAt,
          ageMs: payloadAgeMs(liveSnapshot),
          stale: liveSnapshot.freshness?.stale === true || liveSnapshot.cache?.stale === true,
        })
        : null;
      return withPlayFeedTimeouts(resolveBdlLiveClockGame(previousGame, merged, {
        observedAt,
        providerFetchedAt,
        ageMs,
        feedStale,
        latestPlay,
      }), liveSnapshot?.timeouts);
    });

    (week.games ?? []).forEach((game) => {
      const providerId = game?.bdlGameId ?? game?.providerGameId;
      if (providerId == null || !replacementIds.has(String(providerId))) {
        const staleLiveGame = game.status === 'live' && game.live?.clock
          ? reconcileProviderClockAnchor(game, game, {
            observedAt,
            providerFetchedAt,
            ageMs,
            feedStale: true,
          })
          : game;
        games.push(staleLiveGame);
      }
    });
    games.sort((left, right) => Date.parse(left.kickoff) - Date.parse(right.kickoff));
    return { ...week, games };
  });

  return {
    ...seasonData,
    weeks,
    games: weeks.flatMap((week) => week.games),
    metadata: {
      ...seasonData?.metadata,
      scoreboardSource: 'BALLDONTLIE live scoreboard',
      capabilities: payload?.capabilities ?? null,
      cadence: payload?.cadence ?? null,
      freshness: payload?.freshness ?? null,
      rateLimit: payload?.rateLimit ?? null,
      cache: payload?.cache ?? null,
    },
  };
}

function ordinal(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  const mod100 = number % 100;
  const suffix = mod100 >= 11 && mod100 <= 13
    ? 'th'
    : number % 10 === 1
      ? 'st'
      : number % 10 === 2
        ? 'nd'
        : number % 10 === 3
          ? 'rd'
          : 'th';
  return `${number}${suffix}`;
}

function formatPlayScore(play, away, home) {
  const awayScore = asScore(play?.away_score);
  const homeScore = asScore(play?.home_score);
  if (awayScore == null || homeScore == null) return null;
  return `${away} ${awayScore}–${homeScore} ${home}`;
}

function formatPlaySpot(play, team, game) {
  const supplied = firstString(play.start_possession_text, play.end_possession_text);
  if (supplied) return supplied;
  const yardsToEndzone = asScore(play.start_yards_to_endzone);
  if (yardsToEndzone != null && team) {
    const opponent = team === game?.away?.id ? game?.home?.id : game?.away?.id;
    if (yardsToEndzone === 0) return `${opponent ?? team} Goal`;
    if (yardsToEndzone <= 50) return `${opponent ?? team} ${yardsToEndzone}`;
    return `${team} ${100 - yardsToEndzone}`;
  }
  return play.start_yard_line != null
    ? `Yard ${play.start_yard_line}`
    : play.end_yard_line != null
      ? `Yard ${play.end_yard_line}`
      : '—';
}

/**
 * Statistics Scores' play row.
 *
 * Provider-shape semantics — geometry, narrative inputs, the possession fields
 * — come from the shared canonical normalizer in `playByPlay/normalizePlay.js`.
 * Everything this function still computes itself is Statistics Scores
 * presentation: the "Play unavailable" default, the down/spot/quarter strings,
 * the rendered score, and `scoring`, which stays the provider's own
 * `scoring_play` flag rather than Fantasy Live's text-inferred reading.
 */
export function normalizeBdlScorePlay(play, game, { nameHints = null, playerNumbers = null } = {}) {
  if (!play) return null;
  const canonical = normalizeCanonicalPlay(play, {
    gameId: game?.id ?? null,
    homeTeam: game?.home?.id ?? null,
    awayTeam: game?.away?.id ?? null,
    nameHints,
    playerNumbers,
  });
  const description = firstString(play.text, play.short_text, 'Play unavailable') ?? 'Play unavailable';
  const down = play.start_down > 0
    ? `${ordinal(play.start_down)} & ${play.start_distance ?? '—'}`
    : firstString(play.type_text, play.type_abbreviation, 'Play') ?? 'Play';
  const team = firstString(play.team?.abbreviation, game?.team) ?? null;
  return {
    id: String(play.id ?? `${game?.id ?? 'game'}-${description}`),
    team,
    period: Number(play.period) || null,
    quarter: ordinal(Number(play.period)) ?? 'Game',
    time: firstString(play.clock_display, '—') ?? '—',
    down,
    spot: formatPlaySpot(play, team, game),
    description,
    type: firstString(play.type_text, play.type_abbreviation, play.type_slug),
    scoring: Boolean(play.scoring_play),
    score: formatPlayScore(play, game?.away?.id ?? 'AWAY', game?.home?.id ?? 'HOME'),
    wallclock: Date.parse(play.wallclock ?? '') || null,
    // Structured fields carried through for the play narrative parser and the
    // field/win-probability visuals. `*_yards_to_endzone`, `end_down_distance_text`,
    // and `end_possession_text` are absent from BALLDONTLIE's published OpenAPI spec
    // but present on every live play row, so every consumer must tolerate null.
    // Absolute yard lines are measured from the home goal line; unlike the
    // `*_yards_to_endzone` pair they never change frame, so the field graphics
    // read position from them first.
    typeSlug: canonical.typeSlug,
    shortText: canonical.shortText,
    rawText: firstString(play.text, play.short_text),
    startDown: canonical.startDown,
    startDistance: canonical.startDistance,
    endDown: canonical.endDown,
    endDistance: canonical.endDistance,
    startYardsToEndzone: canonical.startYardsToEndzone,
    endYardsToEndzone: canonical.endYardsToEndzone,
    startYardLine: canonical.startYardLine,
    endYardLine: canonical.endYardLine,
    startPossessionText: canonical.startPossessionText,
    endPossessionText: canonical.endPossessionText,
    endDownDistanceText: canonical.endDownDistanceText,
    statYardage: canonical.statYardage,
    // GridShift may recover the passer on a provider summary-only pick-six
    // from earlier, positively identified passes in the same possession. This
    // is app-owned context, never presented as a provider-supplied field.
    inferredPasserName: canonical.inferredPasserName,
    // Full names from the game's other plays; Statistics' own narrative calls
    // read them so its sentences match the feed's.
    nameHints,
    playerNumbers,
    homeWinProbability: canonical.homeWinProbability,
    awayScore: asScore(play.away_score),
    homeScore: asScore(play.home_score),
    // Canonical semantics, read by every Scores consumer instead of re-parsing
    // (`readPlayNarrative`). `narrative` is the parser's full answer, confident
    // or not; `offenseTeam`/`defenseTeam` are the shared resolution, which
    // honours a provider `defense_team`; `defensiveActors` are the gamebook's
    // explicit defensive credits.
    narrative: canonical.parsedNarrative,
    offenseTeam: canonical.offenseTeam,
    defenseTeam: canonical.defenseTeam,
    defensiveActors: canonical.defensiveActors,
  };
}

// Game-clock arithmetic is `playByPlay/gameClock.js`: a strict "M:SS" clock,
// quarters of 900 seconds (overtime included), and no stand-in for a missing
// clock — an unreadable clock never moves a scorecard.
function getBdlClockProgress(period, clock) {
  return getElapsedSeconds(period, clock, { strict: true, missingClockSecondsLeft: null });
}

function timestampValue(value) {
  if (Number.isFinite(value)) return Number(value);
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? parsed : null;
}

function latestPlayFetchedAt(latestPlay) {
  return timestampValue(latestPlay?.updatedAt) ?? timestampValue(latestPlay?.observedAt);
}

function gameProviderFetchedAt(game) {
  return timestampValue(game?.live?.providerClockAnchor?.providerFetchedAt)
    ?? timestampValue(game?.asOf)
    ?? timestampValue(game?.live?.providerClockAnchor?.changedAt);
}

function gameTeamId(game, teamId) {
  const normalized = canonicalTeam(teamId);
  if (!normalized) return null;
  return [game?.away, game?.home]
    .find((team) => canonicalTeam(team?.id) === normalized)
    ?.id ?? null;
}

function latestPlaySituation(game, play) {
  const live = game?.live;
  if (!live || !play || isNonSnapPlay(play)) return live;

  const possession = gameTeamId(game, play.team);
  // The scorecard presents the latest snap's starting down and spot. Keep its
  // red-zone label in that same frame: a scoring play can end at the goal line
  // even when a long field goal or touchdown began outside the opponent 20.
  const yardsToEndzone = play.startYardsToEndzone;
  const hasValidYardsToEndzone = yardsToEndzone != null
    && yardsToEndzone !== ''
    && Number.isFinite(Number(yardsToEndzone));
  const [endDown, endSpot] = (play.endDownDistanceText ?? '').split(/ at /i);
  const nextDown = /^\d(?:st|nd|rd|th) & /i.test(endDown)
    ? endDown
    : play.endDown > 0 && play.endDistance != null
      ? `${ordinal(play.endDown)} & ${play.endDistance}`
      : null;

  return {
    ...live,
    possession: possession ?? live.possession ?? null,
    downDistance: play.startDown > 0 ? play.down : live.downDistance,
    fieldPosition: play.spot && play.spot !== '—' ? play.spot : live.fieldPosition ?? null,
    redZone: hasValidYardsToEndzone ? Number(yardsToEndzone) <= 20 : live.redZone,
    next: nextDown ? {
      downDistance: nextDown,
      fieldPosition: endSpot || play.endPossessionText,
      redZone: play.endYardsToEndzone != null && play.endYardsToEndzone <= 20,
    } : null,
  };
}

// The latest play's clock and situation applied to a live scorecard, without
// touching its clock anchor. `adopted` says whether the play's period and
// clock replaced the games clock. A non-snap event can correct a same-period
// clock only when the event itself happened after the Games sample.
function applyBdlLatestPlayClock(game, latestPlay, gamesFetchedAt = gameProviderFetchedAt(game)) {
  if (game?.provider !== 'balldontlie' || game.status !== 'live' || !game.live) return { game, adopted: false };
  if (!latestPlay?.play || latestPlay.stale === true) return { game, adopted: false };

  const playPeriod = latestPlay.play.period;
  const playClock = latestPlay.play.time;
  const playProgress = getBdlClockProgress(playPeriod, playClock);
  const mergedSituation = latestPlaySituation(game, latestPlay.play);
  if (playProgress == null) {
    return { game: { ...game, live: mergedSituation }, adopted: false };
  }

  const gameProgress = getBdlClockProgress(game.live.period, game.live.clock);
  const providerClockFrozen = isNonSnapPlay(latestPlay.play);
  const samePeriod = Number(playPeriod) === Number(game.live.period);
  if (gameProgress != null && playProgress < gameProgress) {
    const supersedesGames = samePeriod && providerClockFrozen && gamesFetchedAt != null
      && latestPlay.play.wallclock > gamesFetchedAt;
    if (!supersedesGames) {
      return { game: samePeriod ? { ...game, live: mergedSituation } : game, adopted: false };
    }
  }

  return {
    game: {
      ...game,
      // The same label getStatusLabel() builds from the games feed.
      statusLabel: `Q${playPeriod} · ${playClock}`,
      live: {
        ...mergedSituation,
        period: String(playPeriod),
        clock: playClock,
      },
    },
    adopted: true,
    providerClockFrozen,
  };
}

// Anchor timing for a latest-play sample: this device's receipt less the
// server's sample age when known. The play's own `wallclock` is provider time
// and never anchors the clock.
function latestPlayClockTiming(latestPlay) {
  const observedAt = timestampValue(latestPlay?.observedAt) ?? timestampValue(latestPlay?.updatedAt);
  return {
    observedAt,
    providerFetchedAt: timestampValue(latestPlay?.updatedAt) ?? observedAt,
    ageMs: finiteAgeMs(latestPlay?.ageMs),
  };
}

/**
 * Apply a newer BDL play clock to a live scorecard without allowing an older
 * play response to replace a fresher game snapshot. The UI can interpolate
 * from this provider clock when the newest play permits it.
 */
export function mergeBdlLatestPlayClock(game, latestPlay) {
  const applied = applyBdlLatestPlayClock(game, latestPlay);
  if (!applied.adopted) return applied.game;
  return reconcileProviderClockAnchor(game, applied.game, {
    ...latestPlayClockTiming(latestPlay),
    feedStale: false,
    providerClockFrozen: applied.providerClockFrozen,
    playId: latestPlay.play.id,
  });
}

/**
 * One latest-play sample for the clock: the provider play normalized against
 * its game, with the timing of the response that carried it.
 */
export function buildBdlLatestPlaySample(rawPlay, game, {
  observedAt = null,
  providerFetchedAt = null,
  ageMs = null,
  stale = false,
} = {}) {
  if (!rawPlay) return null;
  const play = normalizeBdlScorePlay(rawPlay, game);
  if (!play) return null;
  const sampleAgeMs = finiteAgeMs(ageMs);
  const receivedAt = timestampValue(observedAt);
  const fetchedAt = timestampValue(providerFetchedAt);
  return {
    status: 'ready',
    play,
    stale: stale === true,
    updatedAt: providerFetchedAt,
    observedAt,
    ageMs: sampleAgeMs,
    verifiedAt: receivedAt != null && sampleAgeMs != null ? receivedAt - sampleAgeMs : fetchedAt ?? receivedAt,
    error: null,
  };
}

/**
 * A live BALLDONTLIE game's clock for this sample, shared by Statistics Scores
 * and Fantasy Matchups: the latest play's score and clock (when it is newer, or
 * a non-snap stoppage) applied first, then the clock anchor reconciled once
 * against the previous sample's game. Deciding the final clock before
 * reconciling keeps `changedAt` steady across polls while the same play's
 * clock stands in for the games clock.
 */
export function resolveBdlLiveClockGame(previousGame, game, {
  observedAt,
  providerFetchedAt,
  ageMs = null,
  feedStale = false,
  latestPlay = null,
} = {}) {
  let scored = latestPlay ? mergeBdlLatestPlayScore(game, latestPlay) : game;
  const previousLive = previousGame?.live;
  if (scored.live && previousLive && scored.live.period === previousLive.period
    && (!latestPlay || isNonSnapPlay(latestPlay.play))) {
    const { possession, downDistance, fieldPosition, redZone, next } = previousLive;
    scored = { ...scored, live: { ...scored.live, possession, downDistance, fieldPosition, redZone, next } };
  }
  const applied = latestPlay
    ? applyBdlLatestPlayClock(scored, latestPlay, timestampValue(providerFetchedAt) ?? undefined)
    : { game: scored, adopted: false };
  const timing = applied.adopted
    ? { ...latestPlayClockTiming(latestPlay), feedStale: false, providerClockFrozen: applied.providerClockFrozen, playId: latestPlay.play.id }
    : { observedAt, providerFetchedAt, ageMs: finiteAgeMs(ageMs), feedStale };
  const anchored = reconcileProviderClockAnchor(previousGame, applied.game, timing);
  return latestPlay ? { ...anchored, latestPlay } : anchored;
}

function sameLatestPlay(left, right) {
  const a = left?.play;
  const b = right?.play;
  if (!a || !b) return a === b;
  return a.id === b.id && a.period === b.period && a.time === b.time && a.typeSlug === b.typeSlug
    && a.rawText === b.rawText && a.scoring === b.scoring
    && left.stale === right.stale && left.verifiedAt === right.verifiedAt;
}

// Clock-relevant equality: the fields the shared ticker resolves from. The
// latest fresh response extends the interpolation window for games with plays.
function sameClockGame(left, right) {
  const a = left?.live?.providerClockAnchor;
  const b = right?.live?.providerClockAnchor;
  return left.status === right.status
    && left.statusLabel === right.statusLabel
    && left.live?.period === right.live?.period
    && left.live?.clock === right.live?.clock
    && a?.key === b?.key
    && a?.changedAt === b?.changedAt
    && (!right.latestPlay?.play || a?.verifiedAt === b?.verifiedAt)
    && a?.feedStale === b?.feedStale
    && a?.providerClockFrozen === b?.providerClockFrozen
    && sameLatestPlay(left.latestPlay, right.latestPlay);
}

/**
 * Fantasy Matchups' ticking-clock games: provider game id -> a normalized live
 * game (`bdlGameId`, `provider`, `status`, `live` with its clock anchor, and
 * `latestPlay`) built by the same rules as Statistics Scores
 * (`resolveBdlLiveClockGame`), so the shared ticker (`liveClockTicker.js`)
 * shows one second for a game on both surfaces.
 *
 * - `rawGames`: the provider's game rows (Fantasy's `/api/live/games` data).
 * - `gamesSample`: `{ observedAt, providerFetchedAt, ageMs, feedStale }` of the
 *   response that carried them (observedAt is this device's receipt).
 * - `latestPlays`: provider game id -> `{ play (provider row), observedAt,
 *   providerFetchedAt, ageMs, stale }` from that game's plays response.
 * - `enabled: false` (the dev sandbox) returns an empty map.
 *
 * Only live games with a clock anchor are included. An entry whose clock is
 * unchanged keeps its previous object, and an unchanged map is returned as
 * `previous`. Presentation only: never feed it into win probability, pace,
 * progress, replay, reconciliation, or charts.
 */
export function buildBdlLiveClockGames(previous, rawGames, {
  gamesSample = null,
  latestPlays = null,
  enabled = true,
} = {}) {
  const previousMap = previous instanceof Map ? previous : new Map();
  if (!enabled || !gamesSample || !Array.isArray(rawGames) || !rawGames.length) {
    return previousMap.size ? new Map() : previousMap;
  }
  const next = new Map();
  let changed = false;
  rawGames.forEach((rawGame) => {
    const normalized = rawGame ? normalizeBdlScoreboardGame(rawGame) : null;
    if (!normalized || normalized.status !== 'live' || !normalized.live?.clock) return;
    const gameId = String(rawGame.id);
    const previousGame = previousMap.get(gameId) ?? null;
    const playSample = latestPlays?.[gameId] ?? null;
    const latestPlay = playSample?.play
      ? buildBdlLatestPlaySample(playSample.play, normalized, playSample)
      : null;
    const resolved = resolveBdlLiveClockGame(previousGame, {
      ...normalized,
      scoreboardProvider: 'balldontlie',
    }, {
      observedAt: gamesSample.observedAt,
      providerFetchedAt: gamesSample.providerFetchedAt,
      ageMs: gamesSample.ageMs,
      feedStale: gamesSample.feedStale === true,
      latestPlay,
    });
    if (!resolved?.live?.providerClockAnchor) return;
    const entry = previousGame && sameClockGame(previousGame, resolved) ? previousGame : resolved;
    if (entry !== previousGame) changed = true;
    next.set(gameId, entry);
  });
  if (!changed && next.size === previousMap.size) return previousMap;
  return next;
}

/**
 * Apply post-play scores to a live scorecard when the latest-play lane has
 * moved at least as far through the game, or its provider response is fresher
 * than the current scoreboard snapshot. An older or stale play must never
 * roll a score back.
 */
export function mergeBdlLatestPlayScore(game, latestPlay) {
  if (game?.provider !== 'balldontlie' || game.status !== 'live' || !game.live) return game;
  if (!latestPlay?.play || latestPlay.stale === true) return game;

  const awayScore = latestPlay.play.awayScore;
  const homeScore = latestPlay.play.homeScore;
  if (!Number.isFinite(awayScore) || !Number.isFinite(homeScore)) return game;

  // Plays can lag the Games total at the same clock (most visibly when a
  // touchdown row arrives before its conversion row). A play may advance a
  // score, but score reductions/corrections remain authoritative to Games.
  const currentAwayScore = asScore(game.awayScore ?? game.score?.away);
  const currentHomeScore = asScore(game.homeScore ?? game.score?.home);
  if ((currentAwayScore != null && awayScore < currentAwayScore)
    || (currentHomeScore != null && homeScore < currentHomeScore)) {
    return game;
  }

  const playProgress = getBdlClockProgress(latestPlay.play.period, latestPlay.play.time);
  if (playProgress == null) return game;
  const gameProgress = getBdlClockProgress(game.live.period, game.live.clock);
  const playFetchedAt = latestPlayFetchedAt(latestPlay);
  const gameFetchedAt = gameProviderFetchedAt(game);
  if (gameProgress != null && playProgress <= gameProgress
    && (playFetchedAt == null || gameFetchedAt == null || playFetchedAt <= gameFetchedAt)) {
    return game;
  }

  return {
    ...game,
    score: { away: awayScore, home: homeScore },
    awayScore,
    homeScore,
  };
}

function periodBoundaryValues(play) {
  return [play?.text, play?.short_text, play?.type_text, play?.type_abbreviation, play?.type_slug]
    .map((value) => String(value ?? '').trim().replace(/[_.-]+/g, ' '))
    .filter(Boolean);
}

function isEndOfGamePlay(play) {
  return periodBoundaryValues(play).some((value) => /^end(?:\s+of)?\s+game$/i.test(value));
}

function isTwoMinuteWarningPlay(play) {
  return periodBoundaryValues(play).some((value) => /^two\s+minute\s+warning$/i.test(value));
}

function isPeriodBoundaryPlay(play) {
  return periodBoundaryValues(play)
    .some((value) => /^end(?:\s+of)?\s+(?:quarter(?:\s*[1-4])?|half|game)$/i.test(value));
}

// One chronological order for every surface: game clock, then wallclock, then
// arrival order (`playByPlay/playOrder.js`).
const sortBdlPlaysChronologically = sortPlaysChronologically;

/** The provider row that the full drilldown feed will place last. */
export function getLatestBdlScorePlay(plays = []) {
  return sortBdlPlaysChronologically(plays).at(-1) ?? null;
}

function playClockSeconds(play) {
  return parseClockSeconds(play?.clock_display ?? play?.clock, { strict: true });
}

function displayPlayClock(play) {
  const seconds = playClockSeconds(play);
  if (seconds == null) return null;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * Describe the rare final state where the provider closes a game at the
 * two-minute warning. The explicit stoppage plus equal wallclock timestamps
 * distinguish it from a normal final snap whose remaining clock expires
 * without generating another play row.
 */
function getBdlFinalGameTerminal(plays = [], gameStatus) {
  if (gameStatus !== 'final') return null;
  const chronological = sortBdlPlaysChronologically(plays);
  const terminalIndex = chronological.length - 1;
  if (terminalIndex < 1 || !isEndOfGamePlay(chronological[terminalIndex])) return null;

  const terminal = chronological[terminalIndex];
  const preceding = chronological[terminalIndex - 1];
  if (!isTwoMinuteWarningPlay(preceding)) return null;
  const terminalAt = Date.parse(terminal?.wallclock ?? '');
  const precedingAt = Date.parse(preceding?.wallclock ?? '');
  const remaining = playClockSeconds(preceding);
  if (!Number.isFinite(terminalAt) || terminalAt !== precedingAt || remaining == null || remaining <= 0) return null;
  return {
    kind: 'ended-with-time-remaining',
    clock: displayPlayClock(preceding),
  };
}

// Clock stoppages, and the kickoff that follows a score. None of them are
// snaps the offense ran, so none of them belong in a drive's play count even
// though they stay in the play list. The stoppages are shared with the field
// graphics, which have to reject the same rows for the same reason.
const UNCOUNTED_SLUGS = new Set([...NON_SNAP_SLUGS, 'kickoff']);

function isCountedPlay(play) {
  return !UNCOUNTED_SLUGS.has(String(play?.typeSlug ?? ''));
}

function countedPlays(plays) {
  return plays.filter(isCountedPlay).length;
}

// Q1-Q2, Q3-Q4, then overtime. A drive can run across a quarter break but
// never across halftime, and the provider's own end-of-half marker is filtered
// out before grouping, so the period is the only thing left to split on.
function halfOf(play) {
  const period = Number(play?.period);
  return Number.isFinite(period) && period >= 1 ? Math.ceil(period / 2) : null;
}

/**
 * What the drive is called, from how it ended.
 *
 * A scoring drive is named by its scoring play, because the kickoff that
 * follows the score now sits at the end of the drive that produced it. Every
 * other drive is named by its last play, which since the grouping fix is the
 * punt, the miss or the turnover that actually ended the possession rather
 * than the opening play of the next one.
 */
function inferDriveResult(plays) {
  // The scoring play's slug settles it before its text does. A touchdown's
  // description is the highlight line — "Jared Wayne 5 Yd pass from Davis
  // Mills" — and never contains the word, so reading only the text labelled
  // every touchdown drive a plain "Drive".
  const scoringPlay = [...plays].reverse().find((play) => play.scoring);
  const scoringSlug = String(scoringPlay?.typeSlug ?? '').toLowerCase();
  const scoringText = scoringPlay?.description ?? '';
  if (/touchdown/.test(scoringSlug) || /touchdown/i.test(scoringText)) return 'Touchdown';
  if (/safety/.test(scoringSlug) || /safety/i.test(scoringText)) return 'Safety';
  if (/field.?goal/.test(scoringSlug) || /field goal/i.test(scoringText)) return 'Field Goal';

  // The play the possession actually ended on — not the clock stoppage that
  // followed it, and not the kickoff that ends a scoring drive.
  const finishing = [...plays].reverse().find(isCountedPlay) ?? plays.at(-1);
  const text = finishing?.description ?? '';
  if (/touchdown/i.test(text)) return 'Touchdown';
  if (/intercept/i.test(text)) return 'Interception';
  if (/fumble/i.test(text)) return 'Fumble';
  // "No Good" has to be read before "field goal" or a miss reads as a make.
  if (/no good|is blocked|blocked by/i.test(text)) return 'Missed FG';
  if (/field goal/i.test(text)) return 'Field Goal';
  if (/punt/i.test(text)) return 'Punt';
  // The provider never spells a turnover on downs out; the fourth down that
  // came up short is the only record of it.
  if (/turnover on downs|downs/i.test(text) || isTurnoverOnDowns(finishing)) return 'Downs';
  if (/kneel|end of (?:half|game)/i.test(text)) {
    return Number(finishing?.period) >= 4 ? 'End of game' : 'End of half';
  }
  return 'Drive';
}

/**
 * A drive is a possession, so it needs at least one play the offense ran.
 *
 * The kickoff that opens a half belongs to the kicking team but has no drive
 * of theirs to end, so on its own it would stand as a one-play drive. Fold any
 * group that is nothing but a kickoff and clock stoppages into the possession
 * it leads into. Anything with a real play in it is a drive, including feeds
 * that report no down and distance at all.
 */
function foldGroupsWithoutSnaps(groups) {
  const isTransitionOnly = (group) => group.plays
    .every((play) => UNCOUNTED_SLUGS.has(String(play?.typeSlug ?? '')));
  const drives = [];
  let pending = [];
  groups.forEach((group) => {
    if (isTransitionOnly(group)) {
      pending.push(...group.plays);
      return;
    }
    group.plays = [...pending, ...group.plays];
    pending = [];
    drives.push(group);
  });
  if (pending.length) {
    if (drives.length) drives.at(-1).plays.push(...pending);
    else drives.push({ team: groups[0]?.team ?? null, plays: pending });
  }
  return drives;
}

function describeDrive(group, index) {
  const { plays } = group;
  const scoringPlay = [...plays].reverse().find((play) => play.scoring);
  const playCount = countedPlays(plays);
  return {
    id: `drive-${index + 1}`,
    team: group.team,
    quarter: plays.at(-1)?.quarter ?? plays[0]?.quarter ?? 'Game',
    result: inferDriveResult(plays),
    // Only a drive that actually scored carries a score. Every play reports the
    // running score, so taking the latest one marked every drive as scoring.
    score: scoringPlay?.score ?? '',
    playCount,
    summary: `${playCount} ${playCount === 1 ? 'play' : 'plays'}`,
    plays,
    // Field extrema so callers can size an axis without rescanning plays.
    startYardsToEndzone: plays.find((play) => play.startYardsToEndzone != null)?.startYardsToEndzone ?? null,
    endYardsToEndzone: [...plays].reverse().find((play) => play.endYardsToEndzone != null)?.endYardsToEndzone ?? null,
  };
}

export function groupBdlPlaysIntoDrives(plays = [], game, { playerNumbers = null } = {}) {
  const homeTeam = game?.home?.id ?? null;
  const awayTeam = game?.away?.id ?? null;
  const nameHints = collectPlayNames(plays);
  const normalized = enrichPlaySequenceContext(sortBdlPlaysChronologically(plays)
    .filter((play) => !isPeriodBoundaryPlay(play))
    .map((play) => normalizeBdlScorePlay(play, game, { nameHints, playerNumbers }))
    .filter(Boolean), { homeTeam, awayTeam });

  // Group by the team that ran each play, not by `team` — which names whoever
  // finished with the ball. Grouping on `team` filed a punt under the returning
  // side, so every drive opened with the previous possession's last play and
  // ran two possessions long.
  const groups = [];
  normalized.forEach((play) => {
    const current = groups.at(-1);
    // The adapter's shared resolution (`resolveOffenseDefenseTeams`), which
    // also honours a provider `defense_team`.
    const team = play.offenseTeam ?? current?.team ?? awayTeam ?? 'NFL';
    const half = halfOf(play) ?? current?.half ?? null;
    // Halftime always breaks the drive, even when the same offense takes the
    // field on both sides of it — otherwise the second-half kickoff lands at
    // the end of that team's last first-half possession.
    if (!current || current.team !== team || current.half !== half) {
      groups.push({ team, half, plays: [play] });
      return;
    }
    current.plays.push(play);
  });

  return foldGroupsWithoutSnaps(groups).map(describeDrive);
}

function isReported(value) {
  return value !== null && value !== undefined && value !== '';
}

function asNumberOrNull(value) {
  if (!isReported(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function formatStat(value, { digits = null } = {}) {
  const number = asNumberOrNull(value);
  if (number == null) return '—';
  if (digits != null) return number.toFixed(digits);
  return Number.isInteger(number) ? String(number) : String(Math.round(number * 10) / 10);
}

function ratio(numerator, denominator) {
  const top = asNumberOrNull(numerator);
  const bottom = asNumberOrNull(denominator);
  if (top == null || bottom == null) return null;
  return bottom > 0 ? top / bottom : 0;
}

function reportedPair(away, home) {
  return isReported(away) || isReported(home);
}

function comparison(label, away, home, direction = 'higher', extra = {}) {
  if (!reportedPair(away, home)) return null;
  return {
    label,
    away: isReported(away) ? away : '—',
    home: isReported(home) ? home : '—',
    direction,
    ...extra,
  };
}

function makeGroup(id, label, stats) {
  const available = stats.filter(Boolean);
  return available.length ? { id, label, stats: available } : null;
}

function parsePossessionSeconds(value) {
  const explicit = asNumberOrNull(value?.possession_time_seconds);
  if (explicit != null) return explicit;
  const match = String(value?.possession_time ?? '').trim().match(/^(\d+):(\d{2})$/);
  return match ? (Number(match[1]) * 60) + Number(match[2]) : null;
}

function efficiencyValue(row, prefix) {
  const supplied = firstString(row?.[`${prefix}_efficiency`]);
  if (supplied) return supplied.replace('-', '–');
  const made = asNumberOrNull(row?.[`${prefix}_conversions`]);
  const attempts = asNumberOrNull(row?.[`${prefix}_attempts`]);
  return made == null || attempts == null ? null : `${made}–${attempts}`;
}

function buildTeamStatGroups(teamStats = [], playerStats = [], awayId, homeId) {
  const byTeam = new Map(teamStats.map((row) => [firstString(row?.team?.abbreviation)?.toUpperCase(), row]));
  const away = byTeam.get(awayId);
  const home = byTeam.get(homeId);
  if (!away && !home) return [];

  const sumPlayerStat = (teamId, key) => playerStats
    .filter((row) => firstString(row?.team?.abbreviation)?.toUpperCase() === teamId)
    .reduce((total, row) => total + (asNumberOrNull(row?.[key]) ?? 0), 0);
  const awaySacks = sumPlayerStat(awayId, 'defensive_sacks');
  const homeSacks = sumPlayerStat(homeId, 'defensive_sacks');
  const downs = (row, prefix) => ratio(row?.[`${prefix}_conversions`], row?.[`${prefix}_attempts`]);
  const redZone = (row) => ratio(row?.red_zone_scores, row?.red_zone_attempts);
  const penaltyValue = (row) => isReported(row?.penalties) || isReported(row?.penalty_yards)
    ? `${row?.penalties ?? '—'}–${row?.penalty_yards ?? '—'}`
    : null;

  return [
    makeGroup('offense', 'Offense', [
      comparison('Total yards', away?.total_yards, home?.total_yards),
      comparison('Passing yards', away?.net_passing_yards, home?.net_passing_yards),
      comparison('Rushing yards', away?.rushing_yards, home?.rushing_yards),
      comparison('Yards per play', away?.yards_per_play, home?.yards_per_play),
      comparison('First downs', away?.first_downs, home?.first_downs),
    ]),
    makeGroup('defense', 'Defense', [
      comparison('Passing yards allowed', home?.net_passing_yards, away?.net_passing_yards, 'lower'),
      comparison('Rushing yards allowed', home?.rushing_yards, away?.rushing_yards, 'lower'),
      comparison('Sacks', awaySacks, homeSacks),
      comparison('Takeaways', home?.turnovers, away?.turnovers),
    ]),
    makeGroup('situational', 'Situational', [
      comparison('Third down', efficiencyValue(away, 'third_down'), efficiencyValue(home, 'third_down'), 'higher', {
        awayRatio: downs(away, 'third_down'), homeRatio: downs(home, 'third_down'),
      }),
      comparison('Fourth down', efficiencyValue(away, 'fourth_down'), efficiencyValue(home, 'fourth_down'), 'higher', {
        awayRatio: downs(away, 'fourth_down'), homeRatio: downs(home, 'fourth_down'),
      }),
      comparison(
        'Red zone',
        isReported(away?.red_zone_scores) || isReported(away?.red_zone_attempts) ? `${away?.red_zone_scores ?? '—'}–${away?.red_zone_attempts ?? '—'}` : null,
        isReported(home?.red_zone_scores) || isReported(home?.red_zone_attempts) ? `${home?.red_zone_scores ?? '—'}–${home?.red_zone_attempts ?? '—'}` : null,
        'higher',
        { awayRatio: redZone(away), homeRatio: redZone(home) },
      ),
    ]),
    makeGroup('discipline', 'Discipline', [
      comparison('Turnovers', away?.turnovers, home?.turnovers, 'lower'),
      comparison('Penalties', penaltyValue(away), penaltyValue(home), 'lower', {
        awayRatio: asNumberOrNull(away?.penalty_yards), homeRatio: asNumberOrNull(home?.penalty_yards),
      }),
    ]),
    makeGroup('possession', 'Possession', [
      comparison('Time of possession', firstString(away?.possession_time), firstString(home?.possession_time), 'neutral', {
        awayRatio: parsePossessionSeconds(away), homeRatio: parsePossessionSeconds(home),
      }),
      comparison('Offensive plays', away?.total_offensive_plays, home?.total_offensive_plays, 'neutral'),
    ]),
  ].filter(Boolean);
}

// The handful of team numbers that say how a game is going, in reading order:
// how each offense is moving, who is giving the ball away, who is getting to
// the quarterback, who is staying on the field. Everything else lives on the
// game's Scores page.
const GAME_HIGHLIGHT_LABELS = [
  'Total yards',
  'Passing yards',
  'Rushing yards',
  'Turnovers',
  'Sacks',
  'Third down',
  'Time of possession',
];

/**
 * Headline team stats for one game from a Scores detail payload, using the same
 * builder as the Scores page so the two never disagree. Ids are the provider's
 * team abbreviations. Empty when the provider has no team stats yet.
 */
export function buildGameStatHighlights(detail, awayId, homeId) {
  const groups = buildTeamStatGroups(detail?.teamStats ?? [], detail?.playerStats ?? [], awayId, homeId);
  const byLabel = new Map(groups.flatMap((group) => group.stats).map((stat) => [stat.label, stat]));
  return GAME_HIGHLIGHT_LABELS.map((label) => byLabel.get(label)).filter(Boolean);
}

function playerName(row) {
  return [row?.player?.first_name, row?.player?.last_name].filter(Boolean).join(' ').trim() || 'Unknown player';
}

function playerTeam(row) {
  return firstString(row?.team?.abbreviation, row?.player?.team?.abbreviation, 'NFL')?.toUpperCase() ?? 'NFL';
}

function playerTeamName(row) {
  return firstString(
    row?.team?.full_name,
    row?.team?.name,
    row?.player?.team?.full_name,
    row?.player?.team?.name,
    playerTeam(row),
  ) ?? playerTeam(row);
}

function hasProduction(row, keys) {
  return keys.some((key) => (asNumberOrNull(row?.[key]) ?? 0) !== 0);
}

function makePlayerGroup(id, label, columns, rows, keys, values, primaryKey, quarterStats = null) {
  const available = rows
    .filter((row) => hasProduction(row, keys))
    .sort((left, right) => (asNumberOrNull(right?.[primaryKey]) ?? 0) - (asNumberOrNull(left?.[primaryKey]) ?? 0))
    .map((row) => {
      const key = getStatisticsPlayerKey(row);
      return {
        key,
        team: playerTeam(row),
        teamName: playerTeamName(row),
        player: playerName(row),
        position: firstString(row?.player?.position_abbreviation)?.toUpperCase() ?? null,
        height: formatPlayerHeight(row?.player?.height),
        weight: formatPlayerWeight(row?.player?.weight),
        values: values(row),
        quarterValues: quarterStats?.byPlayer?.[key]?.[id] ?? null,
      };
    });
  return available.length ? { id, label, columns, rows: available } : null;
}

function buildPlayerGroups(rows = [], quarterStats = null) {
  const totalReturns = (row) => (asNumberOrNull(row?.kick_returns) ?? 0) + (asNumberOrNull(row?.punt_returns) ?? 0);
  const totalReturnYards = (row) => (asNumberOrNull(row?.kick_return_yards) ?? 0) + (asNumberOrNull(row?.punt_return_yards) ?? 0);
  return [
    makePlayerGroup('passing', 'Passing', ['C/ATT', 'YDS', 'TD', 'INT', 'RTG'], rows,
      ['passing_attempts', 'passing_completions', 'passing_yards', 'passing_touchdowns', 'passing_interceptions'],
      (row) => [`${formatStat(row.passing_completions)}/${formatStat(row.passing_attempts)}`, formatStat(row.passing_yards), formatStat(row.passing_touchdowns), formatStat(row.passing_interceptions), formatStat(row.qb_rating, { digits: 1 })],
      'passing_yards', quarterStats),
    makePlayerGroup('rushing', 'Rushing', ['CAR', 'YDS', 'AVG', 'TD', 'LONG'], rows,
      ['rushing_attempts', 'rushing_yards', 'rushing_touchdowns'],
      (row) => [formatStat(row.rushing_attempts), formatStat(row.rushing_yards), formatStat(row.yards_per_rush_attempt, { digits: 1 }), formatStat(row.rushing_touchdowns), formatStat(row.long_rushing)],
      'rushing_yards', quarterStats),
    makePlayerGroup('receiving', 'Receiving', ['REC', 'TGT', 'YDS', 'AVG', 'TD'], rows,
      ['receptions', 'receiving_targets', 'receiving_yards', 'receiving_touchdowns'],
      (row) => [formatStat(row.receptions), formatStat(row.receiving_targets), formatStat(row.receiving_yards), formatStat(row.yards_per_reception, { digits: 1 }), formatStat(row.receiving_touchdowns)],
      'receiving_yards', quarterStats),
    makePlayerGroup('defense', 'Defense', ['TOT', 'SOLO', 'SACK', 'TFL', 'PD'], rows,
      ['total_tackles', 'solo_tackles', 'defensive_sacks', 'tackles_for_loss', 'passes_defended'],
      (row) => [formatStat(row.total_tackles), formatStat(row.solo_tackles), formatStat(row.defensive_sacks, { digits: 1 }), formatStat(row.tackles_for_loss), formatStat(row.passes_defended)],
      'total_tackles', quarterStats),
    makePlayerGroup('kicking', 'Kicking', ['FG', 'LONG', 'XP', 'PTS'], rows,
      ['field_goal_attempts', 'field_goals_made', 'extra_points_made', 'total_points'],
      (row) => [`${formatStat(row.field_goals_made)}/${formatStat(row.field_goal_attempts)}`, formatStat(row.long_field_goal_made), formatStat(row.extra_points_made), formatStat(row.total_points)],
      'total_points', quarterStats),
    makePlayerGroup('punting', 'Punting', ['PUNTS', 'AVG', 'IN 20', 'LONG'], rows,
      ['punts', 'punt_yards', 'punts_inside_20'],
      (row) => [formatStat(row.punts), formatStat(row.gross_avg_punt_yards, { digits: 1 }), formatStat(row.punts_inside_20), formatStat(row.long_punt)],
      'punt_yards', quarterStats),
    makePlayerGroup('returns', 'Returns', ['RET', 'YDS', 'AVG', 'LONG'], rows,
      ['kick_returns', 'kick_return_yards', 'punt_returns', 'punt_return_yards'],
      (row) => {
        const returns = totalReturns(row);
        const yards = totalReturnYards(row);
        return [String(returns), String(yards), returns ? (yards / returns).toFixed(1) : '—', formatStat(Math.max(asNumberOrNull(row.long_kick_return) ?? 0, asNumberOrNull(row.long_punt_return) ?? 0))];
      },
      'kick_return_yards', quarterStats),
  ].filter(Boolean);
}

function shortPlayerName(row) {
  const first = firstString(row?.player?.first_name);
  const last = firstString(row?.player?.last_name);
  return [first ? `${first[0]}.` : null, last].filter(Boolean).join(' ') || '—';
}

function buildLeaders(rows = [], awayId, homeId) {
  const categories = [
    { label: 'Passing', key: 'passing_yards', suffix: 'YDS', touchdownKey: 'passing_touchdowns' },
    { label: 'Rushing', key: 'rushing_yards', suffix: 'YDS', touchdownKey: 'rushing_touchdowns' },
    { label: 'Receiving', key: 'receiving_yards', suffix: 'YDS', touchdownKey: 'receiving_touchdowns' },
  ];
  const leaderFor = (teamId, category) => rows
    .filter((row) => playerTeam(row) === teamId && (asNumberOrNull(row?.[category.key]) ?? 0) > 0)
    .sort((left, right) => Number(right[category.key]) - Number(left[category.key]))[0];
  return categories.map((category) => {
    const away = leaderFor(awayId, category);
    const home = leaderFor(homeId, category);
    if (!away && !home) return null;
    const copy = (row) => {
      if (!row) return '—';
      const touchdowns = asNumberOrNull(row[category.touchdownKey]) ?? 0;
      return `${shortPlayerName(row)} · ${formatStat(row[category.key])} ${category.suffix}${touchdowns ? `, ${touchdowns} TD` : ''}`;
    };
    return { label: category.label, away: copy(away), home: copy(home) };
  }).filter(Boolean);
}

function normalizeQuarterValues(game, rawGame) {
  const rawAway = [1, 2, 3, 4].map((quarter) => asNumberOrNull(rawGame?.[`visitor_team_q${quarter}`]));
  const rawHome = [1, 2, 3, 4].map((quarter) => asNumberOrNull(rawGame?.[`home_team_q${quarter}`]));
  const awayOt = asNumberOrNull(rawGame?.visitor_team_ot);
  const homeOt = asNumberOrNull(rawGame?.home_team_ot);
  if (awayOt != null || homeOt != null) {
    rawAway.push(awayOt);
    rawHome.push(homeOt);
  }
  const fallback = game?.quarterScores ?? { away: null, home: null };
  const away = rawAway.some((value) => value != null) ? rawAway : fallback.away ?? [];
  const home = rawHome.some((value) => value != null) ? rawHome : fallback.home ?? [];
  const length = Math.max(away.length, home.length);
  if (!length) return { labels: [], away: [], home: [] };
  const completed = game?.status === 'final';
  const valueFor = (values, index) => {
    const value = values[index];
    return value == null ? completed ? 0 : '—' : value;
  };
  return {
    labels: [...Array.from({ length }, (_, index) => index < 4 ? String(index + 1) : 'OT'), 'T'],
    away: [...Array.from({ length }, (_, index) => valueFor(away, index)), game?.score?.away ?? rawGame?.visitor_team_score ?? '—'],
    home: [...Array.from({ length }, (_, index) => valueFor(home, index)), game?.score?.home ?? rawGame?.home_team_score ?? '—'],
  };
}

export function buildScoreDetailFromGame(game, {
  providerDetail = null,
  detailStatus = 'unavailable',
  detailError = null,
  rawPlays = providerDetail?.plays ?? [],
  playsStatus = detailStatus,
  playsError = detailError,
} = {}) {
  const rawGame = providerDetail?.game ?? null;
  const teamStats = providerDetail?.teamStats ?? [];
  const playerStats = providerDetail?.playerStats ?? [];
  const quarterValues = normalizeQuarterValues(game, rawGame);
  const detailsProvider = game?.detailsProvider ?? game?.provider;
  const supportsBdlDetail = detailsProvider === 'balldontlie';
  // Jersey numbers for penalty sentences, from the game's own player lines.
  const playerNumbers = buildPlayerNumbers(playerStats.map((row) => ({
    team: row?.team?.abbreviation ?? row?.team,
    name: [row?.player?.first_name, row?.player?.last_name].filter(Boolean).join(' '),
    number: row?.player?.jersey_number,
  })));
  const drives = supportsBdlDetail ? groupBdlPlaysIntoDrives(rawPlays, game, { playerNumbers }) : [];
  const terminal = supportsBdlDetail ? getBdlFinalGameTerminal(rawPlays, game?.status) : null;
  const awayId = game?.away?.id ?? teamFromBdl(rawGame?.visitor_team).id;
  const homeId = game?.home?.id ?? teamFromBdl(rawGame?.home_team).id;
  const statGroups = buildTeamStatGroups(teamStats, playerStats, awayId, homeId);
  const quarterStats = supportsBdlDetail
    ? buildPlayerQuarterStats({
      plays: drives.flatMap((drive) => drive.plays),
      players: playerStats,
      homeTeam: homeId,
      awayTeam: awayId,
      quarterLabels: quarterValues.labels,
    })
    : null;
  const playerGroups = buildPlayerGroups(playerStats, quarterStats);
  const playByPlayAvailable = detailStatus === 'ready' && drives.length > 0;
  const lastSnap = drives.at(-1)?.plays.findLast((play) => !isNonSnapPlay(play));
  const playPossession = Number(lastSnap?.period) === Number(game?.live?.period)
    ? gameTeamId(game, lastSnap?.team)
    : null;
  return {
    status: game?.status ?? 'scheduled',
    statusLabel: game?.statusLabel ?? 'Scheduled',
    venue: rawGame?.venue ?? game?.venue ?? 'Venue TBD',
    network: game?.network ?? 'TV TBD',
    away: game?.away ?? teamFromBdl(rawGame?.visitor_team),
    home: game?.home ?? teamFromBdl(rawGame?.home_team),
    score: game?.score ?? { away: null, home: null },
    possession: game?.live?.possession ?? playPossession,
    quarterLabels: quarterValues.labels,
    lineScore: {
      away: quarterValues.away,
      home: quarterValues.home,
    },
    leaders: buildLeaders(playerStats, awayId, homeId),
    statGroups,
    playerGroups,
    scoring: drives.flatMap((drive) => drive.plays.filter((play) => play.scoring).map((play) => ({
      quarter: play.quarter,
      time: play.time,
      team: play.team,
      title: play.description,
      detail: play.type ?? 'BALLDONTLIE play-by-play',
      score: play.score ?? 'Score unavailable',
    }))),
    drives,
    terminal,
    provider: detailsProvider ?? 'espn',
    coverage: {
      plays: playByPlayAvailable,
      playsStatus,
      playsError,
      scoreboard: true,
      teamStats: detailStatus === 'ready' && statGroups.length > 0,
      playerStats: detailStatus === 'ready' && playerGroups.length > 0,
      scoring: drives.some((drive) => drive.plays.some((play) => play.scoring)),
      detailStatus,
      detailError,
    },
    cache: providerDetail?.cache ?? null,
  };
}
