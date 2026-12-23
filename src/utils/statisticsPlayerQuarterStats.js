import { canonicalTeam } from './nflPlays/fieldGeometry.js';
import { PLAY_ROLES, parseInterception } from './nflPlays/playNarrative.js';
import { withNamesakeEvidence } from './nflPlays/namesakes.js';
import { buildPlayerNameIndex, lookupPlayerByName } from './nflPlays/playerNameIndex.js';
import { attributePlayActors, collectPlayActors } from './playByPlay/attributePlayActors.js';
import { readPlayNarrative, resolveOffenseDefenseTeams } from './playByPlay/normalizePlay.js';
import { buildPlayStatDelta, getTackleShare, isWipedOut } from './playByPlay/playStatDelta.js';

const CATEGORY_IDS = Object.freeze([
  'passing',
  'rushing',
  'receiving',
  'defense',
  'kicking',
  'punting',
  'returns',
]);

const CATEGORY_COLUMN_COUNTS = Object.freeze({
  passing: 5,
  rushing: 5,
  receiving: 5,
  defense: 5,
  kicking: 4,
  punting: 4,
  returns: 4,
});

function firstString(...values) {
  return values.find((value) => typeof value === 'string' && value.trim())?.trim() ?? null;
}

function playerName(row) {
  return firstString(
    [row?.player?.first_name, row?.player?.last_name].filter(Boolean).join(' '),
    row?.player?.full_name,
    row?.player?.name,
  ) ?? 'Unknown player';
}

function playerTeam(row) {
  return firstString(
    row?.team?.abbreviation,
    row?.player?.team?.abbreviation,
    row?.team?.id,
    row?.player?.team,
    'NFL',
  )?.toUpperCase() ?? 'NFL';
}

function letters(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z]/g, '');
}

/**
 * Stable key shared by the normalized player rows and the play-derived split.
 * Provider player IDs win when present; the team/name fallback keeps fixtures
 * and older provider responses addressable without inventing an ID.
 */
export function getStatisticsPlayerKey(row) {
  const team = canonicalTeam(playerTeam(row));
  const playerId = row?.player?.id ?? row?.player?.player_id ?? row?.player_id ?? row?.playerId;
  const identity = playerId == null || playerId === '' ? letters(playerName(row)) : `id-${playerId}`;
  return `${team}:${identity}`;
}

function periodNumber(value) {
  if (value == null || value === '' || value === 'T') return null;
  if (String(value).toUpperCase() === 'OT') return 5;
  const period = Number(value);
  return Number.isInteger(period) && period > 0 ? period : null;
}

function periodLabel(period) {
  return period <= 4 ? `Q${period}` : period === 5 ? 'OT' : `OT${period - 4}`;
}

function buildPlayerIndex(players, plays) {
  return indexRosterRows(players.map((row) => ({
    key: getStatisticsPlayerKey(row),
    name: playerName(row),
    team: canonicalTeam(playerTeam(row)),
  })), plays);
}

// The shared name index (`nflPlays/playerNameIndex.js`), keyed by box-score
// row key. Matching itself is `playByPlay/attributePlayActors.js`, the same
// rule Fantasy Live credits starters with.
function indexRosterRows(rows, plays) {
  return withNamesakeEvidence(
    buildPlayerNameIndex(rows.map((row) => ({ id: row.key, name: row.name, team: row.team }))),
    {
      texts: plays.map((play) => play?.rawText ?? play?.description),
      teams: [...new Set(rows.map((row) => row.team))],
    },
  );
}

function matchName(index, name, team) {
  if (!name) return null;
  return lookupPlayerByName(index, name, { team: canonicalTeam(team) || null })?.id ?? null;
}

/**
 * Who ran the play and who defended it, canonical team ids. A play that
 * already carries its resolved sides (the Scores adapter's `offenseTeam` /
 * `defenseTeam`, which honour a provider `defense_team`) keeps them.
 */
