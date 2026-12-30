/*
 * Pure models for the Playoff League views: teams and rosters, the draft, and
 * regular season rankings. No fetching and no React.
 */
import { getSleeperAvatarUrl } from '../companionAssetVisuals.js';
import {
  getLeaguePositionFilters,
  normalizeLeaguePlayerPosition,
  positionMatchesLeagueFilter,
} from '../leaguePositions.js';
import { isWaiverEligiblePlayerRecord } from '../playerEligibility.js';
import { DEFAULT_SCORING, createPointsCalculator, importLeagueScoring } from '../scoringEngine.js';
import { normalizeProviderTeam } from '../providerPlayerIdentity.js';
import { getSlotLabel, getStarterSlots } from './playoffLeagueFormat.js';

const REGULAR_SEASON_WEEKS = 18;
const PLAYOFF_FIELD_SIZE = 14;

const toId = (value) => (value == null || String(value) === '' || String(value) === '0' ? null : String(value));

function getTeamAvatarUrl(user) {
  const custom = String(user?.metadata?.avatar ?? '');
  if (custom.startsWith('https://')) return custom;
  return user?.avatar ? getSleeperAvatarUrl(user.avatar) : null;
}

/** Starters by slot, then everyone else. Takes a roster or a matchup row. */
export function buildLineup(league, source) {
  const slots = getStarterSlots(league);
  const starterIds = slots.map((_, index) => toId(source?.starters?.[index]));
  const started = new Set(starterIds.filter(Boolean));
  return {
    starters: slots.map((slot, index) => ({ slot: getSlotLabel(slot), playerId: starterIds[index] })),
    bench: [...new Set((source?.players ?? []).map(toId).filter((id) => id && !started.has(id)))],
  };
}

/** The round a team was chopped in, from Sleeper, or null. */
function getChoppedRound(roster) {
  const round = Number(roster?.settings?.eliminated);
  return Number.isInteger(round) && round >= 1 && round <= 4 ? round : null;
}

export function buildPlayoffTeams({ league, rosters = [], users = [], userId = null }) {
  const usersById = new Map(users.map((user) => [String(user.user_id), user]));
  return [...(rosters ?? [])]
    .sort((left, right) => Number(left.roster_id) - Number(right.roster_id))
    .map((roster) => {
      const ownerId = toId(roster.owner_id);
      const user = ownerId ? usersById.get(ownerId) : null;
      const owners = [ownerId, ...(roster.co_owners ?? []).map(toId)].filter(Boolean);
      const { starters, bench } = buildLineup(league, roster);
      return {
        rosterId: String(roster.roster_id),
        ownerId,
        isOpen: !ownerId,
        isMine: Boolean(userId) && owners.includes(String(userId)),
        name: ownerId
          ? user?.metadata?.team_name?.trim() || user?.display_name || `Team ${roster.roster_id}`
          : 'Open spot',
        manager: user?.display_name ?? null,
        avatarUrl: getTeamAvatarUrl(user),
        starters,
        bench,
        playerCount: starters.filter((starter) => starter.playerId).length + bench.length,
        choppedRound: getChoppedRound(roster),
      };
    });
}

export function selectPlayoffDraft(league, drafts = []) {
  const list = drafts ?? [];
  return list.find((draft) => String(draft?.draft_id) === String(league?.draft_id)) ?? list[0] ?? null;
}

/** Teams in draft order, or null until Sleeper sets the order. */
export function buildDraftOrder(draft, teams = []) {
  const byRoster = new Map(teams.map((team) => [team.rosterId, team]));
  const byOwner = new Map(teams.filter((team) => team.ownerId).map((team) => [team.ownerId, team]));
  const ownerBySlot = new Map(Object.entries(draft?.draft_order ?? {}).map(([owner, slot]) => [Number(slot), owner]));
  if (ownerBySlot.size === 0) return null;
  const count = Number(draft?.settings?.teams) || teams.length;
  return Array.from({ length: count }, (_, index) => {
    const slot = index + 1;
    return {
      slot,
      team: byOwner.get(String(ownerBySlot.get(slot) ?? ''))
        ?? byRoster.get(String(draft?.slot_to_roster_id?.[slot] ?? ''))
        ?? null,
    };
  });
}

