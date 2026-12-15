import {
  calcPoints,
  getPositionScoringSettings,
  STAT_TO_SCORING_KEY,
} from './scoringEngine.js';

const EPSILON = 0.005;

function roundPoints(value) {
  return Math.round(Number(value) * 100) / 100;
}

function normalizeName(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\s+(jr|sr|ii|iii|iv|v)\.?$/i, '')
    .replace(/[.''-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getPlayerName(player = {}) {
  return player.full_name
    ?? player.displayName
    ?? player.name
    ?? `${player.first_name ?? ''} ${player.last_name ?? ''}`.trim()
    ?? '';
}

function addCandidate(candidates, value) {
  if (value == null) return;
  const normalized = String(value).trim();
  if (!normalized || candidates.includes(normalized)) return;
  candidates.push(normalized);
}

function getPlayerIdCandidates(query = {}) {
  const candidates = [];
  const rawIds = [
    query.playerId,
    query.id,
    query.sleeperId,
  ];
  for (const id of rawIds) addCandidate(candidates, id);
  return candidates;
}

function buildFallbackPlayer(query = {}, id = null) {
  const displayName = query.playerName ?? query.player ?? query.name ?? id ?? '';
  return {
    full_name: displayName,
    position: query.position ?? null,
  };
}

export function findFantasyDiagnosticPlayer(players = {}, query = {}, weeklyStats = {}) {
  const candidates = getPlayerIdCandidates(query);
  for (const id of candidates) {
    if (players?.[id]) return { id, player: players[id], matchType: 'id' };
  }
  for (const id of candidates) {
    if (weeklyStats?.[id]) return { id, player: buildFallbackPlayer(query, id), matchType: 'weekly-id' };
  }

  const requestedName = normalizeName(query.playerName ?? query.player ?? query.name);
  if (!requestedName) return null;

  for (const [id, player] of Object.entries(players ?? {})) {
    const playerName = normalizeName(getPlayerName(player));
    if (playerName && playerName === requestedName) return { id, player, matchType: 'name' };
  }

  for (const [id, player] of Object.entries(players ?? {})) {
    const playerName = normalizeName(getPlayerName(player));
    if (playerName && playerName.includes(requestedName)) return { id, player, matchType: 'partial-name' };
  }

  return null;
}

function inferPositionFromStats(entry = {}) {
  if ((entry.pass_att ?? entry.pass_cmp ?? entry.pass_yd ?? entry.pass_td) != null) return 'QB';
  if ((entry.fgm ?? entry.xpm ?? entry.fgmiss ?? entry.xpmiss) != null) return 'K';
  if ((entry.pts_allow ?? entry.yds_allow ?? entry.sack ?? entry.int ?? entry.safe) != null) return 'DEF';
  return null;
}

function getAppliedFantasyTotal(entry = {}) {
  const value = entry._fantasyPoints ?? entry.fantasy_points ?? entry.appliedTotal;
  return Number.isFinite(Number(value)) ? roundPoints(value) : null;
}

function clearAppliedFantasyFields(row = {}) {
  const next = { ...row };
  delete next._fantasyPoints;
  delete next.fantasy_points;
  delete next.appliedTotal;
  delete next._fantasyContributions;
  return next;
}

function addContribution(rows, { statKey, scoringKey, label, statValue, multiplier, source = 'raw' }) {
  const numericStat = Number(statValue);
  const numericMultiplier = Number(multiplier);
  if (!Number.isFinite(numericStat) || !Number.isFinite(numericMultiplier)) return;
  const points = numericStat * numericMultiplier;
  if (Math.abs(points) < EPSILON) return;
  rows.push({
    statKey,
    scoringKey,
    label: label ?? scoringKey,
    statValue: numericStat,
    multiplier: numericMultiplier,
    points: roundPoints(points),
    source,
  });
}

export function explainFantasyScore(entry, scoringSettings, position = null) {
  if (!entry || !scoringSettings) {
    return { appliedTotal: null, calculatedTotal: 0, gridshiftTotal: 0, rows: [] };
  }

  const positionSettings = getPositionScoringSettings(scoringSettings, position);
  const rows = [];

  for (const [statKey, scoringKey] of Object.entries(STAT_TO_SCORING_KEY)) {
    addContribution(rows, {
      statKey,
      scoringKey,
      statValue: entry[statKey],
      multiplier: positionSettings[scoringKey] ?? 0,
    });
  }

  if (position === 'TE' && entry.rec) {
    addContribution(rows, { statKey: 'rec', scoringKey: 'bonus_rec_te', statValue: entry.rec, multiplier: positionSettings.bonus_rec_te ?? 0, source: 'position-bonus' });
  }
  if (position === 'RB' && entry.rec) {
    addContribution(rows, { statKey: 'rec', scoringKey: 'bonus_rec_rb', statValue: entry.rec, multiplier: positionSettings.bonus_rec_rb ?? 0, source: 'position-bonus' });
  }
  if (position === 'WR' && entry.rec) {
    addContribution(rows, { statKey: 'rec', scoringKey: 'bonus_rec_wr', statValue: entry.rec, multiplier: positionSettings.bonus_rec_wr ?? 0, source: 'position-bonus' });
  }
  if (position === 'RB' && entry.rush_att) {
    addContribution(rows, { statKey: 'rush_att', scoringKey: 'bonus_rush_att', statValue: entry.rush_att, multiplier: positionSettings.bonus_rush_att ?? 0, source: 'position-bonus' });
  }
  if (position === 'QB') {
    addContribution(rows, { statKey: 'pass_fd+rush_fd', scoringKey: 'bonus_fd_qb', statValue: (entry.pass_fd ?? 0) + (entry.rush_fd ?? 0), multiplier: positionSettings.bonus_fd_qb ?? 0, source: 'position-bonus' });
  }
  if (position === 'RB') {
    addContribution(rows, { statKey: 'rush_fd+rec_fd', scoringKey: 'bonus_fd_rb', statValue: (entry.rush_fd ?? 0) + (entry.rec_fd ?? 0), multiplier: positionSettings.bonus_fd_rb ?? 0, source: 'position-bonus' });
  }
  if (position === 'WR') {
    addContribution(rows, { statKey: 'rec_fd', scoringKey: 'bonus_fd_wr', statValue: entry.rec_fd ?? 0, multiplier: positionSettings.bonus_fd_wr ?? 0, source: 'position-bonus' });
  }
  if (position === 'TE') {
    addContribution(rows, { statKey: 'rec_fd', scoringKey: 'bonus_fd_te', statValue: entry.rec_fd ?? 0, multiplier: positionSettings.bonus_fd_te ?? 0, source: 'position-bonus' });
  }

  const calculatedTotal = roundPoints(rows.reduce((sum, row) => sum + row.points, 0));
  const appliedTotal = getAppliedFantasyTotal(entry);
  const gridshiftTotal = roundPoints(calcPoints(clearAppliedFantasyFields(entry), scoringSettings, position));
  const appliedContributions = entry._fantasyContributions && typeof entry._fantasyContributions === 'object'
    ? { ...entry._fantasyContributions }
    : null;

  return {
    appliedTotal,
    appliedContributions,
    calculatedTotal,
    gridshiftTotal,
    rows,
  };
}

function isMissingCandidatePlausible(scoringKey, entry = {}) {
  switch (scoringKey) {
    case 'bonus_pass_yd_300':
      return Number(entry.pass_yd ?? 0) >= 300;
    case 'bonus_pass_yd_400':
      return Number(entry.pass_yd ?? 0) >= 400;
    case 'bonus_rush_yd_100':
      return Number(entry.rush_yd ?? 0) >= 100;
    case 'bonus_rush_yd_200':
      return Number(entry.rush_yd ?? 0) >= 200;
    case 'bonus_rec_yd_100':
      return Number(entry.rec_yd ?? 0) >= 100;
    case 'bonus_rec_yd_200':
      return Number(entry.rec_yd ?? 0) >= 200;
    case 'bonus_rush_rec_yd_100':
      return Number(entry.rush_yd ?? 0) + Number(entry.rec_yd ?? 0) >= 100;
    case 'bonus_rush_rec_yd_200':
      return Number(entry.rush_yd ?? 0) + Number(entry.rec_yd ?? 0) >= 200;
    case 'bonus_pass_cmp_25':
      return Number(entry.pass_cmp ?? 0) >= 25;
    case 'bonus_rush_att_20':
      return Number(entry.rush_att ?? 0) >= 20;
    case 'bonus_pass_td_40p':
    case 'bonus_pass_td_50p':
      return Number(entry.pass_td ?? 0) > 0;
    case 'bonus_rush_td_40p':
    case 'bonus_rush_td_50p':
      return Number(entry.rush_td ?? 0) > 0;
    case 'bonus_rec_td_40p':
    case 'bonus_rec_td_50p':
      return Number(entry.rec_td ?? 0) > 0;
    case 'bonus_rec_40p':
      return Number(entry.rec ?? 0) > 0;
    case 'bonus_rush_40p':
      return Number(entry.rush_att ?? 0) > 0;
    default:
      return true;
  }
}

function buildMissingCandidates(positionSettings, rows, delta, entry) {
  const usedKeys = new Set(rows.map((row) => row.scoringKey));
  const candidates = [];

  for (const [scoringKey, value] of Object.entries(positionSettings ?? {})) {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue) || Math.abs(numericValue) < EPSILON) continue;
    if (usedKeys.has(scoringKey)) continue;
    if (!isMissingCandidatePlausible(scoringKey, entry)) continue;

    const unitsNeeded = delta / numericValue;
    const nearestWhole = Math.round(unitsNeeded);
    const nearWhole = Math.abs(unitsNeeded - nearestWhole) < 0.02;
    if (nearWhole && nearestWhole > 0 && nearestWhole <= 5) {
      candidates.push({
        scoringKey,
        value: numericValue,
        unitsNeeded: nearestWhole,
        wouldAdd: roundPoints(nearestWhole * numericValue),
      });
    }
  }

  return candidates.sort((left, right) => Math.abs(left.unitsNeeded) - Math.abs(right.unitsNeeded));
}