function playSides(play, { homeTeam, awayTeam }) {
  if (play?.offenseTeam && play?.defenseTeam) {
    return { offenseTeam: canonicalTeam(play.offenseTeam), defenseTeam: canonicalTeam(play.defenseTeam) };
  }
  const { offenseTeam, defenseTeam } = resolveOffenseDefenseTeams(play, { homeTeam, awayTeam, normalizeTeam: canonicalTeam });
  return { offenseTeam: offenseTeam || null, defenseTeam: defenseTeam || null };
}

function getBucket(store, playerKey, category, period) {
  if (!store.has(playerKey)) store.set(playerKey, new Map());
  const categories = store.get(playerKey);
  if (!categories.has(category)) categories.set(category, new Map());
  const periods = categories.get(category);
  if (!periods.has(period)) periods.set(period, { events: 0 });
  return periods.get(period);
}

function addCounter(bucket, key, amount = 1) {
  bucket[key] = (bucket[key] ?? 0) + amount;
}

function addKnownSum(bucket, key, value) {
  const knownKey = `${key}Known`;
  if (bucket[knownKey] === false) return;
  if (value == null || !Number.isFinite(Number(value))) {
    bucket[knownKey] = false;
    return;
  }
  bucket[key] = (bucket[key] ?? 0) + Number(value);
}

function addKnownMax(bucket, key, value) {
  const knownKey = `${key}Known`;
  if (bucket[knownKey] === false) return;
  if (value == null || !Number.isFinite(Number(value))) {
    bucket[knownKey] = false;
    return;
  }
  bucket[key] = Math.max(bucket[key] ?? Number.NEGATIVE_INFINITY, Number(value));
}

function isInterception(play, narrative) {
  return /interception/.test(String(play?.typeSlug ?? '').toLowerCase()) || narrative.playKind === 'interception';
}

function isIncomplete(play, narrative) {
  return /incompletion|incomplete/.test(String(play?.typeSlug ?? '').toLowerCase()) || narrative.playKind === 'incompletion';
}

function isPass(play, narrative, actors) {
  const hasPasser = actors.some((actor) => actor.role === PLAY_ROLES.PASSER);
  if (!hasPasser || /sack/.test(String(play?.typeSlug ?? '').toLowerCase())) return false;
  return /pass/.test(String(play?.typeSlug ?? '').toLowerCase())
    || narrative.playKind === 'pass'
    || narrative.playKind === 'incompletion'
    || isInterception(play, narrative)
    || actors.some((actor) => actor.role === PLAY_ROLES.RECEIVER);
}

function isRush(play, narrative, actors) {
  const slug = String(play?.typeSlug ?? '').toLowerCase();
  return actors.some((actor) => actor.role === PLAY_ROLES.RUSHER)
    && (/rush|run/.test(slug) || narrative.playKind === 'rush');
}

function touchdown(play, narrative) {
  return /touchdown/.test(String(play?.typeSlug ?? '').toLowerCase()) || narrative.playKind === 'touchdown';
}

function playerActorMap(narrative, play, context, index) {
  // Statistics credits the narrative's own actors (plus a recovered passer on
  // an interception); it does not merge the gamebook's extra defensive credits
  // the way Fantasy Live does.
  const extraActors = [];
  if (!(narrative.actors ?? []).some((actor) => actor.role === PLAY_ROLES.PASSER)) {
    const interception = isInterception(play, narrative)
      ? parseInterception(play?.rawText || play?.description)
      : null;
    const passerName = interception?.passer || play?.inferredPasserName;
    if (passerName) extraActors.push({ role: PLAY_ROLES.PASSER, name: passerName, inferred: true });
  }
  const actors = collectPlayActors(play, {
    narrative: { ...narrative, confident: true },
    includeDefensiveActors: false,
    extraActors,
  });
  return attributePlayActors(play, index, {
    actors,
    ...playSides(play, context),
    normalizeTeam: canonicalTeam,
  })
    .filter(({ playerId }) => playerId)
    .map(({ actor, playerId }) => ({ ...actor, playerKey: playerId }));
}

