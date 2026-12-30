// offensiveLineModel.js — offensive line grades and usual starters for the
// Statistics team page, from Sleeper's weekly stat rows (no key needed).
//
// Pass blocking = sack rate and QB hit rate per dropback.
// Run blocking  = rushing yards before contact per carry and the share of
//                 carries stopped for a loss.
// These are team results, so the quarterback, backs, and scheme are in them too.
//
// Pure: no fetching. See docs/Team Dashboard.md.

import { getTeamAbbr } from '../liveScoringFeed.js';
import { lastName, nameKey } from './teamDashboardModel.js';

export const MIN_GRADED_GAMES = 4;
const MIN_GRADED_TEAMS = 8;
const LINE_POSITIONS = new Set(['OL', 'OT', 'OG', 'C', 'G', 'T']);
// A lineman "started" a game when he played at least this share of the team's snaps.
const START_SNAP_SHARE = 0.7;
const MIN_STARTS = 3;
const MIN_START_RATE = 0.4;
const LINE_SIZE = 5;
const OUT_STATUS = /^(out|injured reserve|ir\b|physically unable|pup|non-football|nfi|suspen|reserve)/i;

export const LINE_METRICS = [
  { key: 'sackRate', group: 'pass', label: 'Sacked per dropback', dir: -1, dp: 1, suffix: '%' },
  { key: 'hitRate', group: 'pass', label: 'QB hit per dropback', dir: -1, dp: 1, suffix: '%' },
  { key: 'beforeContact', group: 'run', label: 'Yards before contact per carry', dir: 1, dp: 1, suffix: '' },
  { key: 'stuffRate', group: 'run', label: 'Runs stopped for a loss', dir: -1, dp: 1, suffix: '%' },
];

const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/**
 * One Sleeper week cut down to what the line needs: each team's blocking totals
 * and its linemen's snaps. Takes the unfiltered feed; Sleeper's `position[]`
 * filter drops many linemen.
 */
export function compactLineWeek(rows = []) {
  const teams = [];
  const linemen = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const stats = row?.stats;
    const position = row?.player?.position;
    if (!stats || !row.team) continue;
    const team = getTeamAbbr(row.team);
    if (position === 'TEAM') {
      if (!num(stats.pass_att) && !num(stats.rush_att)) continue;
      teams.push({
        team,
        opp: getTeamAbbr(row.opponent),
        passAtt: num(stats.pass_att),
        sacked: num(stats.pass_sack),
        hitsMade: num(stats.qb_hit), // hits by this team's defense
        rushAtt: num(stats.rush_att),
        rushYd: num(stats.rush_yd),
        // Null, not zero: Sleeper leaves this out when a game was not charted.
        afterContact: stats.rush_yac == null ? null : num(stats.rush_yac),
        stuffed: num(stats.rush_tkl_loss),
      });
    } else if (LINE_POSITIONS.has(position) && num(stats.off_snp) > 0 && num(stats.tm_off_snp) > 0) {
      linemen.push({
        id: String(row.player_id),
        name: [row.player.first_name, row.player.last_name].filter(Boolean).join(' '),
        team,
        share: num(stats.off_snp) / num(stats.tm_off_snp),
      });
    }
  }
  return { teams, linemen };
}

const rate = (part, whole, scale = 1) => (whole > 0 ? (scale * part) / whole : null);

/**
 * Every team's blocking numbers for one week. `hits` is null without the
 * opponent's row, and `before` (yards before contact) when the game was not charted.
 */
function weekBlocking({ teams }) {
  const byTeam = new Map(teams.map((row) => [row.team, row]));
  return teams.map((row) => ({
    team: row.team,
    opp: row.opp,
    dropbacks: row.passAtt + row.sacked,
    sacked: row.sacked,
    hits: byTeam.get(row.opp)?.hitsMade ?? null,
    rushAtt: row.rushAtt,
    stuffed: row.stuffed,
    before: row.afterContact == null ? null : row.rushYd - row.afterContact,
  }));
}

/** `{ [team]: { [week]: numbers } }` for the Heatmap; `weeks` start at week 1. */
export function buildLineWeeks(weeks = []) {
  const table = {};
  weeks.forEach((week, index) => {
    for (const { team, opp: _opp, ...game } of weekBlocking(week)) (table[team] ??= {})[index + 1] = game;
  });
  return table;
}

