// pushEvents.js — pure functions that turn provider game and play snapshots
// into notification events. No I/O: the watcher (pushWatcher.js) owns fetching
// and the dispatcher (pushDispatcher.js) owns delivery.
// See docs/Push Notifications.md.

import { buildAppPath } from '../src/utils/appRoutes.js';
import { getPostseasonWeekId } from '../src/utils/nflPostseason.js';
import { getTeamAbbr } from '../src/utils/liveScoringFeed.js';
import { classifyNflGameStatus, NFL_GAME_STATUS, readLivePeriod } from '../src/utils/nflGameStatus.js';
import { classifyPlay as classifyFieldPlay } from '../src/utils/nflPlays/fieldGeometry.js';
import { parseFumbleCredit } from '../src/utils/nflPlays/playNarrative.js';
import { isKickReturnPlay, normalizeCanonicalPlay } from '../src/utils/playByPlay/normalizePlay.js';
import { sortPlaysChronologically } from '../src/utils/playByPlay/playOrder.js';
import { extractReturnYards, isWipedOut } from '../src/utils/playByPlay/playStatDelta.js';

export const BIG_PLAY_RULES = Object.freeze({
  scrimmageYards: 25,
  returnYards: 40,
  fieldGoalYards: 50,
  sackMinDown: 3,
  fantasyPoints: 6,
});

// Kickoff clusters further apart than this are separate game windows. Sunday's
// 4:05 and 4:25 games share a window; the 1:00 games do not.
export const GAME_WINDOW_GAP_MS = 60 * 60 * 1_000;

const ORDINAL = ['', '1st', '2nd', '3rd', '4th'];

function periodLabel(period) {
  if (period == null) return '';
  return period <= 4 ? `${ORDINAL[period]} quarter` : period === 5 ? 'overtime' : `${period - 4}OT`;
}

function shortPeriod(period) {
  if (period == null) return '';
  return period <= 4 ? `Q${period}` : period === 5 ? 'OT' : `${period - 4}OT`;
}