const DEFENSIVE_SPLIT_ROLES = new Set([
  PLAY_ROLES.TACKLER,
  PLAY_ROLES.SACKER,
  PLAY_ROLES.PASS_DEFENDER,
  PLAY_ROLES.INTERCEPTER,
]);

/**
 * Each defender's credits on one play, keyed by box-score row key: the
 * narrative's defenders plus the gamebook's explicit credits
 * (`play.defensiveActors`), which carry the solo/assisted share and the pass
 * defenders the narrative leaves out. The credit itself is Fantasy Live's
 * (`buildPlayStatDelta`), so a solo tackle, a tackle for loss, a pass defended
 * and a shared half sack read the same in both places.
 */
function defensiveCredits(play, narrative, context, index) {
  const actors = collectPlayActors(play, { narrative, includeDefensiveActors: true })
    .filter((actor) => DEFENSIVE_SPLIT_ROLES.has(actor.role));
  if (!actors.length) return [];
  const byPlayer = new Map();
  attributePlayActors(play, index, { actors, ...playSides(play, context), normalizeTeam: canonicalTeam })
    .forEach(({ actor, playerId }) => {
      if (!playerId) return;
      const entry = byPlayer.get(playerId) ?? { playerKey: playerId, roles: [], share: null };
      if (!entry.roles.includes(actor.role)) entry.roles.push(actor.role);
      if (actor.role === PLAY_ROLES.TACKLER && actor.share && !entry.share) entry.share = actor.share;
      byPlayer.set(playerId, entry);
    });
  return [...byPlayer.values()].map((entry) => ({
    ...entry,
    delta: buildPlayStatDelta(play, 'defense', null, entry.roles, { tackleShare: entry.share }),
  }));
}

function calculatePasserRating(bucket) {
  const attempts = bucket.attempts;
  if (!attempts || bucket.yardsKnown === false) return null;
  const completions = bucket.completions ?? 0;
  const yards = bucket.yards ?? 0;
  const touchdownsCount = bucket.touchdowns ?? 0;
  const interceptions = bucket.interceptions ?? 0;
  const components = [
    ((completions / attempts) - 0.3) * 5,
    ((yards / attempts) - 3) * 0.25,
    (touchdownsCount / attempts) * 20,
    2.375 - ((interceptions / attempts) * 25),
  ].map((value) => Math.min(2.375, Math.max(0, value)));
  return components.reduce((total, value) => total + value, 0) / 6 * 100;
}

function displayedValue(value, digits = 0) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return digits ? Number(value).toFixed(digits) : String(Number.isInteger(Number(value)) ? Number(value) : Math.round(Number(value) * 10) / 10);
}

function bucketValue(bucket, key) {
  return bucket?.[`${key}Known`] === false ? null : bucket?.[key] ?? null;
}