// `side` is 'team' for a team's own blocking, or 'opp' for what its defense did to the lines it faced.
function teamTotals(weeks, side) {
  const totals = new Map();
  for (const week of weeks) {
    for (const game of weekBlocking(week)) {
      const id = game[side];
      if (!id) continue;
      if (!totals.has(id)) {
        totals.set(id, { games: 0, dropbacks: 0, sacked: 0, hits: 0, hitDropbacks: 0, rushAtt: 0, stuffed: 0, before: 0, chartedAtt: 0 });
      }
      const sum = totals.get(id);
      sum.games += 1;
      sum.dropbacks += game.dropbacks;
      sum.sacked += game.sacked;
      sum.rushAtt += game.rushAtt;
      sum.stuffed += game.stuffed;
      if (game.hits != null) {
        sum.hits += game.hits;
        sum.hitDropbacks += game.dropbacks;
      }
      if (game.before != null) {
        sum.before += game.before;
        sum.chartedAtt += game.rushAtt;
      }
    }
  }
  return totals;
}

/** The two Heatmap stats: a rate over any set of games, or null when none has it. */
export const LINE_HEATMAP_STATS = {
  ol_qb_hit: { part: 'hits', whole: 'dropbacks', scale: 100, dp: 1 },
  ol_before_contact: { part: 'before', whole: 'rushAtt', scale: 1, dp: 1 },
};

export function lineGameRate(games, statId) {
  const { part, whole, scale } = LINE_HEATMAP_STATS[statId];
  const usable = games.filter((game) => game?.[part] != null);
  const sum = (key) => usable.reduce((total, game) => total + game[key], 0);
  return rate(sum(part), sum(whole), scale);
}

function rankBy(entries, dir) {
  const sorted = [...entries].sort((a, b) => dir * (b.v - a.v) || a.id.localeCompare(b.id));
  let rank = 0;
  return sorted.map((entry, index) => {
    if (index === 0 || entry.v !== sorted[index - 1].v) rank = index + 1;
    return { ...entry, r: rank };
  });
}

function standardize(entries) {
  const mean = entries.reduce((total, entry) => total + entry.v, 0) / entries.length;
  const sd = Math.sqrt(entries.reduce((total, entry) => total + (entry.v - mean) ** 2, 0) / entries.length);
  return new Map(entries.map((entry) => [entry.id, sd ? (entry.v - mean) / sd : 0]));
}

/** Letter for a score in league standard deviations: C is the middle of the league. */
export function gradeLetter(score) {
  if (score >= 1) return 'A';
  if (score >= 0.35) return 'B';
  if (score > -0.35) return 'C';
  if (score > -1) return 'D';
  return 'F';
}

/**
 * League ranks for the four stats and the two grades. With `defense` the same
 * stats grade each team's front instead: pass rush and run defense, where 1st is
 * the hardest to block.
 * @param {Array<{ week: number, teams: object[], linemen: object[] }>} weeks compactLineWeek output
 */
export function buildLineGrades(weeks = [], { defense = false } = {}) {
  const totals = teamTotals(weeks, defense ? 'opp' : 'team');
  const rows = [...totals].filter(([, sum]) => sum.games >= MIN_GRADED_GAMES).map(([id, sum]) => ({
    id,
    sackRate: rate(sum.sacked, sum.dropbacks, 100),
    hitRate: rate(sum.hits, sum.hitDropbacks, 100),
    beforeContact: rate(sum.before, sum.chartedAtt),
    stuffRate: rate(sum.stuffed, sum.rushAtt, 100),
  })).filter((row) => LINE_METRICS.every(({ key }) => row[key] != null));
  if (rows.length < MIN_GRADED_TEAMS) return { metrics: [], grades: {} };

  const metrics = LINE_METRICS.map((metric) => {
    const dir = defense ? -metric.dir : metric.dir;
    return { ...metric, dir, vals: rankBy(rows.map((row) => ({ id: row.id, v: row[metric.key] })), dir) };
  });
  const grades = {};
  for (const group of ['pass', 'run']) {
    const parts = metrics.filter((metric) => metric.group === group)
      .map((metric) => ({ dir: metric.dir, scores: standardize(metric.vals) }));
    const combined = rows.map(({ id }) => ({
      id,
      v: parts.reduce((total, part) => total + part.dir * part.scores.get(id), 0) / parts.length,
    }));
    // Standardized again so a letter means the same thing for both grades.
    const scores = standardize(combined);
    grades[group] = rankBy([...scores].map(([id, v]) => ({ id, v })), 1)
      .map(({ id, v, r }) => ({ id, r, letter: gradeLetter(v) }));
  }
  return { metrics, grades };
}