function finiteOrNull(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** The flat game record every event builder reads. */
export function describeGame(game) {
  if (!game?.id) return null;
  const kickoffMs = Date.parse(game.date ?? game.kickoff ?? '');
  return {
    gameId: String(game.id),
    homeTeam: getTeamAbbr(game.home_team ?? game.home),
    awayTeam: getTeamAbbr(game.visitor_team ?? game.away),
    homeScore: finiteOrNull(game.home_team_score ?? game.home_score) ?? 0,
    awayScore: finiteOrNull(game.visitor_team_score ?? game.away_score) ?? 0,
    status: classifyNflGameStatus(game),
    period: readLivePeriod(game),
    kickoffMs: Number.isFinite(kickoffMs) ? kickoffMs : null,
    week: finiteOrNull(game.week),
    season: finiteOrNull(game.season),
    postseason: game.postseason === true,
  };
}

export function scoreTitle(game, { awayScore = game.awayScore, homeScore = game.homeScore, suffix = '' } = {}) {
  return `${game.awayTeam} ${awayScore}, ${game.homeTeam} ${homeScore}${suffix ? ` · ${suffix}` : ''}`;
}

// The phase is explicit so a saved Preseason choice cannot hide the game, and
// a playoff game names its round: its week number is also a regular week.
export function gameUrl(game) {
  return buildAppPath({
    activeTab: 'statistics',
    statisticsView: 'scores',
    statisticsScoresSeason: game.season ?? undefined,
    statisticsScoresPhase: 'regular',
    statisticsScoresWeek: (game.postseason ? getPostseasonWeekId(game.week) : game.week) ?? undefined,
    statisticsScoresGameId: game.gameId,
  });
}

export function matchupUrl(week) {
  return buildAppPath({ activeTab: 'fantasy', companionView: 'matchups', matchupWeek: week ?? undefined });
}

export function gameTag(gameId) {
  return `game-${gameId}`;
}

export function matchupTag(leagueId, rosterId) {
  return `mu-${leagueId}-${rosterId}`;
}

/**
 * Game-state events between two snapshots of one game: kickoff, each quarter
 * that ended, and the final. `memory` carries the periods already announced so
 * halftime (read from status) and the 2→3 period change do not both fire.
 */
export function detectGameStateEvents(previous, next, memory = {}) {
  const events = [];
  const ended = new Set(memory.endedPeriods ?? []);
  if (!next) return { events, memory: { endedPeriods: [...ended] } };
  const wasScheduled = !previous || previous.status === NFL_GAME_STATUS.SCHEDULED;
  const isLive = next.status === NFL_GAME_STATUS.LIVE || next.status === NFL_GAME_STATUS.HALFTIME;

  if (previous && wasScheduled && isLive && !memory.kickedOff) {
    events.push({ kind: 'kickoff' });
  }

  if (next.status === NFL_GAME_STATUS.FINAL) {
    if (previous && previous.status !== NFL_GAME_STATUS.FINAL && !memory.finalSent) {
      events.push({ kind: 'final', overtime: (previous.period ?? next.period ?? 4) > 4 });
    }
    return {
      events,
      memory: { endedPeriods: [...ended], kickedOff: true, finalSent: true },
    };
  }

  if (previous && isLive) {
    const announce = (period, halftime = false) => {
      if (period < 1 || ended.has(period)) return;
      ended.add(period);
      events.push({ kind: 'quarter', period, halftime });
    };
    // Only quarters the watcher saw end. A first sighting mid-game has no
    // `previous`, so earlier quarters are never announced late.
    const from = previous.period;
    const to = next.period;
    if (from != null && to != null && to > from) {
      for (let period = from; period < to; period += 1) announce(period, period === 2);
    }
    if (next.status === NFL_GAME_STATUS.HALFTIME) announce(2, true);
  }

  return {
    events,
    memory: { endedPeriods: [...ended], kickedOff: Boolean(memory.kickedOff || isLive), finalSent: false },
  };
}

/** NFL events (one per subscriber-facing type) for one game-state change. */
export function buildGameStateNflEvents(game, stateEvent) {
  const url = gameUrl(game);
  const tag = gameTag(game.gameId);
  if (stateEvent.kind === 'kickoff') {
    return [{
      key: `nfl.kickoff:${game.gameId}`,
      type: 'nfl.kickoff',
      tag,
      title: `${game.awayTeam} at ${game.homeTeam}`,
      line: 'Kickoff.',
      url,
    }];
  }
  if (stateEvent.kind === 'quarter') {
    const label = stateEvent.halftime ? 'Halftime' : `End of ${periodLabel(stateEvent.period)}`;
    return [{
      key: `nfl.quarter:${game.gameId}:${stateEvent.period}`,
      type: 'nfl.quarter',
      tag,
      title: scoreTitle(game, { suffix: label }),
      line: `${label}: ${leaderLine(game)}`,
      url,
    }];
  }
  if (stateEvent.kind === 'final') {
    const label = stateEvent.overtime ? 'Final/OT' : 'Final';
    return [{
      key: `nfl.final:${game.gameId}`,
      type: 'nfl.final',
      tag,
      title: scoreTitle(game, { suffix: label }),
      line: `${label}: ${leaderLine(game, { final: true })}`,
      url,
    }];
  }
  return [];
}

function leaderLine(game, { final = false } = {}) {
  if (game.homeScore === game.awayScore) return `Tied ${game.homeScore}–${game.awayScore}.`;
  const homeLeads = game.homeScore > game.awayScore;
  const leader = homeLeads ? game.homeTeam : game.awayTeam;
  const high = Math.max(game.homeScore, game.awayScore);
  const low = Math.min(game.homeScore, game.awayScore);
  return `${leader} ${final ? 'win' : 'lead'} ${high}–${low}.`;
}

function scoreKind(points, text) {
  if (points >= 6) return 'Touchdown';
  if (points === 3) return 'Field goal';
  if (points === 2) return /two.?point|2.?pt|conversion/i.test(text) ? 'Two-point conversion' : 'Safety';
  if (points === 1) return 'Extra point';
  return 'Score';
}

function playText(play) {
  const sentence = play?.narrative?.sentence ?? play?.rawDescription ?? '';
  return String(sentence).replace(/\s+/g, ' ').trim();
}

function readFieldGoalYards(text) {
  const match = /(\d{2})[ -](?:yard|yd)s?\s+field goal is good/i.exec(text) ?? /(\d{2})\s*yd\s+field goal/i.exec(text);
  return match ? Number(match[1]) : null;
}

/**
 * What one play is, for alerts: a score, a turnover, a big play, or several.
 * `scoreDelta` is the score change this play caused, computed by the caller
 * from consecutive plays' running score.
 */
export function classifyAlertPlay(play, { scoreDelta = null } = {}) {
  const text = String(play?.rawDescription ?? '');
  const result = { score: null, turnover: null, bigPlay: null };
  if (!play || !text) return result;

  if (scoreDelta && scoreDelta.points > 0) {
    result.score = { kind: scoreKind(scoreDelta.points, text), team: scoreDelta.team, points: scoreDelta.points };
  }

  if (isWipedOut(play)) return result;
  const field = classifyFieldPlay({ typeSlug: play.typeSlug, description: text, rawText: text });
  if (field.type === 'penalty' && !result.score) return result;

  const slug = String(play.typeSlug ?? '').toLowerCase();
  if (/intercept/.test(slug) || /\bINTERCEPTED\b/i.test(text)) {
    result.turnover = { kind: 'Interception', team: play.defenseTeam ?? null };
  } else if (play.turnoverOnDowns) {
    result.turnover = { kind: 'Turnover on downs', team: play.defenseTeam ?? null };
  } else {
    const fumble = parseFumbleCredit(text);
    const recoveredBy = fumble?.recoveredByTeam ? getTeamAbbr(fumble.recoveredByTeam) : null;
    const carrierTeam = isKickReturnPlay(play) ? play.defenseTeam : play.offenseTeam;
    if (recoveredBy && carrierTeam && recoveredBy !== carrierTeam) {
      result.turnover = { kind: 'Fumble lost', team: recoveredBy };
    }
  }

  const yards = finiteOrNull(play.yards ?? play.statYardage);
  if (/\bblocked\b/i.test(text) && /punt|field goal|extra point/i.test(`${slug} ${text}`)) {
    result.bigPlay = { reason: 'Blocked kick' };
  } else if (/\bsacked\b/i.test(text) && (play.startDown ?? 0) >= BIG_PLAY_RULES.sackMinDown) {
    result.bigPlay = { reason: `Sack on ${play.startDown === 4 ? '4th' : '3rd'} down` };
  } else if (result.score?.kind === 'Field goal' && (readFieldGoalYards(text) ?? 0) >= BIG_PLAY_RULES.fieldGoalYards) {
    result.bigPlay = { reason: `${readFieldGoalYards(text)}-yard field goal` };
  } else if (isKickReturnPlay(play) || /\breturn/i.test(text)) {
    const returnYards = extractReturnYards(text);
    if (returnYards != null && returnYards >= BIG_PLAY_RULES.returnYards) {
      result.bigPlay = { reason: `${returnYards}-yard return` };
    }
  } else if ((field.type === 'pass' || field.type === 'rush') && !/\bsacked\b/i.test(text)
    && yards != null && yards >= BIG_PLAY_RULES.scrimmageYards) {
    result.bigPlay = { reason: `${yards}-yard ${field.type === 'pass' ? 'pass' : 'run'}` };
  }
  return result;
}

/** Canonical plays for one game in chronological order, with each play's score change. */
export function prepareGamePlays(rawPlays = [], game) {
  const plays = rawPlays
    .map((raw, index) => {
      const play = normalizeCanonicalPlay(raw, {
        gameId: game.gameId,
        homeTeam: game.homeTeam,
        awayTeam: game.awayTeam,
        normalizeTeam: getTeamAbbr,
      });
      if (!play) return null;
      return raw?.id == null && raw?.sequence == null ? { ...play, id: `${game.gameId}-${index}` } : play;
    })
    .filter(Boolean);
  let home = 0;
  let away = 0;
  return sortPlaysChronologically(plays).map((play) => {
    const nextHome = play.homeScore ?? home;
    const nextAway = play.awayScore ?? away;
    let scoreDelta = null;
    if (nextHome > home) scoreDelta = { team: game.homeTeam, points: nextHome - home };
    else if (nextAway > away) scoreDelta = { team: game.awayTeam, points: nextAway - away };
    home = Math.max(home, nextHome);
    away = Math.max(away, nextAway);
    return { play: { ...play, id: String(play.id) }, scoreDelta, homeScore: home, awayScore: away };
  });
}

/**
 * The NFL alert for one play. `types` lists every type the play qualifies
 * for, most important first; the watcher sends it as the first type each
 * subscriber has switched on.
 */
export function buildPlayNflAlert(game, prepared) {
  const { play, scoreDelta } = prepared;
  const classified = classifyAlertPlay(play, { scoreDelta });
  const types = [];
  // An extra point alone is not an alert; the touchdown it follows already was.
  if (classified.score && classified.score.kind !== 'Extra point') types.push('nfl.score');
  if (classified.turnover) types.push('nfl.turnover');
  if (classified.bigPlay) types.push('nfl.bigPlay');
  if (!types.length) return { classified, alert: null };

  const head = classified.score && classified.score.kind !== 'Extra point'
    ? `${classified.score.kind}, ${classified.score.team}`
    : classified.turnover
      ? `${classified.turnover.kind}${classified.turnover.team ? `, ${classified.turnover.team} ball` : ''}`
      : classified.bigPlay.reason;
  const clock = [shortPeriod(play.period), play.clock].filter(Boolean).join(' ');
  return {
    classified,
    alert: {
      keyBase: `${game.gameId}:${play.id}`,
      types,
      tag: gameTag(game.gameId),
      title: scoreTitle(game, { awayScore: prepared.awayScore, homeScore: prepared.homeScore, suffix: clock }),
      line: `${head}. ${playText(play)}`.trim(),
      url: gameUrl(game),
      playKey: `${game.gameId}:${play.id}`,
    },
  };
}

/** Kickoff clusters: games whose kickoffs sit within one hour of the previous game's. */
export function groupGameWindows(games = []) {
  const sorted = games
    .filter((game) => game?.kickoffMs != null)
    .sort((left, right) => left.kickoffMs - right.kickoffMs);
  const windows = [];
  sorted.forEach((game) => {
    const last = windows.at(-1);
    if (last && game.kickoffMs - last.lastKickoffMs <= GAME_WINDOW_GAP_MS) {
      last.games.push(game);
      last.lastKickoffMs = game.kickoffMs;
    } else {
      windows.push({ id: `w-${game.kickoffMs}`, startMs: game.kickoffMs, lastKickoffMs: game.kickoffMs, games: [game] });
    }
  });
  return windows.map((window) => ({
    id: window.id,
    startMs: window.startMs,
    gameIds: window.games.map((game) => game.gameId),
    teams: new Set(window.games.flatMap((game) => [game.homeTeam, game.awayTeam])),
    standalone: window.games.length === 1,
    final: window.games.every((game) => game.status === NFL_GAME_STATUS.FINAL),
  }));
}

function signed(points) {
  const rounded = Math.round(Number(points) * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded}`;
}

/**
 * The fantasy alert for one starter's involvement in one play.
 * `event` is a Fantasy Live play event (livePlaysFeed.buildPlayEvents) and
 * `classified` the NFL classification of the same play.
 */
export function buildStarterPlayAlert({ event, classified, leagueId, rosterId, week, playerName, side, leagueName }) {
  const isScore = Boolean(classified?.score && classified.score.kind !== 'Extra point') || event.kind === 'td' || event.kind === 'fg';
  const isTurnover = Boolean(classified?.turnover) || event.kind === 'to';
  const isBig = Boolean(classified?.bigPlay) || Math.abs(Number(event.pts) || 0) >= BIG_PLAY_RULES.fantasyPoints;
  if (event.kind === 'xp' || (!isScore && !isTurnover && !isBig)) return null;
  const ownType = isScore ? 'fantasy.starterScore' : isTurnover ? 'fantasy.starterTurnover' : 'fantasy.starterBigPlay';
  const type = side === 'opponent' ? 'fantasy.opponent' : ownType;
  const who = side === 'opponent' ? `Opponent's ${playerName}` : playerName;
  return {
    key: `${type}:${leagueId}:${rosterId}:${event.sharedPlayId}:${event.playerId}`,
    type,
    tag: matchupTag(leagueId, rosterId),
    title: leagueName ? `${leagueName} · Week ${week}` : `Week ${week} matchup`,
    line: `${who} ${signed(event.pts)} pts: ${String(event.desc ?? '').replace(/\s+/g, ' ').trim()}`,
    url: matchupUrl(week),
    playKey: `${event.gameId}:${event.sharedPlayId}`,
  };
}

export function buildMatchupSummaryAlert({ type, leagueId, leagueName, rosterId, week, myPoints, opponentPoints, opponentName, windowId = null, playersLeft = null }) {
  const my = Math.round(Number(myPoints) * 100) / 100;
  const their = Math.round(Number(opponentPoints) * 100) / 100;
  const final = type === 'fantasy.matchupFinal';
  const verdict = my === their ? (final ? 'Tie' : 'Tied') : my > their ? (final ? 'Win' : 'Leading') : (final ? 'Loss' : 'Trailing');
  const left = !final && playersLeft ? ` · Players left: you ${playersLeft.mine}, them ${playersLeft.theirs}` : '';
  return {
    key: final ? `${type}:${leagueId}:${rosterId}:${week}` : `${type}:${leagueId}:${rosterId}:${week}:${windowId}`,
    type,
    tag: matchupTag(leagueId, rosterId),
    title: `${leagueName ?? 'Matchup'} · Week ${week}`,
    line: `${verdict} ${my.toFixed(2)}–${their.toFixed(2)}${opponentName ? ` vs ${opponentName}` : ''}${left}`,
    url: matchupUrl(week),
  };
}

export function buildStarterOutAlert({ leagueId, leagueName, rosterId, week, playerId, playerName, status }) {
  return {
    key: `fantasy.starterOut:${leagueId}:${rosterId}:${week}:${playerId}:${status}`,
    type: 'fantasy.starterOut',
    tag: `out-${leagueId}-${rosterId}`,
    title: `${leagueName ?? 'Lineup'} · Week ${week}`,
    line: `Your starter ${playerName} is ${status}. Check your lineup.`,
    url: matchupUrl(week),
  };
}