function valuesFor(category, bucket) {
  if (!bucket) return Array.from({ length: CATEGORY_COLUMN_COUNTS[category] ?? 0 }, () => '—');
  switch (category) {
    case 'passing': {
      const attempts = bucket.attempts ?? null;
      const completions = bucket.completions ?? null;
      return [
        attempts == null || completions == null ? '—' : `${completions}/${attempts}`,
        displayedValue(bucketValue(bucket, 'yards')),
        displayedValue(bucket.touchdowns ?? null),
        displayedValue(bucket.interceptions ?? null),
        displayedValue(calculatePasserRating(bucket), 1),
      ];
    }
    case 'rushing': {
      const attempts = bucket.attempts ?? null;
      const yards = bucketValue(bucket, 'yards');
      return [
        displayedValue(attempts),
        displayedValue(yards),
        attempts && yards != null ? displayedValue(yards / attempts, 1) : '—',
        displayedValue(bucket.touchdowns ?? null),
        displayedValue(bucketValue(bucket, 'long')),
      ];
    }
    case 'receiving': {
      const receptions = bucket.receptions ?? null;
      const yards = bucketValue(bucket, 'yards');
      return [
        displayedValue(receptions),
        displayedValue(bucket.targets ?? null),
        displayedValue(yards),
        receptions && yards != null ? displayedValue(yards / receptions, 1) : '—',
        displayedValue(bucket.touchdowns ?? null),
      ];
    }
    case 'defense':
      return [
        displayedValue(bucket.totalTackles ?? null),
        displayedValue(bucket.soloTackles ?? null),
        displayedValue(bucket.sacks ?? null, 1),
        displayedValue(bucket.tacklesForLoss ?? null),
        displayedValue(bucket.passesDefended ?? null),
      ];
    case 'kicking':
      return [
        bucket.fieldGoalAttempts == null || bucket.fieldGoalsMade == null
          ? '—'
          : `${bucket.fieldGoalsMade}/${bucket.fieldGoalAttempts}`,
        displayedValue(bucketValue(bucket, 'long')),
        displayedValue(bucket.extraPointsMade ?? null),
        displayedValue(bucket.points ?? null),
      ];
    case 'punting': {
      const punts = bucket.punts ?? null;
      const yards = bucketValue(bucket, 'yards');
      return [
        displayedValue(punts),
        punts && yards != null ? displayedValue(yards / punts, 1) : '—',
        '—',
        displayedValue(bucketValue(bucket, 'long')),
      ];
    }
    case 'returns': {
      const returns = bucket.returns ?? null;
      const yards = bucketValue(bucket, 'yards');
      return [
        displayedValue(returns),
        displayedValue(yards),
        returns && yards != null ? displayedValue(yards / returns, 1) : '—',
        displayedValue(bucketValue(bucket, 'long')),
      ];
    }
    default:
      return [];
  }
}

function addPassingStats(store, actor, period, narrative, play, actors) {
  const bucket = getBucket(store, actor.playerKey, 'passing', period);
  bucket.events += 1;
  bucket.touchdowns ??= 0;
  bucket.interceptions ??= 0;
  addCounter(bucket, 'attempts');
  const interception = isInterception(play, narrative);
  const incomplete = isIncomplete(play, narrative);
  const slug = String(play?.typeSlug ?? '').toLowerCase();
  const complete = !interception && !incomplete
    && (actors.some((entry) => entry.role === PLAY_ROLES.RECEIVER) || /reception|passing-touchdown/.test(slug) || narrative.playKind === 'pass');
  if (complete) addCounter(bucket, 'completions');
  if (complete) addKnownSum(bucket, 'yards', narrative.yards);
  if (touchdown(play, narrative) && complete) addCounter(bucket, 'touchdowns');
  if (interception) addCounter(bucket, 'interceptions');
}

function addRushingStats(store, actor, period, narrative, play) {
  const bucket = getBucket(store, actor.playerKey, 'rushing', period);
  bucket.events += 1;
  addCounter(bucket, 'attempts');
  addKnownSum(bucket, 'yards', narrative.yards);
  addCounter(bucket, 'touchdowns', touchdown(play, narrative) ? 1 : 0);
  addKnownMax(bucket, 'long', narrative.yards == null ? null : Math.max(0, narrative.yards));
}

function addReceivingStats(store, actor, period, narrative, play, actors) {
  const bucket = getBucket(store, actor.playerKey, 'receiving', period);
  bucket.events += 1;
  bucket.receptions ??= 0;
  bucket.touchdowns ??= 0;
  addCounter(bucket, 'targets');
  const interception = isInterception(play, narrative);
  const incomplete = isIncomplete(play, narrative);
  const complete = !interception && !incomplete;
  if (complete && actors.some((entry) => entry.role === PLAY_ROLES.RECEIVER)) addCounter(bucket, 'receptions');
  if (complete) addKnownSum(bucket, 'yards', narrative.yards);
  if (complete && touchdown(play, narrative)) addCounter(bucket, 'touchdowns');
}