/**
 * The team's regular starting linemen this season, most starts first.
 * `through` counts the team's games up to his last one, so a starter hurt early
 * is judged on the games before the injury. `early` marks a man who qualifies
 * only that way; he may also have been benched, so the roster has to decide.
 */
export function lineStarters(weeks = [], team) {
  const people = new Map();
  let games = 0;
  for (const { teams, linemen } of weeks) {
    if (!teams.some((row) => row.team === team)) continue;
    games += 1;
    for (const man of linemen) {
      if (man.team !== team) continue;
      const entry = people.get(man.id) ?? { id: man.id, name: man.name, starts: 0, snaps: 0, through: 0 };
      entry.name = man.name;
      entry.through = games;
      entry.snaps += man.share;
      if (man.share >= START_SNAP_SHARE) entry.starts += 1;
      people.set(man.id, entry);
    }
  }
  return {
    games,
    starters: [...people.values()]
      .filter((entry) => entry.starts >= Math.max(MIN_STARTS, MIN_START_RATE * entry.through))
      .sort((a, b) => b.starts - a.starts || b.snaps - a.snaps)
      .map(({ id, name, starts, through }) => ({
        id, name, starts, through, ...(starts < MIN_START_RATE * games && { early: true }),
      })),
  };
}

// Sleeper and ESPN can use different first names for one man (Vega and
// Olaivavega Ioane). Accept the only lineman with that last name when one first
// name contains the other; anything looser could link a traded starter to his
// replacement.
function nicknameMatch(name, linemen) {
  const last = nameKey(lastName(name));
  const first = nameKey(String(name).split(' ')[0]);
  const sameLast = linemen.filter((player) => nameKey(lastName(player.displayName)) === last);
  if (sameLast.length !== 1 || !first) return null;
  const other = nameKey(sameLast[0].displayName.split(' ')[0]);
  return other && (other.includes(first) || first.includes(other)) ? sameLast[0] : null;
}

export const isOutStatus = (status) => OUT_STATUS.test(String(status ?? '').trim());

/**
 * The five usual starters with today's roster status. For the current season a
 * starter who has left the team makes room for the next one; for a past season
 * (`current` false) there is no status to show. A starter who is out is weighed
 * on the games before his injury, so he keeps his place over his replacement.
 */
export function lineStarterStatus(starters = [], roster = [], { current = true, games = 1 } = {}) {
  const byName = new Map((roster ?? []).map((player) => [nameKey(player.displayName), player]));
  const linemen = (roster ?? []).filter((player) => LINE_POSITIONS.has(player.position));
  const linked = starters.map((starter) => {
    const player = byName.get(nameKey(starter.name)) ?? nicknameMatch(starter.name, linemen);
    const status = current ? player?.injuryStatus ?? null : null;
    return { ...starter, player, status, out: isOutStatus(status) };
  });
  const startRate = ({ out, starts, through }) => starts / (out && through ? through : games);
  return linked
    .filter((starter) => (starter.player || !current || !byName.size) && (starter.out || !starter.early))
    .sort((a, b) => startRate(b) - startRate(a) || b.starts - a.starts)
    .slice(0, LINE_SIZE)
    .sort((a, b) => b.starts - a.starts);
}

/** Counts who is out only when a roster supplied their status. */
export function lineStartersTitle(starters = [], { current = true } = {}) {
  if (!current || !starters.some((starter) => starter.player)) return 'Usual starters';
  return `${starters.filter((starter) => starter.out).length} of ${starters.length} usual starters out`;
}

/**
 * One line against the front it faces, for one kind of play: both grades and
 * both teams' numbers. Null until both teams are graded.
 * @param {object} data the /offensive-line answer
 * @param {{ team: string, opponent: string, group: 'pass' | 'run' }} options
 */
export function buildLineMatchup(data, { team, opponent, group }) {
  const grade = (source, id) => {
    const list = source?.grades?.[group] ?? [];
    const entry = list.find((item) => item.id === id);
    return entry ? { letter: entry.letter, rank: entry.r, count: list.length } : null;
  };
  const line = grade(data, team);
  const front = grade(data?.front, opponent);
  if (!line || !front) return null;
  const stat = (source, key, id) => {
    const { vals } = source.metrics.find((metric) => metric.key === key);
    const entry = vals.find((item) => item.id === id);
    return { value: entry.v, rank: entry.r, count: vals.length };
  };
  return {
    group,
    line,
    front,
    metrics: LINE_METRICS.filter((metric) => metric.group === group).map(({ key, label, dp, suffix }) => ({
      key, label, dp, suffix, line: stat(data, key, team), front: stat(data.front, key, opponent),
    })),
  };
}
