// NFL tiebreakers, playoff seeding, and clinch / elimination status for the
// Statistics Standings and Playoff Picture views. Everything here is derived
// from the published schedule and its final scores, so it needs no provider key.
//
// Tiebreaker steps follow the NFL procedure (division, then wild card, two-club
// and three-or-more-club formats). Net touchdowns are not in the schedule data,
// so that step is skipped; the final coin toss is a stable alphabetical order.
//
// Clinch and elimination marks are safe: a mark appears only when no remaining
// result can undo it. See docs/Playoff Picture.md for the method.

import {
  getScheduleGameScore,
  getScheduleGameTeamId,
  getScheduleWeeks,
  isFinalScheduleGame,
} from './statisticsSchedule.js';

export const PLAYOFF_CONFERENCES = Object.freeze(['AFC', 'NFC']);

export const PLAYOFF_DIVISION_ORDER = Object.freeze([
  'AFC East', 'AFC North', 'AFC South', 'AFC West',
  'NFC East', 'NFC North', 'NFC South', 'NFC West',
]);

export const PLAYOFF_SEED_COUNT = 7;
const DIVISION_WINNER_COUNT = 4;
const WILD_CARD_COUNT = PLAYOFF_SEED_COUNT - DIVISION_WINNER_COUNT;

// Highest-priority mark first. Codes match the common NFL standings legend.
export const PLAYOFF_MARKS = Object.freeze({
  topSeed: Object.freeze({ id: 'topSeed', code: '*', label: 'Clinched top seed and bye' }),
  division: Object.freeze({ id: 'division', code: 'z', label: 'Clinched division' }),
  wildCard: Object.freeze({ id: 'wildCard', code: 'y', label: 'Clinched wild card' }),
  playoff: Object.freeze({ id: 'playoff', code: 'x', label: 'Clinched playoff berth' }),
  eliminated: Object.freeze({ id: 'eliminated', code: 'e', label: 'Eliminated' }),
});

export const PLAYOFF_MARK_ORDER = Object.freeze(['topSeed', 'division', 'wildCard', 'playoff', 'eliminated']);

// Clubs outside the seeds this close to the 7 seed are "on the bubble".
export const BUBBLE_GAMES_BACK = 1;

const EPS = 1e-9;
// Exact division enumeration covers win, loss, and tie for each remaining game
// that involves a division team; above this count the safe bounds apply alone.
const MAX_ENUMERATED_DIVISION_GAMES = 9;
const LIMITED_TIEBREAK_STEPS = 4;
// Wild-card steps that depend only on the tied clubs' own games.
const LIMITED_WILD_CARD_STEPS = 3;
// Upper limit on the search in canReachPlayoffsWinningOut(). Past it the club
// stays unmarked, which is always safe.
const MAX_ELIMINATION_SEARCH_NODES = 2000;

function normalizeTeamId(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  return normalized || null;
}

function getConference(team = {}) {
  if (team.conference) return team.conference;
  return typeof team.division === 'string' ? team.division.split(' ')[0] : null;
}

function getTeamLabel(team = {}) {
  return team.name || [team.city, team.nickname].filter(Boolean).join(' ') || team.id || '';
}

// ---------------------------------------------------------------------------
// Season ledger
// ---------------------------------------------------------------------------

/**
 * Splits the schedule into scored final games and remaining games. A final
 * game without both scores counts as remaining, because its result is unknown.
 */
export function collectSeasonGames({ teams = [], scheduleData = {} } = {}) {
  const info = new Map();
  for (const team of teams) {
    const id = normalizeTeamId(team?.id);
    if (!id) continue;
    info.set(id, {
      id,
      team: { ...team, id },
      label: getTeamLabel({ ...team, id }),
      conference: getConference(team),
      division: team.division ?? null,
    });
  }

  const played = [];
  const remaining = [];
  for (const week of getScheduleWeeks(scheduleData)) {
    for (const game of week.games ?? []) {
      const away = getScheduleGameTeamId(game, 'away');
      const home = getScheduleGameTeamId(game, 'home');
      if (!info.has(away) || !info.has(home) || away === home) continue;
      const awayScore = getScheduleGameScore(game, 'away');
      const homeScore = getScheduleGameScore(game, 'home');
      if (isFinalScheduleGame(game) && awayScore != null && homeScore != null) {
        played.push({
          a: away,
          b: home,
          resultA: awayScore > homeScore ? 1 : (awayScore < homeScore ? 0 : 0.5),
          scoreA: awayScore,
          scoreB: homeScore,
        });
      } else {
        remaining.push({ a: away, b: home });
      }
    }
  }

  return { info, played, remaining };
}

// ---------------------------------------------------------------------------
// Tiebreak context
// ---------------------------------------------------------------------------

function emptyRecord() {
  return { w: 0, l: 0, t: 0, n: 0, pct: 0 };
}

function addResult(record, result) {
  if (result === 1) record.w += 1;
  else if (result === 0) record.l += 1;
  else record.t += 1;
  record.n += 1;
  record.pct = (record.w + record.t * 0.5) / record.n;
}

function createContext(info, games, teamIds = null) {
  const byTeam = new Map();
  const ids = teamIds ?? [...info.keys()];
  for (const id of ids) byTeam.set(id, []);
  for (const game of games) {
    const resultB = 1 - game.resultA;
    if (byTeam.has(game.a)) {
      byTeam.get(game.a).push({ opp: game.b, result: game.resultA, pf: game.scoreA ?? null, pa: game.scoreB ?? null });
    }
    if (byTeam.has(game.b)) {
      byTeam.get(game.b).push({ opp: game.a, result: resultB, pf: game.scoreB ?? null, pa: game.scoreA ?? null });
    }
  }
  return { info, byTeam, cache: new Map() };
}

function memo(ctx, key, build) {
  if (!ctx.cache.has(key)) ctx.cache.set(key, build());
  return ctx.cache.get(key);
}

function entries(ctx, id) {
  return ctx.byTeam.get(id) ?? [];
}

function recordWhere(ctx, id, predicate) {
  const record = emptyRecord();
  for (const entry of entries(ctx, id)) {
    if (predicate(entry)) addResult(record, entry.result);
  }
  return record;
}

function overallRecord(ctx, id) {
  return memo(ctx, `overall:${id}`, () => recordWhere(ctx, id, () => true));
}

