// A 10-team, two-division Sleeper league for League Playoffs specs. It builds
// on the trade fixture league (same id, season, and first three rosters) so
// the shared harness serves it. 14 regular-season weeks, 6-team bracket.
import {
  TEST_SEASON,
  league as baseLeague,
  leagueUsers as baseUsers,
  leaguesBySeason as baseLeaguesBySeason,
  persistedSleeperState,
  rosters as baseRosters,
} from './tradeFixtures.js';
import { assignFantasyPlayoffSeeds } from '../../src/utils/fantasyPlayoffSeeds.js';

export const PLAYOFF_TEAM_COUNT = 10;
export const PLAYOFF_START = 15;
const REGULAR_WEEKS = PLAYOFF_START - 1;

const TEAM_NAMES = ['Your Team', 'Partner Team', 'Third Team', 'Gridiron Gang', 'Blitz Brigade', 'Red Zone Rebels', 'Fourth & Long', 'Hail Mary Heroes', 'Two-Point Tries', 'Sunday Scaries'];

export function playoffUsers() {
  return [
    ...baseUsers,
    ...Array.from({ length: PLAYOFF_TEAM_COUNT - baseUsers.length }, (_, index) => {
      const number = index + baseUsers.length + 1;
      return { user_id: `user-${number}`, display_name: `Manager ${number}`, username: `manager${number}`, metadata: { team_name: TEAM_NAMES[number - 1] }, avatar: null };
    }),
  ];
}

export function playoffRosters() {
  return Array.from({ length: PLAYOFF_TEAM_COUNT }, (_, index) => {
    const rosterId = index + 1;
    const base = baseRosters.find((roster) => roster.roster_id === rosterId);
    return {
      ...(base ?? { roster_id: rosterId, owner_id: `user-${rosterId}`, players: [], reserve: [] }),
      settings: { ...(base?.settings ?? {}), division: (rosterId % 2) + 1 },
    };
  });
}

// Circle-method round robin: 9 rounds for 10 teams, repeated.
function pairsForWeek(week) {
  const ids = Array.from({ length: PLAYOFF_TEAM_COUNT }, (_, index) => index + 1);
  const fixed = ids[0];
  const rotating = ids.slice(1);
  const shift = (week - 1) % rotating.length;
  const order = [fixed, ...rotating.slice(shift), ...rotating.slice(0, shift)];
  const pairs = [];
  for (let index = 0; index < order.length / 2; index += 1) pairs.push([order[index], order[order.length - 1 - index]]);
  return pairs;
}

// Deterministic scores: higher roster ids are stronger, with weekly noise.
function scoreFor(rosterId, week) {
  return Math.round((92 + rosterId * 3.4 + ((week * 7 + rosterId * 13) % 29)) * 100) / 100;
}

export function playoffMatchupsForWeek({ lastScored, liveWeek = null, bracketPairs = null }) {
  return (week) => {
    if (week >= PLAYOFF_START) {
      if (!bracketPairs || week > (liveWeek ?? lastScored)) return [];
      return bracketPairs.flatMap(([left, right], index) => [left, right].map((rosterId) => ({
        roster_id: rosterId,
        matchup_id: index + 1,
        points: week <= lastScored ? scoreFor(rosterId, week) : Math.round(scoreFor(rosterId, week) * 45) / 100,
        starters: [],
        players: [],
      })));
    }
    return pairsForWeek(week).flatMap(([left, right], index) => [left, right].map((rosterId) => ({
      roster_id: rosterId,
      matchup_id: index + 1,
      points: week <= lastScored ? scoreFor(rosterId, week) : 0,
      starters: [],
      players: [],
    })));
  };
}

export function playoffSeeds() {
  const users = playoffUsers();
  const rows = playoffRosters().map((roster) => ({
    participantId: String(roster.roster_id),
    rosterId: roster.roster_id,
    teamName: users.find((user) => user.user_id === roster.owner_id)?.metadata?.team_name ?? '',
    division: String(roster.settings.division),
    wins: 0,
    losses: 0,
    ties: 0,
    pointsFor: 0,
  }));
  const byId = new Map(rows.map((row) => [row.rosterId, row]));
  for (let week = 1; week <= REGULAR_WEEKS; week += 1) {
    pairsForWeek(week).forEach(([left, right]) => {
      const a = byId.get(left);
      const b = byId.get(right);
      const sa = scoreFor(left, week);
      const sb = scoreFor(right, week);
      a.pointsFor += sa;
      b.pointsFor += sb;
      if (sa > sb) { a.wins += 1; b.losses += 1; } else if (sb > sa) { b.wins += 1; a.losses += 1; } else { a.ties += 1; b.ties += 1; }
    });
  }
  return assignFantasyPlayoffSeeds(rows).map((row) => row.rosterId);
}

/** Sleeper's 6-team bracket shape: 3v6 and 4v5, byes to 1 and 2. */
export function playoffWinnersBracket() {
  const seed = playoffSeeds();
  return [
    { r: 1, m: 1, t1: seed[2], t2: seed[5], w: null, l: null },
    { r: 1, m: 2, t1: seed[3], t2: seed[4], w: null, l: null },
    { r: 2, m: 3, t1: seed[0], t2_from: { w: 2 }, w: null, l: null },
    { r: 2, m: 4, t1: seed[1], t2_from: { w: 1 }, w: null, l: null },
    { r: 3, m: 5, t1_from: { w: 3 }, t2_from: { w: 4 }, p: 1, w: null, l: null },
  ];
}

export function playoffFixtureOverrides({ lastScored, nflWeek = lastScored + 1, bracket = false }) {
  const league = {
    ...baseLeague,
    total_rosters: PLAYOFF_TEAM_COUNT,
    settings: { ...baseLeague.settings, last_scored_leg: lastScored, playoff_week_start: PLAYOFF_START, playoff_teams: 6, playoff_round_type: 0, playoff_type: 0 },
  };
  const rosters = playoffRosters();
  const leagueUsers = playoffUsers();
  const leaguesBySeason = { ...baseLeaguesBySeason, [TEST_SEASON]: [league] };
  const seed = playoffSeeds();
  const bracketPairs = bracket ? [[seed[2], seed[5]], [seed[3], seed[4]]] : null;
  return {
    league,
    rosters,
    leagueUsers,
    leaguesBySeason,
    persistedSleeperState: { ...persistedSleeperState(), league, leagues: [league], rosters, leagueUsers, leaguesBySeason },
    matchupsForWeek: playoffMatchupsForWeek({ lastScored, liveWeek: nflWeek, bracketPairs }),
    winnersBracket: bracket ? playoffWinnersBracket() : [],
    losersBracket: [],
    nflState: { season: TEST_SEASON, season_type: 'regular', week: nflWeek, leg: nflWeek, display_week: nflWeek, league_season: TEST_SEASON },
  };
}