export function buildDraftRounds(picks = [], teams = []) {
  const byRoster = new Map(teams.map((team) => [team.rosterId, team]));
  const byOwner = new Map(teams.filter((team) => team.ownerId).map((team) => [team.ownerId, team]));
  const rounds = new Map();
  [...(picks ?? [])]
    .filter((pick) => toId(pick?.player_id))
    .sort((left, right) => Number(left.pick_no) - Number(right.pick_no))
    .forEach((pick) => {
      const round = Number(pick.round);
      const entry = {
        pickNo: Number(pick.pick_no),
        playerId: String(pick.player_id),
        metadata: pick.metadata ?? null,
        team: byRoster.get(String(pick.roster_id ?? '')) ?? byOwner.get(String(pick.picked_by ?? '')) ?? null,
      };
      rounds.set(round, [...(rounds.get(round) ?? []), entry]);
    });
  return [...rounds.entries()].map(([round, entries]) => ({ round, picks: entries }));
}

/** Shape one Sleeper player for CompanionPlayerRow. Draft metadata covers a missing record. */
export function toPlayoffPlayer(playerId, players, metadata = null) {
  const record = players?.[playerId] ?? null;
  const source = record ?? metadata ?? {};
  const position = normalizeLeaguePlayerPosition(source.position) ?? source.position ?? null;
  const name = [source.first_name, source.last_name].filter(Boolean).join(' ') || source.full_name;
  return {
    id: String(playerId),
    sleeperId: String(playerId),
    name: name || (position === 'DEF' ? `${playerId} D/ST` : 'Unknown player'),
    position,
    team: source.team || null,
    espn_id: record?.espn_id ?? null,
    record,
  };
}

/**
 * NFL teams whose players can still be drafted. `complete` is true once the
 * regular season is over and the field holds exactly 14 teams; before that,
 * only mathematically eliminated teams are left out. null means unknown, and
 * unknown shows every player.
 */
export function buildPlayoffField(picture) {
  if (!picture?.marksSupported) return null;
  const rows = [...picture.statusById.values()];
  if (picture.seasonComplete) {
    const teams = rows.filter((row) => row.seed != null).map((row) => normalizeProviderTeam(row.teamId));
    if (teams.length === PLAYOFF_FIELD_SIZE) return { complete: true, teams: new Set(teams) };
  }
  return {
    complete: false,
    teams: new Set(rows.filter((row) => !row.eliminated).map((row) => normalizeProviderTeam(row.teamId))),
  };
}

export function buildLeagueScoring(league) {
  return { ...DEFAULT_SCORING, ...importLeagueScoring(league?.scoring_settings) };
}

/** Regular season points per player under this league's scoring. */
export function buildRegularSeasonPoints({ league, weeklyStats, players }) {
  const calculate = createPointsCalculator(buildLeagueScoring(league));
  const result = new Map();
  for (const [playerId, rows] of Object.entries(weeklyStats ?? {})) {
    const position = normalizeLeaguePlayerPosition(players?.[playerId]?.position);
    if (!position) continue;
    let points = 0;
    let games = 0;
    for (const row of rows ?? []) {
      const week = Number(row?.week);
      if (!(week >= 1 && week <= REGULAR_SEASON_WEEKS) || !(Number(row.gp) > 0)) continue;
      games += 1;
      points += calculate(row, position);
    }
    if (games > 0) result.set(playerId, { points, games, average: points / games });
  }
  return result;
}

/** Ranked before any filter, so a filtered list keeps each player's true rank. */
export function buildPlayoffRankings({ league, points, players, teams = [], field = null }) {
  const filters = getLeaguePositionFilters(league?.roster_positions);
  const ownerByPlayer = new Map();
  teams.forEach((team) => {
    [...team.starters.map((starter) => starter.playerId), ...team.bench]
      .filter(Boolean)
      .forEach((playerId) => ownerByPlayer.set(playerId, team));
  });
  const rows = [];
  for (const [playerId, totals] of points ?? []) {
    const record = players?.[playerId];
    const player = toPlayoffPlayer(playerId, players);
    if (!player.team || !isWaiverEligiblePlayerRecord(record)) continue;
    if (!positionMatchesLeagueFilter(player.position, 'ALL', { availableFilters: filters })) continue;
    if (field && !field.teams.has(normalizeProviderTeam(player.team))) continue;
    rows.push({ playerId, player, ...totals, owner: ownerByPlayer.get(playerId) ?? null });
  }
  rows.sort((left, right) => right.points - left.points || left.player.name.localeCompare(right.player.name));
  return { filters, rows: rows.map((row, index) => ({ ...row, rank: index + 1 })) };
}

export function filterPlayoffRankings(rows, { position = 'ALL', query = '', availableOnly = false } = {}) {
  const text = query.trim().toLowerCase();
  return rows.filter((row) => (position === 'ALL' || row.player.position === position)
    && (!availableOnly || !row.owner)
    && (!text || row.player.name.toLowerCase().includes(text) || row.player.team.toLowerCase() === text));
}