function divisionRecord(ctx, id) {
  const division = ctx.info.get(id)?.division;
  return memo(ctx, `division:${id}`, () => recordWhere(ctx, id, (entry) => (
    division && ctx.info.get(entry.opp)?.division === division
  )));
}

function conferenceRecord(ctx, id) {
  const conference = ctx.info.get(id)?.conference;
  return memo(ctx, `conference:${id}`, () => recordWhere(ctx, id, (entry) => (
    conference && ctx.info.get(entry.opp)?.conference === conference
  )));
}

function opponentSet(ctx, id) {
  return memo(ctx, `opponents:${id}`, () => new Set(entries(ctx, id).map((entry) => entry.opp)));
}

function commonOpponents(ctx, group) {
  const groupSet = new Set(group);
  const [first, ...rest] = group;
  return [...opponentSet(ctx, first)].filter((opp) => (
    !groupSet.has(opp) && rest.every((id) => opponentSet(ctx, id).has(opp))
  ));
}

function strengthOfVictory(ctx, id) {
  return memo(ctx, `sov:${id}`, () => {
    let points = 0;
    let games = 0;
    for (const entry of entries(ctx, id)) {
      if (entry.result <= 0) continue;
      const opp = overallRecord(ctx, entry.opp);
      points += entry.result * (opp.w + opp.t * 0.5);
      games += entry.result * opp.n;
    }
    return games > 0 ? points / games : 0;
  });
}

function strengthOfSchedule(ctx, id) {
  return memo(ctx, `sos:${id}`, () => {
    let points = 0;
    let games = 0;
    for (const entry of entries(ctx, id)) {
      const opp = overallRecord(ctx, entry.opp);
      points += opp.w + opp.t * 0.5;
      games += opp.n;
    }
    return games > 0 ? points / games : 0;
  });
}

function pointTotals(ctx, id, predicate = () => true) {
  let pf = 0;
  let pa = 0;
  for (const entry of entries(ctx, id)) {
    if (entry.pf == null || entry.pa == null || !predicate(entry)) continue;
    pf += entry.pf;
    pa += entry.pa;
  }
  return { pf, pa, net: pf - pa };
}

// Competition rank (1 = best; equal values share a rank).
function competitionRanks(ids, valueOf, higherIsBetter) {
  const values = new Map(ids.map((id) => [id, valueOf(id)]));
  const ranks = new Map();
  for (const id of ids) {
    const own = values.get(id);
    let better = 0;
    for (const other of ids) {
      const value = values.get(other);
      if (higherIsBetter ? value > own + EPS : value < own - EPS) better += 1;
    }
    ranks.set(id, better + 1);
  }
  return ranks;
}

function combinedRanking(ctx, id, scope) {
  const conference = ctx.info.get(id)?.conference;
  const key = scope === 'conference' ? `rank:conference:${conference}` : 'rank:league';
  const ranks = memo(ctx, key, () => {
    const pool = [...ctx.byTeam.keys()].filter((teamId) => (
      scope !== 'conference' || ctx.info.get(teamId)?.conference === conference
    ));
    const scored = competitionRanks(pool, (teamId) => pointTotals(ctx, teamId).pf, true);
    const allowed = competitionRanks(pool, (teamId) => pointTotals(ctx, teamId).pa, false);
    return new Map(pool.map((teamId) => [teamId, scored.get(teamId) + allowed.get(teamId)]));
  });
  // Lower combined rank is better; negate so every step reads "higher wins".
  return -(ranks.get(id) ?? Number.MAX_SAFE_INTEGER);
}

// ---------------------------------------------------------------------------
// Tiebreak steps. Each returns Map(id -> value, higher wins) or null when the
// step does not apply to this group.
// ---------------------------------------------------------------------------

function valuesFor(group, valueOf) {
  return new Map(group.map((id) => [id, valueOf(id)]));
}

function headToHeadPct(ctx, group) {
  const groupSet = new Set(group);
  return valuesFor(group, (id) => recordWhere(ctx, id, (entry) => groupSet.has(entry.opp) && entry.opp !== id).pct);
}

const STEPS = {
  headToHeadAll(ctx, group) {
    return headToHeadPct(ctx, group);
  },
  headToHeadIfPlayed(ctx, group) {
    const [left, right] = group;
    const played = entries(ctx, left).some((entry) => entry.opp === right);
    return played ? headToHeadPct(ctx, group) : null;
  },
  headToHeadSweep(ctx, group) {
    for (const id of group) {
      const others = group.filter((other) => other !== id);
      const vsEach = others.map((other) => recordWhere(ctx, id, (entry) => entry.opp === other));
      if (vsEach.every((record) => record.n > 0 && record.w === record.n)) {
        return valuesFor(group, (teamId) => (teamId === id ? 1 : 0));
      }
    }
    for (const id of group) {
      const others = group.filter((other) => other !== id);
      const vsEach = others.map((other) => recordWhere(ctx, id, (entry) => entry.opp === other));
      if (vsEach.every((record) => record.n > 0 && record.l === record.n)) {
        return valuesFor(group, (teamId) => (teamId === id ? 0 : 1));
      }
    }
    return null;
  },
  division(ctx, group) {
    return valuesFor(group, (id) => divisionRecord(ctx, id).pct);
  },
  conference(ctx, group) {
    return valuesFor(group, (id) => conferenceRecord(ctx, id).pct);
  },
  commonGames(ctx, group) {
    const common = new Set(commonOpponents(ctx, group));
    if (!common.size) return null;
    return valuesFor(group, (id) => recordWhere(ctx, id, (entry) => common.has(entry.opp)).pct);
  },
  commonGamesMinFour(ctx, group) {
    const common = new Set(commonOpponents(ctx, group));
    const records = group.map((id) => recordWhere(ctx, id, (entry) => common.has(entry.opp)));
    if (records.some((record) => record.n < 4)) return null;
    return new Map(group.map((id, index) => [id, records[index].pct]));
  },
  strengthOfVictory(ctx, group) {
    return valuesFor(group, (id) => strengthOfVictory(ctx, id));
  },
  strengthOfSchedule(ctx, group) {
    return valuesFor(group, (id) => strengthOfSchedule(ctx, id));
  },
  conferenceRanking(ctx, group) {
    return valuesFor(group, (id) => combinedRanking(ctx, id, 'conference'));
  },
  leagueRanking(ctx, group) {
    return valuesFor(group, (id) => combinedRanking(ctx, id, 'league'));
  },
  netPointsCommon(ctx, group) {
    const common = new Set(commonOpponents(ctx, group));
    if (!common.size) return null;
    return valuesFor(group, (id) => pointTotals(ctx, id, (entry) => common.has(entry.opp)).net);
  },
  netPointsConference(ctx, group) {
    return valuesFor(group, (id) => {
      const conference = ctx.info.get(id)?.conference;
      return pointTotals(ctx, id, (entry) => ctx.info.get(entry.opp)?.conference === conference).net;
    });
  },
  netPointsAll(ctx, group) {
    return valuesFor(group, (id) => pointTotals(ctx, id).net);
  },
};