// One play's defensive credit for one player. A tackle counts once however
// many roles name the player (a sacker is also a tackler), including a
// special-teams coverage tackle, which the box score's tackle total carries.
function addDefenseStats(store, credit, period, play) {
  const bucket = getBucket(store, credit.playerKey, 'defense', period);
  const { delta, roles } = credit;
  bucket.events += 1;
  bucket.totalTackles ??= 0;
  bucket.soloTackles ??= 0;
  bucket.sacks ??= 0;
  bucket.tacklesForLoss ??= 0;
  bucket.passesDefended ??= 0;
  if (roles.includes(PLAY_ROLES.TACKLER) || roles.includes(PLAY_ROLES.SACKER)) {
    addCounter(bucket, 'totalTackles');
    if (getTackleShare(play, credit.share) === 'solo') addCounter(bucket, 'soloTackles');
  }
  addCounter(bucket, 'sacks', Number(delta.idp_sack) || 0);
  addCounter(bucket, 'tacklesForLoss', Number(delta.idp_tkl_loss) || 0);
  addCounter(bucket, 'passesDefended', Number(delta.idp_pd) || 0);
}

function addKickingStats(store, actor, period, narrative, play) {
  const bucket = getBucket(store, actor.playerKey, 'kicking', period);
  const slug = String(play?.typeSlug ?? '').toLowerCase();
  bucket.events += 1;
  bucket.points ??= 0;
  if (/field.?goal/.test(slug) || narrative.playKind === 'field-goal') {
    addCounter(bucket, 'fieldGoalAttempts');
    if (narrative.good === true) {
      addCounter(bucket, 'fieldGoalsMade');
      addCounter(bucket, 'points', 3);
      addKnownMax(bucket, 'long', narrative.distance);
    } else if (narrative.good === false) {
      addCounter(bucket, 'fieldGoalsMade', 0);
    }
    return;
  }
  if (narrative.patResult) {
    if (/^kick$/i.test(narrative.patResult)) {
      addCounter(bucket, 'extraPointsMade');
      addCounter(bucket, 'points');
    }
  }
}

function addPuntingStats(store, actor, period, narrative) {
  const bucket = getBucket(store, actor.playerKey, 'punting', period);
  bucket.events += 1;
  addCounter(bucket, 'punts');
  addKnownSum(bucket, 'yards', narrative.distance);
  addKnownMax(bucket, 'long', narrative.distance);
}

function addReturnStats(store, actor, period, narrative) {
  const bucket = getBucket(store, actor.playerKey, 'returns', period);
  bucket.events += 1;
  addCounter(bucket, 'returns');
  addKnownSum(bucket, 'yards', narrative.returnYards);
  addKnownMax(bucket, 'long', narrative.returnYards);
}

function statsForPeriods(categories, periods) {
  return Object.fromEntries([...categories.entries()].map(([category, periodBuckets]) => [
    category,
    {
      source: 'play-by-play',
      periods: periods.map((period) => ({
        label: periodLabel(period),
        values: valuesFor(category, periodBuckets.get(period)),
      })),
    },
  ]));
}

/**
 * Derive a player's quarter split from the normalized play feed.
 *
 * This intentionally returns only confident actor matches. The provider's
 * player endpoint remains authoritative for full-game totals; this helper is a
 * transparent play-by-play projection for the expandable detail row.
 */
