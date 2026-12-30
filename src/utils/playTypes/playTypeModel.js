// playTypeModel.js — what kind of play each snap was, and what teams and
// players do with each kind.
//
// Pure builders shared by the server route (server/playInsightsService.js),
// Statistics Scores (one game's play mix), and unit tests. Everything is read
// from the provider's own play rows. They carry no coverage, blitz, play
// action, RPO, or blocking-scheme labels, so none of those appear here.

import { getTeamAbbr } from '../liveScoringFeed.js';
import { resolveOffenseDefenseTeams } from '../playByPlay/normalizePlay.js';
import { positionGroup } from '../playerMetrics.js';

// The feed folds the try into the touchdown play's own text.
const TRY_TEXT = /(?:TWO-POINT CONVERSION ATTEMPT|\b[\w.'’-]+ extra point\b)[\s\S]*$/i;
const NOT_SCRIMMAGE = /\bNo Play\b|\bkneels?\b|\bspiked?\b|\bpunts\b|\bfield goal\b|\bkicks (?:onside )?-?\d+ yards?\b/i;
const NOT_SCRIMMAGE_TYPES = /^(?:kickoff|punt|field-goal|blocked|muffed-punt|timeout|official-timeout|two-minute|end-)/;
const TURNOVER_TYPES = new Set([
  'pass-interception-return', 'interception-return-touchdown', 'fumble-recovery-opponent',
  'sack-opp-fumble-recovery', 'fumble-return-touchdown',
]);
const RUN_GAP = /\b(up the middle|(?:left|right) (?:guard|tackle|end))\b/;
const PASS_ZONE = /\bpass (?:incomplete )?(short|deep) (left|middle|right)\b/;

export const PLAY_TYPES = Object.freeze([
  { id: 'short', label: 'Short pass', pass: true, color: 'var(--color-scoring-passing)' },
  { id: 'deep', label: 'Deep pass', pass: true, color: 'var(--color-scoring-bonus)' },
  { id: 'sack', label: 'Sack', pass: true, color: 'var(--color-scoring-negative)' },
  { id: 'scramble', label: 'Scramble', pass: true, color: 'var(--color-scoring-special)' },
  { id: 'inside', label: 'Inside run', pass: false, color: 'var(--color-scoring-rushing)' },
  { id: 'edge', label: 'Edge run', pass: false, color: 'var(--color-scoring-receiving)' },
]);
export const PLAY_LOOKS = Object.freeze([
  { id: 'gun', label: 'Shotgun' },
  { id: 'center', label: 'Under center' },
  { id: 'noHuddle', label: 'No huddle' },
]);

/** The play as it stood: after a replay reversal, and without the try. */
function officialText(value) {
  const text = String(value ?? '');
  const reversed = text.split(/\bREVERSED\.?\s*/);
  const last = reversed.length > 1 ? reversed.at(-1).trim() : '';
  return (/\bpass\b|sacked|scrambles|\bfor\b/.test(last) ? last : text).replace(TRY_TEXT, '');
}

function participant(raw, type) {
  return (raw?.participants ?? []).find((entry) => entry?.type === type)?.player_id ?? null;
}

function textYards(text) {
  if (/\bfor no gain\b/.test(text)) return 0;
  const match = /\bfor (-?\d+) yards?\b/.exec(text);
  return match ? Number(match[1]) : null;
}

/**
 * One scrimmage play, or null for kicks, kneels, spikes, wiped-out plays, and
 * plays whose text names neither a pass nor a run direction.
 */
export function classifyPlay(raw, { homeTeam, awayTeam } = {}) {
  const slug = raw?.type_slug ?? '';
  const down = Number(raw?.start_down);
  if (!(down >= 1 && down <= 4) || NOT_SCRIMMAGE_TYPES.test(slug)) return null;
  const text = officialText(raw.text);
  if (NOT_SCRIMMAGE.test(text)) return null;
  const sack = /\bsacked\b/.test(text);
  const scramble = /\bscrambles\b/.test(text);
  const zone = PASS_ZONE.exec(text);
  const threw = !sack && !scramble && /\bpass\b/.test(text);
  const gap = threw || sack || scramble ? null : RUN_GAP.exec(text)?.[1] ?? null;
  if (!threw && !sack && !scramble && !gap) return null;
  const type = sack ? 'sack' : scramble ? 'scramble'
    : threw ? (zone ? zone[1] : null)
      : /middle|guard/.test(gap) ? 'inside' : 'edge';

  // The row goes in as `raw`: the resolver reads the play's type only there, and
  // without it a turnover, which the feed lists under the team that gained the
  // ball, would count as that team's own play.
  const { offenseTeam, defenseTeam } = resolveOffenseDefenseTeams({ raw }, { homeTeam, awayTeam, normalizeTeam: getTeamAbbr });
  if (!offenseTeam || !defenseTeam) return null;
  const intercepted = /\bINTERCEPTED\b/.test(text);
  const turnover = intercepted || TURNOVER_TYPES.has(slug);
  const complete = threw && !intercepted && !/\bincomplete\b/.test(text);
  const yards = threw && !complete ? 0 : textYards(text) ?? (Number(raw.stat_yardage) || 0);
  const touchdown = !turnover && /\bTOUCHDOWN\b(?! NULLIFIED)/.test(text);
  const distance = Number(raw.start_distance) || 10;
  return {
    type,
    pass: threw || sack || scramble,
    threw,
    middle: zone?.[2] === 'middle',
    hit: /\[[A-Z]/.test(text),
    gun: /\bShotgun\b/.test(text),
    noHuddle: /\bNo Huddle\b/i.test(text),
    offense: offenseTeam,
    defense: defenseTeam,
    down,
    distance,
    toGo: Number(raw.start_yards_to_endzone) || 50,
    yards,
    complete,
    intercepted,
    returnedForTouchdown: intercepted && /\bTOUCHDOWN\b(?! NULLIFIED)/.test(text),
    fumbleLost: turnover && !intercepted,
    touchdown,
    firstDown: !turnover && (touchdown || yards >= distance),
    passer: participant(raw, 'passer'),
    receiver: threw ? participant(raw, 'receiver') : null,
    rusher: threw || sack ? null : participant(raw, 'rusher') ?? (scramble ? participant(raw, 'passer') : null),
    fumbler: participant(raw, 'fumbler'),
  };
}

/** A play succeeds when it gains 45% of the needed yards on first down, 60% on second, all of them after that. */
export function isSuccess(play) {
  if (play.intercepted || play.fumbleLost) return false;
  return play.touchdown || play.yards >= play.distance * ({ 1: 0.45, 2: 0.6 }[play.down] ?? 1);
}

/** Every scrimmage play of one Scores game detail. */
export function classifyGame(detail) {
  const homeTeam = getTeamAbbr(detail?.game?.home_team?.abbreviation);
  const awayTeam = getTeamAbbr(detail?.game?.visitor_team?.abbreviation);
  const seen = new Set();
  return (detail?.plays ?? []).flatMap((raw) => {
    if (raw?.id != null && seen.has(raw.id)) return [];
    seen.add(raw?.id);
    const play = classifyPlay(raw, { homeTeam, awayTeam });
    return play ? [play] : [];
  });
}

/* ---------- Play mix ---------- */

const lookOf = { gun: (play) => play.gun, center: (play) => !play.gun, noHuddle: (play) => play.noHuddle };

/** Counts and successes by play type and look: `{ n, pass, types: { short: [n, successes] }, looks }`. */
export function buildPlayMix(plays = []) {
  const count = (test) => {
    const matching = plays.filter(test);
    return [matching.length, matching.filter(isSuccess).length];
  };
  return {
    n: plays.length,
    pass: plays.filter((play) => play.pass).length,
    types: Object.fromEntries(PLAY_TYPES.map(({ id }) => [id, count((play) => play.type === id)])),
    looks: Object.fromEntries(PLAY_LOOKS.map(({ id }) => [id, count(lookOf[id])])),
  };
}

/* ---------- Adjusted ratings ---------- */

// Success, plus credit for explosive gains and scores, less losses and turnovers.
function playValue(play) {
  if (play.intercepted || play.fumbleLost) return -4;
  const needed = play.distance * ({ 1: 0.45, 2: 0.6 }[play.down] ?? 1);
  let value = isSuccess(play) ? 1 : play.yards >= needed * 0.7 ? 0.5 : 0;
  if (play.yards <= -3) value -= 1;
  for (const mark of [10, 20, 40]) if (play.yards >= mark) value += 1;
  return value + (play.touchdown ? 1 : 0);
}

const situation = (play) => [
  play.pass ? 'p' : 'r',
  play.down,
  play.distance <= 3 ? 0 : play.distance <= 7 ? 1 : play.distance <= 12 ? 2 : 3,
  play.toGo <= 10 ? 0 : play.toGo <= 20 ? 1 : 2,
].join('|');

const mean = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const RATING_PRIOR_PLAYS = 100; // league-average plays mixed in, so a thin sample stays near zero
const RATING_PASSES = 40;

/**
 * How far each team's plays sit above or below the league average for the same
 * down, distance, and field position, corrected for the opponents faced.
 * Percent of the average play's value; a good defense is negative.
 */
export function buildAdjustedRatings(plays = []) {
  const byBucket = new Map();
  const valued = plays.map((play) => ({ play, value: playValue(play), bucket: situation(play) }));
  for (const { bucket, value } of valued) {
    if (!byBucket.has(bucket)) byBucket.set(bucket, []);
    byBucket.get(bucket).push(value);
  }
  const baseline = new Map([...byBucket].map(([bucket, values]) => [bucket, mean(values)]));
  const leagueValue = mean(valued.map(({ value }) => value));
  if (!(leagueValue > 0)) return { offense: {}, defense: {} };
  const offense = {};
  const defense = {};
  // Per team: plays, value above the situation's average, and plays by opponent.
  const tally = (side, team, opponent, over) => {
    const entry = (side[team] ??= { n: 0, over: 0, opponents: {} });
    entry.n += 1;
    entry.over += over;
    entry.opponents[opponent] = (entry.opponents[opponent] ?? 0) + 1;
  };
  for (const { play, value, bucket } of valued) {
    const over = value - baseline.get(bucket);
    tally(offense, play.offense, play.defense, over);
    tally(defense, play.defense, play.offense, over);
  }
  const solve = (side, other) => Object.fromEntries(Object.entries(side).map(([team, entry]) => [
    team,
    Object.entries(entry.opponents).reduce((sum, [opponent, n]) => sum - n * (other[opponent] ?? 0), entry.over) / (entry.n + RATING_PRIOR_PLAYS),
  ]));
  let offenseRating = {};
  let defenseRating = {};
  for (let pass = 0; pass < RATING_PASSES; pass += 1) {
    offenseRating = solve(offense, defenseRating);
    defenseRating = solve(defense, offenseRating);
  }
  const percent = (ratings) => Object.fromEntries(Object.entries(ratings)
    .map(([team, value]) => [team, Math.round((value / leagueValue) * 1000) / 10]));
  return { offense: percent(offenseRating), defense: percent(defenseRating) };
}

/* ---------- Player and opponent cells ---------- */

export const PROFILE_POSITIONS = Object.freeze(['QB', 'RB', 'WR', 'TE']);

const TARGET_CELLS = [
  { id: 'shortOutside', label: 'Short outside', test: (play) => play.type === 'short' && !play.middle },
  { id: 'shortMiddle', label: 'Short middle', test: (play) => play.type === 'short' && play.middle },
  { id: 'deep', label: 'Deep', test: (play) => play.type === 'deep' },
];
/** `look` cells overlap the others, so they are a second set of shares of the same plays. */
export const PROFILE_CELLS = Object.freeze({
  QB: [
    { id: 'short', label: 'Short pass', test: (play) => play.type === 'short' },
    { id: 'deep', label: 'Deep pass', test: (play) => play.type === 'deep' },
    { id: 'run', label: 'Run or scramble', test: (play) => !play.pass || play.type === 'scramble' },
    { id: 'gun', label: 'Shotgun', look: true, test: (play) => play.gun },
    { id: 'center', label: 'Under center', look: true, test: (play) => !play.gun },
    { id: 'pressure', label: 'Sacked or hit', look: true, test: (play) => play.type === 'sack' || (play.threw && play.hit) },
  ],
  RB: [
    { id: 'inside', label: 'Inside run', test: (play) => play.type === 'inside' },
    { id: 'edge', label: 'Edge run', test: (play) => play.type === 'edge' },
    { id: 'target', label: 'Target', test: (play) => play.threw },
  ],
  WR: TARGET_CELLS,
  TE: TARGET_CELLS,
});

function add(stats, key, value) {
  if (value) stats[key] = (stats[key] ?? 0) + value;
}

// Sleeper scores a reception by its length in these ranges.
const RECEPTION_RANGES = [[0, 4], [5, 9], [10, 19], [20, 29], [30, 39]];

/** One play's stats for the passer, runner, or target, in the scoring engine's weekly keys. */
export function playStats(play, role) {
  const stats = {};
  const big = (prefix, marks = [40]) => { for (const mark of marks) if (play.yards >= mark) add(stats, `${prefix}_${mark}p`, 1); };
  if (role === 'pass') {
    if (play.type === 'sack') { add(stats, 'pass_sack', 1); return stats; }
    add(stats, 'pass_att', 1);
    add(stats, play.complete ? 'pass_cmp' : 'pass_inc', 1);
    add(stats, 'pass_int', play.intercepted ? 1 : 0);
    add(stats, 'pass_int_td', play.returnedForTouchdown ? 1 : 0);
    if (play.complete) {
      add(stats, 'pass_yd', play.yards);
      add(stats, 'pass_fd', play.firstDown ? 1 : 0);
      big('pass_cmp');
    }
    if (play.touchdown) { add(stats, 'pass_td', 1); big('pass_td', [40, 50]); }
  } else if (role === 'target') {
    add(stats, 'rec_tgt', 1);
    if (play.complete) {
      add(stats, 'rec', 1);
      add(stats, 'rec_yd', play.yards);
      add(stats, 'rec_fd', play.firstDown ? 1 : 0);
      big('rec');
      const range = RECEPTION_RANGES.find(([, most]) => play.yards <= most);
      if (range) add(stats, `rec_${range[0]}_${range[1]}`, 1);
      if (play.touchdown) { add(stats, 'rec_td', 1); big('rec_td', [40, 50]); }
    }
  } else {
    add(stats, 'rush_att', 1);
    add(stats, 'rush_yd', play.yards);
    add(stats, 'rush_fd', play.firstDown ? 1 : 0);
    big('rush');
    if (play.touchdown) { add(stats, 'rush_td', 1); big('rush_td', [40, 50]); }
  }
  return stats;
}

const mergeStats = (into, stats) => { for (const [key, value] of Object.entries(stats)) add(into, key, value); };
const fieldZone = (play) => (play.toGo <= 5 ? 0 : play.toGo <= 10 ? 1 : play.toGo <= 20 ? 2 : play.toGo <= 50 ? 3 : 4);
const roundStats = (stats) => Object.fromEntries(Object.entries(stats).map(([key, value]) => [key, Math.round(value * 100) / 100]));

/**
 * The season's play insights from every classified game.
 *
 * `games` is `[{ id, plays, people }]`, where `people` maps a provider player
 * ID to `{ n, t, p }`. Cells carry summed stats, never points, so each league
 * scores them with its own settings.
 */
export function buildPlayInsights(games = []) {
  const plays = games.flatMap((game) => game.plays);
  const teams = {};
  const team = (abbr) => (teams[abbr] ??= { games: 0, offense: [], allowed: {} });
  const players = new Map();
  const usage = [];

  for (const game of games) {
    for (const abbr of new Set(game.plays.flatMap((play) => [play.offense, play.defense]))) team(abbr).games += 1;
    for (const play of game.plays) {
      team(play.offense).offense.push(play);
      for (const [role, id] of [['pass', play.type === 'scramble' ? null : play.pass ? play.passer : null], ['target', play.receiver], ['run', play.rusher]]) {
        const person = id == null ? null : game.people[id];
        const position = positionGroup(person?.p);
        if (!person || !PROFILE_POSITIONS.includes(position)) continue;
        // A position's profile covers the plays that define it: a receiver's
        // targets, a back's carries and targets, everything a quarterback does.
        if (role === 'pass' ? position !== 'QB' : role === 'run' ? !['QB', 'RB'].includes(position) : position === 'QB') continue;
        const stats = playStats(play, role);
        if (play.fumbler != null && String(play.fumbler) === String(id)) {
          add(stats, 'fum', 1);
          if (play.fumbleLost) add(stats, 'fum_lost', 1);
        }
        usage.push({ id, position, role, play, stats, game: game.id, person });
      }
    }
  }

  // Average stats for this kind of chance, from every player at the position.
  const chanceKey = ({ position, role, play }) => [position, role, role === 'target' ? play.type : '', fieldZone(play)].join('|');
  const chances = new Map();
  for (const use of usage) {
    if (use.role === 'pass') continue;
    const chance = chances.get(chanceKey(use)) ?? { n: 0, stats: {} };
    chance.n += 1;
    mergeStats(chance.stats, use.stats);
    chances.set(chanceKey(use), chance);
  }

  for (const use of usage) {
    const { id, position, play, stats } = use;
    const key = String(id);
    const player = players.get(key) ?? { id, games: new Set(), n: 0, cells: {}, expected: {} };
    players.set(key, player);
    Object.assign(player, { name: use.person.n, team: use.person.t, position });
    player.games.add(use.game);
    player.n += 1;
    const allowed = (team(play.defense).allowed[position] ??= {});
    for (const cell of PROFILE_CELLS[position]) {
      if (!cell.test(play)) continue;
      for (const owner of [player.cells, allowed]) {
        const target = (owner[cell.id] ??= { n: 0, stats: {} });
        target.n += 1;
        mergeStats(target.stats, stats);
      }
    }
    if (use.role !== 'pass') {
      const chance = chances.get(chanceKey(use));
      for (const [stat, total] of Object.entries(chance.stats)) add(player.expected, stat, total / chance.n);
    }
  }

  const ratings = {
    all: buildAdjustedRatings(plays),
    pass: buildAdjustedRatings(plays.filter((play) => play.pass)),
    run: buildAdjustedRatings(plays.filter((play) => !play.pass)),
  };
  return {
    games: games.length,
    league: buildPlayMix(plays),
    teams: Object.fromEntries(Object.entries(teams).map(([abbr, entry]) => [abbr, {
      games: entry.games,
      mix: buildPlayMix(entry.offense),
      allowed: entry.allowed,
      defense: Object.fromEntries(Object.entries(ratings).map(([kind, value]) => [kind, value.defense[abbr] ?? null])),
      offense: Object.fromEntries(Object.entries(ratings).map(([kind, value]) => [kind, value.offense[abbr] ?? null])),
    }])),
    players: [...players.values()].map((player) => ({
      ...player,
      games: player.games.size,
      expected: roundStats(player.expected),
    })),
  };
}

/** `{ id: { n, t, p } }` from a game's provider box rows. */
export function peopleFromBox(playerStats = []) {
  return Object.fromEntries(playerStats.filter((row) => row?.player?.id != null).map((row) => [row.player.id, {
    n: [row.player.first_name, row.player.last_name].filter(Boolean).join(' '),
    t: getTeamAbbr(row.team?.abbreviation),
    p: row.player.position_abbreviation ?? row.player.position ?? '',
  }]));
}