const DIVISION_STEPS = [
  STEPS.headToHeadAll,
  STEPS.division,
  STEPS.commonGames,
  STEPS.conference,
  STEPS.strengthOfVictory,
  STEPS.strengthOfSchedule,
  STEPS.conferenceRanking,
  STEPS.leagueRanking,
  STEPS.netPointsCommon,
  STEPS.netPointsAll,
];

const WILD_CARD_TWO_CLUB_STEPS = [
  STEPS.headToHeadIfPlayed,
  STEPS.conference,
  STEPS.commonGamesMinFour,
  STEPS.strengthOfVictory,
  STEPS.strengthOfSchedule,
  STEPS.conferenceRanking,
  STEPS.leagueRanking,
  STEPS.netPointsConference,
  STEPS.netPointsAll,
];

const WILD_CARD_MULTI_CLUB_STEPS = [
  STEPS.headToHeadSweep,
  ...WILD_CARD_TWO_CLUB_STEPS.slice(1),
];

function coinToss(ctx, group) {
  return [...group].sort((left, right) => (
    (ctx.info.get(left)?.label ?? left).localeCompare(ctx.info.get(right)?.label ?? right)
    || left.localeCompare(right)
  ))[0];
}

/**
 * Returns the team that wins a tie among `group`.
 * mode: 'division' or 'wildcard'.
 * With options.maxSteps the search stops early and returns { winner: null,
 * candidates } when the allowed steps cannot separate the group.
 */
function pickBest(ctx, group, mode, options = {}) {
  if (group.length === 1) return { winner: group[0], candidates: group };

  let pool = group;
  if (mode === 'wildcard') {
    // Before a wild-card tiebreak, keep only the highest-ranked club of each
    // division in the group (division tiebreak among those clubs).
    const byDivision = new Map();
    for (const id of group) {
      const division = ctx.info.get(id)?.division ?? id;
      byDivision.set(division, [...(byDivision.get(division) ?? []), id]);
    }
    pool = [...byDivision.values()].map((members) => (
      members.length === 1 ? members[0] : rankGroup(ctx, members, 'division')[0]
    ));
    if (pool.length === 1) return { winner: pool[0], candidates: pool };
  }

  const steps = mode === 'division'
    ? DIVISION_STEPS
    : (pool.length === 2 ? WILD_CARD_TWO_CLUB_STEPS : WILD_CARD_MULTI_CLUB_STEPS);
  const allowed = options.maxSteps ? steps.slice(0, options.maxSteps) : steps;

  for (const step of allowed) {
    const values = step(ctx, pool);
    if (!values) continue;
    let best = -Infinity;
    for (const id of pool) best = Math.max(best, values.get(id));
    const survivors = pool.filter((id) => values.get(id) >= best - EPS);
    if (survivors.length === pool.length) continue;
    if (survivors.length === 1) return { winner: survivors[0], candidates: survivors };
    // Fewer clubs remain: restart at step 1 of the matching format.
    return pickBest(ctx, survivors, mode, options);
  }

  if (options.maxSteps) return { winner: null, candidates: pool };
  return { winner: coinToss(ctx, pool), candidates: pool, coinToss: true };
}

function rankGroup(ctx, group, mode) {
  const ordered = [];
  let remaining = [...group];
  while (remaining.length) {
    const { winner } = pickBest(ctx, remaining, mode);
    ordered.push(winner);
    remaining = remaining.filter((id) => id !== winner);
  }
  return ordered;
}

/** Orders team IDs by winning percentage, then by the NFL tiebreakers. */
function orderTeams(ctx, ids, mode) {
  const sorted = [...ids].sort((left, right) => overallRecord(ctx, right).pct - overallRecord(ctx, left).pct);
  const ordered = [];
  let index = 0;
  while (index < sorted.length) {
    const pct = overallRecord(ctx, sorted[index]).pct;
    let end = index + 1;
    while (end < sorted.length && Math.abs(overallRecord(ctx, sorted[end]).pct - pct) <= EPS) end += 1;
    const tier = sorted.slice(index, end);
    ordered.push(...(tier.length > 1 ? rankGroup(ctx, tier, mode) : tier));
    index = end;
  }
  return ordered;
}

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

function sortDivisions(divisions) {
  return [...divisions].sort((left, right) => {
    const leftIndex = PLAYOFF_DIVISION_ORDER.indexOf(left);
    const rightIndex = PLAYOFF_DIVISION_ORDER.indexOf(right);
    if (leftIndex >= 0 && rightIndex >= 0) return leftIndex - rightIndex;
    if (leftIndex >= 0) return -1;
    if (rightIndex >= 0) return 1;
    return String(left).localeCompare(String(right));
  });
}

function buildField(ctx) {
  const divisions = new Map();
  for (const [id, entry] of ctx.info) {
    if (!entry.division) continue;
    divisions.set(entry.division, [...(divisions.get(entry.division) ?? []), id]);
  }
  const divisionOrder = new Map(sortDivisions([...divisions.keys()]).map((division) => (
    [division, orderTeams(ctx, divisions.get(division), 'division')]
  )));

  const conferences = {};
  for (const conference of PLAYOFF_CONFERENCES) {
    const confDivisions = [...divisionOrder.keys()].filter((division) => (
      ctx.info.get(divisionOrder.get(division)[0])?.conference === conference
    ));
    const confIds = [...ctx.info.keys()].filter((id) => ctx.info.get(id)?.conference === conference);
    const leaders = confDivisions.map((division) => divisionOrder.get(division)[0]).filter(Boolean);
    const seededLeaders = orderTeams(ctx, leaders, 'wildcard');
    const leaderSet = new Set(leaders);
    const others = orderTeams(ctx, confIds.filter((id) => !leaderSet.has(id)), 'wildcard');
    conferences[conference] = {
      seeds: [...seededLeaders, ...others.slice(0, WILD_CARD_COUNT)],
      divisionLeaders: seededLeaders,
      wildCards: others.slice(0, WILD_CARD_COUNT),
      outside: others.slice(WILD_CARD_COUNT),
      order: orderTeams(ctx, confIds, 'wildcard'),
    };
  }
  return { divisionOrder, conferences };
}

