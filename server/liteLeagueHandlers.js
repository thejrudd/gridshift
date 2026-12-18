import { Router } from 'express';
import { getFantasyCurrentWeek, getFantasyLeagueMaxWeek } from '../src/utils/fantasySeasonWeeks.js';
import { getOfficialMatchupRowPoints } from '../src/utils/liveScoringFeed.js';
import { createPublicRequestGuard } from './publicRequestGuard.js';

const BASE = 'https://api.sleeper.app/v1';
const VIEWS = new Set(['matchups', 'rosters', 'standings']);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const MAX_CACHE_ENTRIES = 256;

function createSleeperReader(fetchImpl) {
  const cache = new Map();
  const inFlight = new Map();

  async function read(path, ttl) {
    const entry = cache.get(path);
    if (entry?.expiresAt > Date.now()) return entry.value;
    if (inFlight.has(path)) return inFlight.get(path);

    const request = (async () => {
      const response = await fetchImpl(BASE + path, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Sleeper request failed');
      const value = await response.json();
      cache.delete(path);
      const fetchedAt = Date.now();
      cache.set(path, { value, fetchedAt, expiresAt: fetchedAt + ttl });
      if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
      return value;
    })().finally(() => inFlight.delete(path));

    inFlight.set(path, request);
    return request;
  }
  read.updatedAt = path => new Date(cache.get(path)?.fetchedAt ?? Date.now()).toISOString();
  return read;
}

function playerRows({ row, positions, players, reserves = [], taxi = [] }) {
  const starters = (row.starters ?? []).map(String);
  const ids = [...new Set([...starters, ...(row.players ?? []), ...reserves, ...taxi].map(String))];
  return ids.filter((id) => id && id !== '0').map((id) => {
    const player = players?.[id];
    const index = starters.indexOf(id);
    const position = player?.position;
    const slot = index >= 0
      ? positions[index] ?? position
      : reserves.includes(id) ? 'IR' : taxi.includes(id) ? 'TAXI' : 'BN';
    return {
      id,
      name: player?.full_name || [player?.first_name, player?.last_name].filter(Boolean).join(' ') || id,
      position,
      slot,
      detail: player?.team,
    };
  });
}

function buildTeams({ league, users, rosters, matchups, players, view }) {
  const byOwner = new Map(users.map((user) => [user.user_id, user]));
  const byRoster = new Map(matchups.map((row) => [String(row.roster_id), row]));
  const opponents = new Map();
  for (const row of matchups) {
    if (row.matchup_id == null) continue;
    const group = opponents.get(row.matchup_id) ?? [];
    group.push(String(row.roster_id));
    opponents.set(row.matchup_id, group);
  }

  const positions = (league.roster_positions ?? []).filter((slot) => !['BN', 'IR', 'TAXI'].includes(slot));

  const teams = rosters.map((roster) => {
    const id = String(roster.roster_id);
    const owner = byOwner.get(roster.owner_id);
    const name = owner?.metadata?.team_name || roster.metadata?.team_name || owner?.display_name || `Roster ${id}`;
    const team = { id, name };
    if (view === 'standings') {
      const { wins = 0, losses = 0, ties = 0, fpts = 0, fpts_decimal = 0 } = roster.settings ?? {};
      return { ...team, wins, losses, ties, pointsFor: fpts + fpts_decimal / 100 };
    }
    if (view === 'rosters') {
      return {
        ...team,
        players: playerRows({
          row: roster,
          positions,
          players,
          reserves: roster.reserve ?? [],
          taxi: roster.taxi ?? [],
        }),
      };
    }

    const row = byRoster.get(id);
    const group = opponents.get(row?.matchup_id);
    return {
      ...team,
      score: getOfficialMatchupRowPoints(row),
      opponentId: group?.length === 2 ? group.find((other) => other !== id) ?? null : null,
    };
  });

  if (view === 'standings') {
    teams.sort((a, b) => b.wins - a.wins || b.ties - a.ties || b.pointsFor - a.pointsFor || a.name.localeCompare(b.name));
  }
  return teams;
}

export function createLiteLeagueRouter({ fetchImpl = globalThis.fetch } = {}) {
  const router = Router();
  const read = createSleeperReader(fetchImpl);
  const guard = createPublicRequestGuard({ maxRequests: 60, maxConcurrent: 20, label: 'Lite leagues' });

  router.get('/:id', guard, async (req, res) => {
    const { id } = req.params;
    const { view = 'matchups', week: requestedWeek } = req.query;
    res.set('Cache-Control', 'no-store');
    if (!/^[0-9]{1,24}$/.test(id) || !VIEWS.has(view)
      || (requestedWeek != null && (typeof requestedWeek !== 'string' || !/^(?:[1-9]|1[0-8])$/.test(requestedWeek)))) {
      return res.status(400).json({ error: 'Enter a valid Sleeper league ID, view and week.' });
    }

    const path = `/league/${id}`;
    try {
      const league = await read(path, 5 * MINUTE);
      if (!league) return res.status(404).json({ error: 'Sleeper league not found.' });
      if (league.sport !== 'nfl') return res.status(400).json({ error: 'Enter a Sleeper NFL league ID.' });

      const maxWeek = getFantasyLeagueMaxWeek(league);
      if (requestedWeek != null && Number(requestedWeek) > maxWeek) {
        return res.status(400).json({ error: `This Sleeper league ends in week ${maxWeek}.` });
      }

      const weekPromise = requestedWeek != null
        ? Promise.resolve(Number(requestedWeek))
        : read('/state/nfl', MINUTE).catch(() => null).then((state) => Math.min(
          maxWeek,
          getFantasyCurrentWeek({ state, league, season: league.season }) ?? 1,
        ));

      const [week, users, rosters, matchups, players] = await Promise.all([
        weekPromise,
        read(`${path}/users`, MINUTE),
        read(`${path}/rosters`, MINUTE),
        view === 'matchups' ? weekPromise.then((week) => read(`${path}/matchups/${week}`, 30_000)) : [],
        view === 'rosters' ? read('/players/nfl', DAY) : null,
      ]);

      if (!Array.isArray(rosters) || !Array.isArray(users) || !Array.isArray(matchups)) {
        throw new Error('Invalid Sleeper league data');
      }

      return res.json({
        name: league.name,
        updatedAt: read.updatedAt(view === 'matchups' ? `${path}/matchups/${week}` : `${path}/rosters`),
        week,
        teams: buildTeams({ league, users, rosters, matchups, players, view }),
      });
    } catch {
      return res.status(502).json({ error: 'Sleeper league data is temporarily unavailable.' });
    }
  });

  return router;
}