export function buildPlayerQuarterStats({
  plays = [],
  players = [],
  homeTeam = null,
  awayTeam = null,
  quarterLabels = [],
} = {}) {
  const context = { homeTeam, awayTeam };
  const index = buildPlayerIndex(players, plays);
  const store = new Map();
  const periods = new Set(
    quarterLabels.map(periodNumber).filter(Boolean),
  );

  for (const play of plays) {
    const period = periodNumber(play?.period);
    if (!period) continue;
    periods.add(period);

    const narrative = readPlayNarrative(play);
    if (narrative.administrative || narrative.negated) continue;
    // The gamebook's defensive credits stand even when the play's own
    // grammar is not one the narrative reads confidently, unless a penalty
    // erased the play.
    const defenseCredits = isWipedOut(play) ? [] : defensiveCredits(play, narrative, context, index);
    for (const credit of defenseCredits) {
      if (credit.roles.some((role) => role !== PLAY_ROLES.INTERCEPTER)) addDefenseStats(store, credit, period, play);
    }
    const interception = isInterception(play, narrative)
      ? parseInterception(play?.rawText || play?.description)
      : null;
    if (!narrative.confident && !interception?.passer) continue;
    const actors = playerActorMap(narrative, play, context, index);
    if (!actors.length) continue;

    const pass = isPass(play, narrative, actors);
    const rush = isRush(play, narrative, actors);
    for (const actor of actors) {
      if (actor.role === PLAY_ROLES.PASSER && pass) addPassingStats(store, actor, period, narrative, play, actors);
      if (actor.role === PLAY_ROLES.RUSHER && rush) addRushingStats(store, actor, period, narrative, play);
      if (actor.role === PLAY_ROLES.RECEIVER && pass) addReceivingStats(store, actor, period, narrative, play, actors);
      if (actor.role === PLAY_ROLES.KICKER) addKickingStats(store, actor, period, narrative, play);
      if (actor.role === PLAY_ROLES.PUNTER) addPuntingStats(store, actor, period, narrative);
      if (actor.role === PLAY_ROLES.RETURNER) addReturnStats(store, actor, period, narrative);
    }
  }

  const orderedPeriods = [...periods].sort((left, right) => left - right);
  const byPlayer = Object.fromEntries([...store.entries()].map(([playerKey, categories]) => [
    playerKey,
    statsForPeriods(categories, orderedPeriods),
  ]));

  return { byPlayer, periods: orderedPeriods.map(periodLabel) };
}

/**
 * Every play with its actors matched to box-score rows, using the same name
 * matching as the quarter split so a play is credited the same way everywhere.
 *
 * `roster` is the already-normalized box score: `{ key, name, team }` per row,
 * where `key` is the row's own key. Plays the parser cannot read confidently
 * keep an empty actor list rather than a guess; consumers decide whether to
 * use them. `matchName` resolves names the narrative does not list as actors,
 * such as the flagged player in a penalty clause.
 */
export function attributePlays({ plays = [], roster = [], homeTeam = null, awayTeam = null } = {}) {
  const context = { homeTeam, awayTeam };
  const index = indexRosterRows(roster.map((row) => ({ ...row, team: canonicalTeam(row.team) })), plays);
  const entries = plays.map((play) => {
    const narrative = readPlayNarrative(play);
    const intercepted = isInterception(play, narrative);
    const pickParse = intercepted ? parseInterception(play?.rawText || play?.description) : null;
    const usable = (narrative.confident || Boolean(pickParse?.passer)) && !narrative.administrative;
    const actors = usable ? playerActorMap(narrative, play, context, index) : [];
    const { offenseTeam, defenseTeam } = playSides(play, context);
    return {
      play,
      narrative,
      actors,
      offenseTeam,
      defenseTeam,
      negated: Boolean(narrative.negated),
      administrative: Boolean(narrative.administrative),
      pass: actors.length > 0 && isPass(play, narrative, actors),
      rush: actors.length > 0 && isRush(play, narrative, actors),
      interception: intercepted,
      incomplete: isIncomplete(play, narrative),
      touchdown: touchdown(play, narrative),
    };
  });
  return {
    entries,
    // With a team, a name that does not resolve on that roster stays
    // unmatched; with none, it must be unique across the game.
    matchName: (name, team) => matchName(index, name, team),
  };
}

export const STATISTICS_PLAYER_QUARTER_CATEGORIES = CATEGORY_IDS;