// ---------------------------------------------------------------------------
// Clinch and elimination
// ---------------------------------------------------------------------------

// Standings points: two per win, one per tie. Every team plays the same number
// of games, so final points order matches final winning percentage.
function basePoints(ctx, id) {
  const record = overallRecord(ctx, id);
  return record.w * 2 + record.t;
}

function scheduledGameCounts(ledger) {
  const counts = new Map([...ledger.info.keys()].map((id) => [id, 0]));
  for (const game of [...ledger.played, ...ledger.remaining]) {
    counts.set(game.a, counts.get(game.a) + 1);
    counts.set(game.b, counts.get(game.b) + 1);
  }
  return counts;
}

/**
 * Marks need a complete schedule: every team in both conferences with the
 * same number of scheduled games. Otherwise a missing game could make a mark
 * wrong, so no marks are produced.
 */
function scheduleSupportsMarks(ledger) {
  const counts = [...scheduledGameCounts(ledger).values()];
  if (!counts.length || counts.some((count) => count !== counts[0] || count === 0)) return false;
  return PLAYOFF_CONFERENCES.every((conference) => (
    [...ledger.info.values()].filter((entry) => entry.conference === conference && entry.division).length
      >= DIVISION_WINNER_COUNT + WILD_CARD_COUNT
  ));
}

function remainingCounts(ledger) {
  const counts = new Map([...ledger.info.keys()].map((id) => [id, 0]));
  for (const game of ledger.remaining) {
    counts.set(game.a, counts.get(game.a) + 1);
    counts.set(game.b, counts.get(game.b) + 1);
  }
  return counts;
}

/**
 * Builds a scenario in which `focus` gets `focusResult` (1 or 0) in every
 * remaining game and `rival` gets the opposite result, then compares the two
 * clubs with the tiebreak steps that depend only on their own games.
 * Returns the winning team ID, or null when those steps do not decide it.
 */
function decideFixedPair(ledger, focus, rival, focusResult, mode) {
  const games = [...ledger.played];
  for (const game of ledger.remaining) {
    const involvesFocus = game.a === focus || game.b === focus;
    const involvesRival = game.a === rival || game.b === rival;
    if (!involvesFocus && !involvesRival) continue;
    const resultForA = involvesFocus
      ? (game.a === focus ? focusResult : 1 - focusResult)
      : (game.a === rival ? 1 - focusResult : focusResult);
    games.push({ a: game.a, b: game.b, resultA: resultForA, scoreA: null, scoreB: null });
  }
  const ctx = createContext(ledger.info, games, [focus, rival]);
  const steps = mode === 'division'
    ? DIVISION_STEPS.slice(0, LIMITED_TIEBREAK_STEPS)
    : WILD_CARD_TWO_CLUB_STEPS.slice(0, 3);
  let pool = [focus, rival];
  for (const step of steps) {
    const values = step(ctx, pool);
    if (!values) continue;
    const best = Math.max(values.get(focus), values.get(rival));
    pool = pool.filter((id) => values.get(id) >= best - EPS);
    if (pool.length === 1) return pool[0];
  }
  return null;
}

/**
 * Exact division race: tries win, loss, and tie for every remaining game that
 * involves a division team and records which clubs can still finish first.
 * A tie between clubs is resolved with the steps that depend only on those
 * clubs' own games (head-to-head, division, common games, conference); when
 * those steps cannot separate them, every club still tied counts as possible.
 */
function enumerateDivision(ledger, ctx, members) {
  const memberSet = new Set(members);
  const relevant = ledger.remaining.filter((game) => memberSet.has(game.a) || memberSet.has(game.b));
  if (relevant.length > MAX_ENUMERATED_DIVISION_GAMES) return null;

  const baseEntries = new Map(members.map((id) => [id, entries(ctx, id)]));
  const indexOf = new Map(members.map((id, index) => [id, index]));
  const base = members.map((id) => basePoints(ctx, id));
  const gameA = relevant.map((game) => (indexOf.has(game.a) ? indexOf.get(game.a) : -1));
  const gameB = relevant.map((game) => (indexOf.has(game.b) ? indexOf.get(game.b) : -1));
  // Outcome codes: 0 = away wins, 1 = home wins, 2 = tie (points for away, home).
  const awayPoints = [2, 0, 1];
  const homePoints = [0, 2, 1];
  const resultA = [1, 0, 0.5];
  const possible = new Set();
  const total = 3 ** relevant.length;
  const points = new Array(members.length);
  const codes = new Array(relevant.length);

  for (let scenario = 0; scenario < total; scenario += 1) {
    for (let index = 0; index < members.length; index += 1) points[index] = base[index];
    let code = scenario;
    for (let index = 0; index < relevant.length; index += 1) {
      const outcome = code % 3;
      code = (code - outcome) / 3;
      codes[index] = outcome;
      if (gameA[index] >= 0) points[gameA[index]] += awayPoints[outcome];
      if (gameB[index] >= 0) points[gameB[index]] += homePoints[outcome];
    }
    let top = -Infinity;
    let leaderCount = 0;
    let leader = -1;
    for (let index = 0; index < members.length; index += 1) {
      if (points[index] > top) {
        top = points[index];
        leaderCount = 1;
        leader = index;
      } else if (points[index] === top) {
        leaderCount += 1;
      }
    }
    if (leaderCount === 1) {
      possible.add(members[leader]);
    } else {
      const leaders = members.filter((_, index) => points[index] === top);
      const byTeam = new Map(leaders.map((id) => [id, [...baseEntries.get(id)]]));
      relevant.forEach((game, index) => {
        const result = resultA[codes[index]];
        if (byTeam.has(game.a)) byTeam.get(game.a).push({ opp: game.b, result, pf: null, pa: null });
        if (byTeam.has(game.b)) byTeam.get(game.b).push({ opp: game.a, result: 1 - result, pf: null, pa: null });
      });
      const scenarioCtx = { info: ledger.info, byTeam, cache: new Map() };
      const { winner, candidates } = pickBest(scenarioCtx, leaders, 'division', { maxSteps: LIMITED_TIEBREAK_STEPS });
      if (winner) possible.add(winner);
      else candidates.forEach((id) => possible.add(id));
    }
    if (possible.size === members.length) break;
  }
  return possible;
}