export function reconcileFantasyScore({
  players = {},
  weeklyStats = {},
  scoringSettings,
  playerId = null,
  player = null,
  playerName = null,
  name = null,
  week,
  position = null,
  expected = null,
} = {}) {
  const match = findFantasyDiagnosticPlayer(players, { playerId, player, playerName, name, position }, weeklyStats);
  if (!match) {
    return {
      ok: false,
      error: 'Player not found in fantasy player map.',
      query: { playerId, player, playerName, name, week, expected },
    };
  }

  const numericWeek = Number(week);
  const weekly = weeklyStats?.[match.id] ?? [];
  const entry = weekly.find((row) => Number(row.week) === numericWeek) ?? null;
  if (!entry) {
    return {
      ok: false,
      error: 'Weekly fantasy row not found for player/week.',
      player: { id: match.id, name: getPlayerName(match.player), position: match.player?.position },
      availableWeeks: weekly.map((row) => row.week).filter((value) => value != null),
      query: { week: numericWeek, expected },
    };
  }

  const resolvedPosition = position ?? match.player?.position ?? inferPositionFromStats(entry);
  const explanation = explainFantasyScore(entry, scoringSettings, resolvedPosition);
  const expectedTotal = Number(expected);
  const hasExpected = Number.isFinite(expectedTotal);
  const delta = hasExpected ? roundPoints(expectedTotal - explanation.gridshiftTotal) : null;
  const positionSettings = getPositionScoringSettings(scoringSettings, resolvedPosition);

  return {
    ok: true,
    player: {
      id: match.id,
      name: getPlayerName(match.player),
      position: resolvedPosition,
      matchType: match.matchType,
    },
    week: numericWeek,
    expected: hasExpected ? roundPoints(expectedTotal) : null,
    gridshiftTotal: explanation.gridshiftTotal,
    rawCalculatedTotal: explanation.calculatedTotal,
    appliedTotal: explanation.appliedTotal,
    delta,
    status: hasExpected
      ? (Math.abs(delta) < 0.01 ? 'match' : 'mismatch')
      : 'no-expected-total',
    missingCandidates: hasExpected
      ? buildMissingCandidates(positionSettings, explanation.rows, delta, entry)
      : [],
    appliedContributions: explanation.appliedContributions,
    rows: explanation.rows,
    rawStats: Object.fromEntries(Object.entries(entry).filter(([, value]) => (
      typeof value === 'number' && Math.abs(value) >= EPSILON
    ))),
  };
}