function divisionStatusByBounds(ledger, members, minPoints, maxPoints) {
  const possible = new Set();
  for (const id of members) {
    const rivals = members.filter((other) => other !== id);
    // Eliminated: a rival is certain to finish ahead.
    const certainAhead = rivals.some((rival) => minPoints.get(rival) > maxPoints.get(id));
    if (certainAhead) continue;
    const tiedRivals = rivals.filter((rival) => minPoints.get(rival) === maxPoints.get(id));
    if (tiedRivals.length === 1) {
      const rival = tiedRivals[0];
      const others = rivals.filter((other) => other !== rival);
      const noThirdClub = others.every((other) => maxPoints.get(other) < maxPoints.get(id));
      if (noThirdClub && decideFixedPair(ledger, id, rival, 1, 'division') === rival) continue;
    }
    possible.add(id);
  }

  // Clinched: no rival can catch the club, or the only rival that can tie it
  // loses the tiebreak in the one scenario where the tie happens.
  const clinched = new Set();
  for (const id of members) {
    const rivals = members.filter((other) => other !== id);
    if (rivals.some((rival) => maxPoints.get(rival) > minPoints.get(id))) continue;
    const tiedRivals = rivals.filter((rival) => maxPoints.get(rival) === minPoints.get(id));
    if (tiedRivals.length === 0) clinched.add(id);
    else if (tiedRivals.length === 1 && decideFixedPair(ledger, id, tiedRivals[0], 0, 'division') === id) {
      clinched.add(id);
    }
  }
  return { possible, clinched };
}

/**
 * Every club that could win a tie among `group`, using only the steps that
 * depend on those clubs' own games. When the steps cannot separate clubs, all
 * of them stay possible, so the result can be too wide but never too narrow.
 */
function possibleTieWinners(ctx, group, mode) {
  if (group.length === 1) return new Set(group);
  if (mode === 'division') {
    return new Set(pickBest(ctx, group, 'division', { maxSteps: LIMITED_TIEBREAK_STEPS }).candidates);
  }

  // A wild-card tie first keeps the top club of each division. Try every club
  // that could be that top club.
  const byDivision = new Map();
  for (const id of group) {
    const division = ctx.info.get(id)?.division ?? id;
    byDivision.set(division, [...(byDivision.get(division) ?? []), id]);
  }
  let pools = [[]];
  for (const members of byDivision.values()) {
    const tops = [...possibleTieWinners(ctx, members, 'division')];
    pools = pools.flatMap((pool) => tops.map((id) => [...pool, id]));
  }
  const winners = new Set();
  for (const pool of pools) {
    const { candidates } = pickBest(ctx, pool, 'wildcard', { maxSteps: LIMITED_WILD_CARD_STEPS });
    candidates.forEach((id) => winners.add(id));
  }
  return winners;
}

/** True when `focus` could take one of `slots` wild cards from a tied group. */
function canTakeWildCard(ctx, group, focus, slots) {
  if (slots <= 0) return false;
  if (group.length <= slots) return true;
  const winners = possibleTieWinners(ctx, group, 'wildcard');
  if (winners.has(focus)) return true;
  return [...winners].some((winner) => (
    canTakeWildCard(ctx, group.filter((id) => id !== winner), focus, slots - 1)
  ));
}

/** True when `focus` could miss one of `slots` wild cards from a tied group. */
function canMissWildCard(ctx, group, focus, slots) {
  if (slots <= 0) return true;
  if (group.length <= slots) return false;
  const winners = possibleTieWinners(ctx, group, 'wildcard');
  if (winners.size === 1 && winners.has(focus)) return false;
  return [...winners].some((winner) => (
    winner !== focus && canMissWildCard(ctx, group.filter((id) => id !== winner), focus, slots - 1)
  ));
}

/**
 * Can `focus` still miss the playoffs if it loses every remaining game?
 * Any scenario where `focus` misses the playoffs after earning more points
 * also misses when those games flip to losses, so losing out is the exact
 * worst case. Searches remaining games that decide who can reach `focus`'s
 * floor and settles ties with the steps that depend only on those clubs' own
 * games. Returns true when a miss scenario exists or when the search passes
 * its node limit (always safe).
 */
function canMissPlayoffsLosingOut(ledger, focus, divisions, minPoints, maxPoints) {
  const target = minPoints.get(focus);
  const confIds = [...divisions.values()].flat();
  const focusDivision = ledger.info.get(focus).division;
  const focusDivisionMembers = divisions.get(focusDivision) ?? [];
  const low = new Map(confIds.map((id) => [id, minPoints.get(id)]));
  const high = new Map(confIds.map((id) => [id, maxPoints.get(id)]));
  const results = [];
  const open = [];

  const apply = (game, resultA) => {
    const pointsA = resultA * 2;
    for (const [id, points] of [[game.a, pointsA], [game.b, 2 - pointsA]]) {
      if (!low.has(id)) continue;
      low.set(id, low.get(id) + points);
      high.set(id, high.get(id) - (2 - points));
    }
    results.push({ a: game.a, b: game.b, resultA });
  };
  const undo = (game, resultA) => {
    const pointsA = resultA * 2;
    for (const [id, points] of [[game.a, pointsA], [game.b, 2 - pointsA]]) {
      if (!low.has(id)) continue;
      low.set(id, low.get(id) - points);
      high.set(id, high.get(id) + (2 - points));
    }
    results.pop();
  };

  for (const game of ledger.remaining) {
    if (game.a === focus) apply(game, 0);
    else if (game.b === focus) apply(game, 1);
    else if (low.has(game.a) || low.has(game.b)) open.push(game);
  }

  const certainMiss = () => {
    if (!focusDivisionMembers.some((id) => id !== focus && low.get(id) > target)) return false;
    let count = 0;
    for (const members of divisions.values()) {
      count += Math.max(0, members.filter((id) => id !== focus && low.get(id) > target).length - 1);
    }
    return count >= WILD_CARD_COUNT;
  };

  const canStillMiss = () => {
    if (!focusDivisionMembers.some((id) => id !== focus && high.get(id) >= target)) return false;
    let count = 0;
    for (const members of divisions.values()) {
      count += Math.max(0, members.filter((id) => id !== focus && high.get(id) >= target).length - 1);
    }
    return count >= WILD_CARD_COUNT;
  };

  const isUndecided = (id) => low.has(id) && low.get(id) <= target && high.get(id) >= target;

  const settle = () => {
    const scenarioCtx = createContext(ledger.info, [
      ...ledger.played.map((game) => ({ ...game, scoreA: null, scoreB: null })),
      ...results,
    ], confIds);
    const level = confIds.filter((id) => low.get(id) === target && high.get(id) === target);
    const levelSet = new Set(level);
    let slots = WILD_CARD_COUNT;
    let groups = [level];
    for (const [division, members] of divisions) {
      const ahead = members.filter((id) => low.get(id) > target).length;
      if (ahead) {
        slots -= ahead - 1;
        continue;
      }
      const tied = members.filter((id) => levelSet.has(id));
      if (!tied.length) continue;
      let winners = [...possibleTieWinners(scenarioCtx, tied, 'division')];
      if (division === focusDivision) {
        winners = winners.filter((id) => id !== focus);
        if (!winners.length) return false;
      }
      groups = groups.flatMap((group) => winners.map((winner) => group.filter((id) => id !== winner)));
    }
    if (slots <= 0) return true;
    return groups.some((group) => canMissWildCard(scenarioCtx, group, focus, slots));
  };

  let nodes = 0;
  const search = () => {
    nodes += 1;
    if (nodes > MAX_ELIMINATION_SEARCH_NODES) return true;
    if (certainMiss()) return true;
    if (!canStillMiss()) return false;
    // Pick mutual games between undecided clubs first (same division highest)
    // so mutual-schedule limits prune impossible branches immediately.
    let next = -1;
    let bestScore = -Infinity;
    open.forEach((game, index) => {
      if (!game) return;
      const undecidedA = isUndecided(game.a);
      const undecidedB = isUndecided(game.b);
      if (!undecidedA && !undecidedB) return;
      let score = 0;
      if (undecidedA && undecidedB) {
        const sameDivision = ledger.info.get(game.a)?.division === ledger.info.get(game.b)?.division;
        score = (sameDivision ? 2000 : 1000) - Math.min(high.get(game.a), high.get(game.b));
      } else {
        const club = undecidedA ? game.a : game.b;
        score = -Math.min(high.get(club) - target, target - low.get(club));
      }
      if (score > bestScore) {
        bestScore = score;
        next = index;
      }
    });
    if (next < 0) return settle();
    const game = open[next];
    open[next] = null;
    const outcomes = (!isUndecided(game.a) && isUndecided(game.b)) ? [0, 1, 0.5] : [1, 0, 0.5];
    for (const resultA of outcomes) {
      apply(game, resultA);
      const missed = search();
      undo(game, resultA);
      if (missed) return true;
    }
    open[next] = game;
    return false;
  };
  return search();
}

/**
 * Can `focus`, already out of its division race, still earn a wild card by
 * winning every remaining game? Searches the results of the other games that
 * decide who finishes level with it, and settles each tie with the tiebreaks.
 * Returns true when a way in exists, or when the search is too large to finish.
 *
 * Only call this when enough clubs are certain to finish level with or ahead of
 * `focus`: any result short of winning out then leaves it behind all of them.
 */
function canReachPlayoffsWinningOut(ledger, ctx, focus, divisions, minPoints, maxPoints) {
  const target = maxPoints.get(focus);
  const confIds = [...divisions.values()].flat();
  const low = new Map(confIds.map((id) => [id, minPoints.get(id)]));
  const high = new Map(confIds.map((id) => [id, maxPoints.get(id)]));
  const results = [];
  const open = [];

  const apply = (game, resultA) => {
    const pointsA = resultA * 2;
    for (const [id, points] of [[game.a, pointsA], [game.b, 2 - pointsA]]) {
      if (!low.has(id)) continue;
      low.set(id, low.get(id) + points);
      high.set(id, high.get(id) - (2 - points));
    }
    results.push({ a: game.a, b: game.b, resultA });
  };
  const undo = (game, resultA) => {
    const pointsA = resultA * 2;
    for (const [id, points] of [[game.a, pointsA], [game.b, 2 - pointsA]]) {
      if (!low.has(id)) continue;
      low.set(id, low.get(id) - points);
      high.set(id, high.get(id) + (2 - points));
    }
    results.pop();
  };

  for (const game of ledger.remaining) {
    if (game.a === focus) apply(game, 1);
    else if (game.b === focus) apply(game, 0);
    else open.push(game);
  }

  const wildCardsAhead = () => {
    let count = 0;
    for (const members of divisions.values()) {
      count += Math.max(0, members.filter((id) => low.get(id) > target).length - 1);
    }
    return count;
  };
  // A club is undecided while its remaining games can still move it across the
  // focus club's record. Every game of a club that ends level is then known.
  const isUndecided = (id) => low.has(id) && low.get(id) <= target && high.get(id) >= target;

  const settle = () => {
    const scenarioCtx = createContext(ledger.info, [
      ...ledger.played.map((game) => ({ ...game, scoreA: null, scoreB: null })),
      ...results,
    ], confIds);
    const level = confIds.filter((id) => low.get(id) === target && high.get(id) === target);
    let slots = WILD_CARD_COUNT;
    // Divisions with nobody ahead are won by a level club. Each possible
    // winner leaves a different wild-card group.
    let groups = [level];
    for (const members of divisions.values()) {
      const ahead = members.filter((id) => low.get(id) > target).length;
      if (ahead) {
        slots -= ahead - 1;
        continue;
      }
      const tied = members.filter((id) => level.includes(id));
      // The focus club is out of its division race, so it never wins here.
      const winners = tied.length
        ? [...possibleTieWinners(scenarioCtx, tied, 'division')].filter((id) => id !== focus)
        : [];
      if (winners.length) groups = groups.flatMap((group) => winners.map((winner) => group.filter((id) => id !== winner)));
    }
    return groups.some((group) => canTakeWildCard(scenarioCtx, group, focus, slots));
  };

  let nodes = 0;
  const search = () => {
    nodes += 1;
    if (nodes > MAX_ELIMINATION_SEARCH_NODES) return true;
    if (wildCardsAhead() >= WILD_CARD_COUNT) return false;
    // Take the game whose clubs are nearest to passing the focus club first:
    // most of its results end the search at once.
    let next = -1;
    let nearest = -Infinity;
    open.forEach((game, index) => {
      if (!game) return;
      const reach = Math.max(
        isUndecided(game.a) ? low.get(game.a) : -Infinity,
        isUndecided(game.b) ? low.get(game.b) : -Infinity,
      );
      if (reach > nearest) {
        nearest = reach;
        next = index;
      }
    });
    if (next < 0) return settle();
    const game = open[next];
    open[next] = null;
    for (const resultA of [1, 0, 0.5]) {
      apply(game, resultA);
      const alive = search();
      undo(game, resultA);
      if (alive) return true;
    }
    open[next] = game;
    return false;
  };
  return search();
}

// After the last game the seeds are final, so every club gets its mark.
function finalSeasonStatus(ledger, field) {
  const status = new Map();
  for (const conference of PLAYOFF_CONFERENCES) {
    const { seeds, divisionLeaders } = field.conferences[conference];
    const leaderSet = new Set(divisionLeaders);
    const seedSet = new Set(seeds);
    for (const id of [...ledger.info.keys()].filter((teamId) => ledger.info.get(teamId).conference === conference)) {
      const clinchedTopSeed = seeds[0] === id;
      const clinchedDivision = leaderSet.has(id);
      const clinchedPlayoff = seedSet.has(id);
      let mark = PLAYOFF_MARKS.eliminated;
      if (clinchedTopSeed) mark = PLAYOFF_MARKS.topSeed;
      else if (clinchedDivision) mark = PLAYOFF_MARKS.division;
      else if (clinchedPlayoff) mark = PLAYOFF_MARKS.wildCard;
      status.set(id, {
        mark,
        clinchedTopSeed,
        clinchedDivision,
        clinchedPlayoff,
        eliminatedDivision: !clinchedDivision,
        eliminated: !clinchedPlayoff,
        lockedSeed: clinchedPlayoff ? seeds.indexOf(id) + 1 : null,
      });
    }
  }
  return status;
}

function computeStatus(ledger, ctx, field) {
  const status = new Map();
  if (!scheduleSupportsMarks(ledger)) return { status, supported: false };

  if (!ledger.remaining.length) return { status: finalSeasonStatus(ledger, field), supported: true };

  const remaining = remainingCounts(ledger);
  const minPoints = new Map([...ledger.info.keys()].map((id) => [id, basePoints(ctx, id)]));
  const maxPoints = new Map([...ledger.info.keys()].map((id) => [id, minPoints.get(id) + remaining.get(id) * 2]));

  const clinchedDivision = new Set();
  const eliminatedDivision = new Set();
  for (const [, members] of field.divisionOrder) {
    const exact = enumerateDivision(ledger, ctx, members);
    if (exact) {
      for (const id of members) {
        if (!exact.has(id)) eliminatedDivision.add(id);
        if (exact.size === 1 && exact.has(id)) clinchedDivision.add(id);
      }
    } else {
      const { possible, clinched } = divisionStatusByBounds(ledger, members, minPoints, maxPoints);
      for (const id of members) {
        if (!possible.has(id)) eliminatedDivision.add(id);
        if (clinched.has(id)) clinchedDivision.add(id);
      }
    }
  }

  for (const conference of PLAYOFF_CONFERENCES) {
    const confIds = [...ledger.info.keys()].filter((id) => ledger.info.get(id).conference === conference);
    const divisions = new Map();
    for (const id of confIds) {
      const division = ledger.info.get(id).division;
      divisions.set(division, [...(divisions.get(division) ?? []), id]);
    }

    for (const id of confIds) {
      // Playoff berth: at most two non-division-winners can finish ahead, in
      // any scenario. In each division, the clubs that can reach this club's
      // floor include that division's winner, so they add at most size - 1.
      // When the independent ceiling count allows three or more, search the
      // remaining games to account for mutual games between rivals and ties.
      let possibleWildCardsAhead = 0;
      for (const [, members] of divisions) {
        const reach = members.filter((other) => other !== id && maxPoints.get(other) >= minPoints.get(id)).length;
        possibleWildCardsAhead += Math.max(0, reach - 1);
      }
      const clinchedPlayoff = clinchedDivision.has(id)
        || possibleWildCardsAhead < WILD_CARD_COUNT
        || !canMissPlayoffsLosingOut(ledger, id, divisions, minPoints, maxPoints);

      // Elimination: no division title, and at least three non-division-winners
      // are certain to finish ahead. In each division, at most one of the clubs
      // certain to finish ahead can be its winner.
      let certainWildCardsAhead = 0;
      let certainWildCardsLevelOrAhead = 0;
      for (const [, members] of divisions) {
        const others = members.filter((other) => other !== id);
        const ahead = others.filter((other) => minPoints.get(other) > maxPoints.get(id)).length;
        const levelOrAhead = others.filter((other) => minPoints.get(other) >= maxPoints.get(id)).length;
        certainWildCardsAhead += Math.max(0, ahead - 1);
        certainWildCardsLevelOrAhead += Math.max(0, levelOrAhead - 1);
      }
      // When the club can only finish level with some of them, the tiebreaks
      // decide: it is out when they fail it in every way that can happen.
      const eliminated = eliminatedDivision.has(id) && (
        certainWildCardsAhead >= WILD_CARD_COUNT
        || (
          certainWildCardsLevelOrAhead >= WILD_CARD_COUNT
          && !canReachPlayoffsWinningOut(ledger, ctx, id, divisions, minPoints, maxPoints)
        )
      );

      // Top seed: division clinched, and no club from another division can
      // catch it, or the only club that can tie it loses the tiebreak.
      let clinchedTopSeed = false;
      if (clinchedDivision.has(id)) {
        const division = ledger.info.get(id).division;
        const contenders = confIds.filter((other) => ledger.info.get(other).division !== division);
        if (!contenders.some((other) => maxPoints.get(other) > minPoints.get(id))) {
          const tied = contenders.filter((other) => maxPoints.get(other) === minPoints.get(id));
          clinchedTopSeed = tied.length === 0
            || (tied.length === 1 && decideFixedPair(ledger, id, tied[0], 0, 'wildcard') === id);
        }
      }

      let mark = null;
      if (clinchedTopSeed) mark = PLAYOFF_MARKS.topSeed;
      else if (clinchedDivision.has(id)) mark = PLAYOFF_MARKS.division;
      else if (clinchedPlayoff && eliminatedDivision.has(id)) mark = PLAYOFF_MARKS.wildCard;
      else if (clinchedPlayoff) mark = PLAYOFF_MARKS.playoff;
      else if (eliminated) mark = PLAYOFF_MARKS.eliminated;

      status.set(id, {
        mark,
        clinchedTopSeed,
        clinchedDivision: clinchedDivision.has(id),
        clinchedPlayoff,
        eliminatedDivision: eliminatedDivision.has(id),
        eliminated,
      });
    }
  }

  addSeedLocks(ledger, status, minPoints, maxPoints);
  return { status, supported: true };
}

/**
 * A seed is locked when no remaining result can change it.
 *
 * Division winners (seeds 1-4): for every other division, each club that can
 * still win it must be certain to finish ahead of this club, or certain to
 * finish behind it. Then the count of division winners ahead is fixed.
 *
 * Wild cards (seeds 5-7): the clubs ahead must be certain wild cards (out of
 * their division race, berth clinched) that are certain to finish ahead, and
 * every other club that could still be a wild card must be certain to finish
 * behind. Equal records count as uncertain, so ties never lock a seed.
 */
function addSeedLocks(ledger, status, minPoints, maxPoints) {
  for (const conference of PLAYOFF_CONFERENCES) {
    const confIds = [...ledger.info.keys()].filter((id) => ledger.info.get(id).conference === conference);
    for (const id of confIds) {
      const own = status.get(id);
      let lockedSeed = null;
      const ahead = (other) => minPoints.get(other) > maxPoints.get(id);
      const behind = (other) => maxPoints.get(other) < minPoints.get(id);

      if (own.clinchedDivision) {
        const division = ledger.info.get(id).division;
        const otherDivisions = new Map();
        for (const other of confIds) {
          const otherDivision = ledger.info.get(other).division;
          if (otherDivision === division || status.get(other).eliminatedDivision) continue;
          otherDivisions.set(otherDivision, [...(otherDivisions.get(otherDivision) ?? []), other]);
        }
        let leadersAhead = 0;
        let settled = true;
        for (const [, contenders] of otherDivisions) {
          if (contenders.every(ahead)) leadersAhead += 1;
          else if (!contenders.every(behind)) settled = false;
        }
        if (settled) lockedSeed = 1 + leadersAhead;
      } else if (own.clinchedPlayoff && own.eliminatedDivision) {
        const others = confIds.filter((other) => (
          other !== id && !status.get(other).clinchedDivision && !status.get(other).eliminated
        ));
        const certainAhead = others.filter((other) => (
          ahead(other) && status.get(other).eliminatedDivision && status.get(other).clinchedPlayoff
        ));
        const aheadSet = new Set(certainAhead);
        if (others.every((other) => aheadSet.has(other) || behind(other))) {
          lockedSeed = DIVISION_WINNER_COUNT + 1 + certainAhead.length;
        }
      }
      status.set(id, { ...own, lockedSeed });
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

function toRecordSummary(ctx, id) {
  const record = overallRecord(ctx, id);
  return { wins: record.w, losses: record.l, ties: record.t, winPct: record.pct, gamesPlayed: record.n };
}

function gamesBack(leader, team) {
  return ((leader.wins - team.wins) + (team.losses - leader.losses)) / 2;
}

/**
 * Builds the full playoff picture for the current schedule.
 *
 * Returns:
 *   ordering.division(ids) / ordering.conference(ids): NFL-ordered team IDs
 *   conferences[AFC|NFC]: seeds, Wild Card matchups, hunt, eliminated
 *   statusById: Map(teamId -> { seed, mark, clinched..., eliminated })
 *   hasMarks: true once any club has clinched or been eliminated
 *   completedGames: scored final games
 */
export function buildPlayoffPicture({ teams = [], scheduleData = {} } = {}) {
  const ledger = collectSeasonGames({ teams, scheduleData });
  const ctx = createContext(ledger.info, ledger.played);
  const field = buildField(ctx);
  const { status, supported } = computeStatus(ledger, ctx, field);

  const statusById = new Map();
  const conferences = {};
  for (const conference of PLAYOFF_CONFERENCES) {
    const entry = field.conferences[conference];
    const seedOf = new Map(entry.seeds.map((id, index) => [id, index + 1]));
    const describe = (id) => ({
      teamId: id,
      team: ledger.info.get(id).team,
      division: ledger.info.get(id).division,
      seed: seedOf.get(id) ?? null,
      ...toRecordSummary(ctx, id),
      ...(status.get(id) ?? { mark: null }),
    });

    for (const id of entry.order) {
      const row = describe(id);
      statusById.set(id, { ...row, seedLocked: row.lockedSeed != null && row.lockedSeed === row.seed });
    }

    const seeds = entry.seeds.map((id) => statusById.get(id));
    const isLocked = (row) => row?.lockedSeed != null && row.lockedSeed === row.seed;
    const lastSeed = seeds[PLAYOFF_SEED_COUNT - 1] ?? null;
    const outside = entry.outside.map((id) => {
      const row = statusById.get(id);
      return { ...row, gamesBack: lastSeed ? gamesBack(lastSeed, row) : null };
    });

    conferences[conference] = {
      id: conference,
      seeds,
      bye: seeds[0] ?? null,
      wildCardGames: [[2, 7], [3, 6], [4, 5]]
        .map(([high, low]) => ({ id: `${conference}-${high}-${low}`, home: seeds[high - 1] ?? null, away: seeds[low - 1] ?? null }))
        .filter((game) => game.home && game.away)
        .map((game) => ({ ...game, set: isLocked(game.home) && isLocked(game.away) })),
      lockedSeeds: seeds.filter(isLocked).length,
      bubble: outside.filter((row) => !row.eliminated && row.gamesBack != null && row.gamesBack <= BUBBLE_GAMES_BACK),
      hunt: outside.filter((row) => !row.eliminated && !(row.gamesBack != null && row.gamesBack <= BUBBLE_GAMES_BACK)),
      eliminated: outside.filter((row) => row.eliminated),
    };
  }

  const hasMarks = supported && [...status.values()].some((entry) => entry.mark);

  return {
    conferences,
    statusById,
    hasMarks,
    marksSupported: supported,
    completedGames: ledger.played.length,
    remainingGames: ledger.remaining.length,
    seasonComplete: supported && ledger.remaining.length === 0,
    ordering: {
      division: (ids) => orderTeams(ctx, ids.filter((id) => ledger.info.has(id)), 'division'),
      conference: (ids) => orderTeams(ctx, ids.filter((id) => ledger.info.has(id)), 'wildcard'),
    },
  };
}
