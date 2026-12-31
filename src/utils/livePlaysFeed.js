// livePlaysFeed.js — turns BALLDONTLIE play-by-play rows into Companion Live
// feed events with estimated fantasy impact. Estimation is per-play and
// approximate; the separate live closing point stays exact because it comes
// from the stats endpoint. Historical replay keeps event-time estimates rather
// than rewriting them with that later total. Field mapping is defensive: BDL
// play payload shapes have not been captured in this repo yet, so every read
// tolerates alternates.

import { getTeamAbbr, isFinalGame, normalizeName } from './liveScoringFeed.js';
import { authoritativeText, collectPlayNames, PLAY_ROLES, parseFumbleCredit, parseTackleShares, parseTurnoverChain } from './nflPlays/playNarrative.js';
import { possessionTextToPercent } from './nflPlays/fieldSpots.js';
import { isPuntAfterLooseSnap } from './nflPlays/fieldGeometry.js';
import { findNamesakes, groupBySurname, pickNamesake, withNamesakeEvidence } from './nflPlays/namesakes.js';
import { buildPlayerNameIndex, lookupPlayerByName } from './nflPlays/playerNameIndex.js';
import { enrichPlaySequenceContext } from './nflPlays/playSequenceContext.js';
import {
  isKickReturnPlay,
  normalizeCanonicalPlay,
  resolveOffenseDefenseTeams,
} from './playByPlay/normalizePlay.js';
import { attributePlayActors, collectPlayActors, getIndexedPlayerId } from './playByPlay/attributePlayActors.js';
import { getGameProgress } from './playByPlay/gameClock.js';
import { sortPlaysChronologically } from './playByPlay/playOrder.js';
import {
  PLAY_MATCH_STATS,
  TEAM_DEFENSE_COVERAGE,
  TEAM_DEFENSE_RETURN,
  TEAM_DEFENSE_TAKEAWAY,
  buildPlayStatDelta,
  estimatePlayPoints,
  getKickCoverageCredit,
  getPlayEventClassification,
  isSpecialTeamsPlay,
  isOffenseTakeawayPlay,
  isTeamDefenseScoringPlay,
  isWipedOut,
} from './playByPlay/playStatDelta.js';
import { calcPoints } from './scoringEngine.js';

// Statistics Scores and Fantasy Live share one provider-shape normalizer and
// one stat-attribution owner. Re-exported here because these are Fantasy Live's
// long-standing public surface (liveReconciliation.js and the Live tests import
// them from this module).
export {
  PLAY_MATCH_STATS,
  buildPlayStatDelta,
  buildTeamDefensePlayDelta,
  estimatePlayPoints,
  getPlayEventClassification,
} from './playByPlay/playStatDelta.js';

// Long enough for every normalized sentence (the longest in a 3-week sample
// was 248 characters, a flagged play); the clamp only guards an unexpected
// provider string.
const MAX_DESC_LENGTH = 280;

// normalizeName (which keeps generational suffixes) with the suffixes then
// dropped. Play text abbreviates "Kyle Pitts Sr." as "K.Pitts", so a kept
// suffix made the indexed short forms "k sr" / "ksr": every Jr./Sr./II starter
// went unmatched wherever the provider abbreviated them — every tackle, every
// sentence the narrative parser could not read.
function normalizeStarterName(value) {
  return normalizeName(value)
    .replace(/\b(?:jr|sr|ii|iii|iv|v)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
const GAME_DURATION_MS = 3 * 60 * 60 * 1000 + 10 * 60 * 1000;

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function addInferredPasserToInterception(sentence, passerName) {
  const possessive = `${passerName}${passerName.endsWith('s') ? "'" : "'s"}`;
  const returned = sentence.replace(
    /^(.+?) intercepted the pass and returned it\b/i,
    `${possessive} pass was intercepted by $1 and returned`,
  );
  if (returned !== sentence) return returned;
  const returns = sentence.replace(
    /^(.+?) returns an interception\b/i,
    `${possessive} pass is intercepted by $1, who returns it`,
  );
  return returns !== sentence ? returns : `${possessive} pass was intercepted. ${sentence}`;
}

/**
 * Fantasy Live's feed play, built on the shared canonical normalizer.
 *
 * Two Live-only presentation choices stay here rather than moving into the
 * shared module: a row with no description is dropped (the feed has nothing to
 * show for it), and the sentence is the narrative parser's when it is
 * confident, with an inferred passer folded in and a display clamp applied.
 */
function describePassFumble(raw) {
  const text = String(raw?.text ?? '');
  const short = String(raw?.short_text ?? '');
  const match = /^(.+?) Pass Complete for (-?\d+) Yds to (.+?) Fumble (.+?) (-?\d+) Yd Fumble Recovery\b/i.exec(short);
  const fumble = parseFumbleCredit(text);
  if (!match || !fumble?.fumbledBy || /\bpenalty\b/i.test(text)) return null;
  const [initial, surname] = fumble.fumbledBy.split('.');
  if (!initial || !surname) return null;
  const escaped = surname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const carrierMatch = new RegExp(`(?:^| )(${initial}[A-Za-z.'’\\-]* ${escaped}(?: (?:Jr\\.|Sr\\.|II|III|IV))?)$`, 'i').exec(match[3]);
  if (!carrierMatch) return null;
  const carrier = carrierMatch[1];
  const receiver = match[3].slice(0, carrierMatch.index).trim();
  if (!receiver) return null;
  const lateral = /\blateral to\b/i.test(text);
  if (!lateral && receiver !== carrier) return null;
  if (lateral) return `${match[1]} found ${receiver}, who lateraled to ${carrier}. ${carrier} fumbled; ${match[4]} recovered.`;
  return `${match[1]} found ${receiver}, who fumbled. ${match[4]} recovered.`;
}

export function normalizePlay(raw, gameId, { inferredPasserName = null, nameHints = null, playerNumbers = null } = {}) {
  const canonical = normalizeCanonicalPlay(raw, {
    gameId,
    inferredPasserName,
    nameHints,
    playerNumbers,
    normalizeTeam: getTeamAbbr,
  });
  if (!canonical) return null;
  const description = canonical.rawDescription;
  if (!description) return null;
  // `narrative` is non-null only when the parser was confident.
  const narrative = canonical.narrative;
  const parsedDescription = narrative?.sentence ? narrative.sentence : description;
  const displayDescription = inferredPasserName && narrative
    && !narrative.actors?.some((actor) => actor.role === PLAY_ROLES.PASSER)
    ? addInferredPasserToInterception(parsedDescription, inferredPasserName)
    : parsedDescription;
  return {
    id: canonical.id,
    gameId,
    period: canonical.period,
    clock: canonical.clock,
    // BALLDONTLIE names this type_slug / type_text ("pass-reception", "rush",
    // "passing-touchdown"); it has no play_type or type field. Reading the
    // wrong keys left this empty on every play, so pass detection fell back to
    // a regex that does not match the provider's phrasing ("pass short left
    // to") — and quarterbacks were attributed as rushers.
    type: firstString(raw.type_slug, raw.type_text, raw.type_abbreviation, raw.play_type, raw.type)
      ?.toLowerCase() ?? '',
    yards: canonical.yards ?? 0,
    scoring: canonical.scoringInferred,
    awayScore: canonical.awayScore,
    homeScore: canonical.homeScore,
    teamAbbr: getTeamAbbr(canonical.team),
    wallclock: canonical.wallclock,
    defenseTeamAbbr: getTeamAbbr(firstString(raw.defense_team?.abbreviation, raw.defense_team, raw.defensive_team)),
    inferredPasserName,
    description: displayDescription.length > MAX_DESC_LENGTH
      ? `${displayDescription.slice(0, MAX_DESC_LENGTH - 1)}…`
      : displayDescription,
    // Fantasy attribution follows the parser's explicit clauses. Rescanning
    // the display sentence alone can give the primary play type to a kicker
    // who is named only in a trailing extra-point result.
    narrative,
    defensiveActors: canonical.defensiveActors,
    turnoverOnDowns: canonical.turnoverOnDowns,
    // The provider row, kept intact. The feed only needs a sentence, but the
    // field visual reads structured geometry — down, distance, yards to the
    // end zone — that this normalisation deliberately flattens away.
    raw: canonical.raw,
  };
}

function getGameTeamAbbr(team) {
  return getTeamAbbr(team?.abbreviation ?? team?.id ?? team);
}

/**
 * Index of matchup starters by normalized name variants and team DST starters.
 *
 * Thin adapter over the shared buildPlayerNameIndex — see
 * `nflPlays/playerNameIndex.js` for the variant and ambiguity rules.
 *
 * `players` is the league-wide player map (id → player). With it, a teammate
 * the gamebook could write the same way as a starter is known, so his plays
 * can be kept off the starter (`nflPlays/namesakes.js`).
 */
export function buildStarterNameIndex(rows, { players = null } = {}) {
  const toEntry = ({ id, player }) => ({
    id,
    name: player.full_name || `${player.first_name ?? ''} ${player.last_name ?? ''}`,
    team: getTeamAbbr(player.team),
    position: String(player.position ?? '').toUpperCase(),
  });
  const entries = (rows ?? []).filter(({ player }) => player).map(toEntry);
  const others = players && Object.entries(players)
    .filter(([, player]) => player?.team && !isTeamDefensePosition(String(player.position ?? '').toUpperCase()))
    .map(([id, player]) => toEntry({ id, player }));

  // normalizeStarterName rather than the shared default: Fantasy Live matches
  // against play text normalized the same way (periods deleted, so "K.Pitts"
  // reads "kpitts"), which the shared normalizer would split differently.
  const { index, meta, teamDefenseIds } = buildPlayerNameIndex(entries, { normalize: normalizeStarterName });
  return {
    index,
    // normalizedName carries through: lookupPlayerByName reads it back off
    // each candidate record to tell a genuine same-team, same-initial
    // teammate apart from the actual named player when a full first name is
    // given (see its "fullFirstNameGiven" check).
    meta: new Map([...meta].map(([id, record]) => (
      [id, { id, name: record.name, team: record.team, position: record.position, normalizedName: record.normalizedName }]
    ))),
    teamDefenseIds,
    namesakes: others ? findNamesakes(entries, others) : null,
    sameSurname: others ? groupBySurname(entries, others) : null,
  };
}

const PASSER_POSITIONS = new Set(['QB']);

function getFantasyRoleForActor(actorRole, playerMeta, play, actor = null) {
  if (actorRole === PLAY_ROLES.PASSER) return 'passer';
  if (actorRole === PLAY_ROLES.RECEIVER) return 'receiver';
  if (actorRole === PLAY_ROLES.RUSHER) return 'rusher';
  if (actorRole === PLAY_ROLES.KICKER) return 'kicker';
  if (actorRole === PLAY_ROLES.PUNTER) return 'punter';
  if (actorRole === PLAY_ROLES.RETURNER) return 'returner';
  if (actorRole === PLAY_ROLES.TACKLER && /intercept/i.test(play?.raw?.text ?? '')
    && playerMeta?.team && playerMeta.team === play.offenseTeamAbbr) return 'defense';
  // After a turnover the offense defends: a tight end who strips the
  // interception returner, or tackles the recovery, earns the IDP credit
  // Sleeper gives it (week 3 of 2026: J.Johnson, M.Alie-Cox; week 5:
  // J.Chase). The parser places such actors on the offense's side.
  if (actor?.side === 'offense' && [PLAY_ROLES.TACKLER, PLAY_ROLES.FORCER, PLAY_ROLES.RECOVERER].includes(actorRole)
    && playerMeta?.team && playerMeta.team === play.offenseTeamAbbr) return 'defense';
  // A tackler on the offense's roster away from a kick is chasing the ball
  // back after the defense took it (`getActorExpectedTeam` only sends a
  // tackler there for a pick or a lost fumble's return). Sleeper credits that
  // tackle at any position: weeks 1–10 of 2026, R.Stanley (BAL at IND),
  // A.Thomas (DAL at NYG), J.Thuney (TB at CHI), each one tackle.
  // A kick filed under a fumble slug is a special-teams play
  // (`isKickFiledUnderFumble`), so its sides are no longer swapped here.
  if (actorRole === PLAY_ROLES.TACKLER && !isSpecialTeamsPlay(play)
    && playerMeta?.team && playerMeta.team === play.offenseTeamAbbr) return 'defense';
  // A return man on the field for a fake punt makes the stop from any position
  // (W4 C.Heyward, W9 T.Martin, W11 M.Washington, W16 L.Larison).
  if (actorRole === PLAY_ROLES.TACKLER && /^\s*\((?:Punt|Field Goal) formation\)/i.test(authoritativeText(play?.raw?.text ?? ''))
    && playerMeta?.team && playerMeta.team === play.defenseTeamAbbr) return 'defense';
  // On a kick, coverage and return-team players at any position earn
  // special-teams credit (a running back's coverage tackle is `st_tkl_solo`).
  if (isSpecialTeamsPlay(play) && [PLAY_ROLES.TACKLER, PLAY_ROLES.FORCER, PLAY_ROLES.RECOVERER].includes(actorRole)) {
    return 'defense';
  }
  if ([
    PLAY_ROLES.SACKER,
    PLAY_ROLES.INTERCEPTER,
    PLAY_ROLES.FORCER,
    PLAY_ROLES.RECOVERER,
    PLAY_ROLES.TACKLER,
    PLAY_ROLES.PASS_DEFENDER,
    PLAY_ROLES.QB_HITTER,
    PLAY_ROLES.SAFETY,
    PLAY_ROLES.KICK_BLOCKER,
  ].includes(actorRole)) {
    return isDefensivePosition(playerMeta?.position) ? 'defense' : null;
  }
  if (actorRole === PLAY_ROLES.FUMBLER) {
    const type = String(play?.type ?? '');
    return PASSER_POSITIONS.has(playerMeta?.position) && type.includes('pass') ? 'passer' : 'rusher';
  }
  return null;
}

// Which roster a named actor must belong to, the surname fallback, and the
// defensive-actor merge are shared with Statistics Scores — see
// `playByPlay/attributePlayActors.js`. Everything below is Fantasy's layer:
// starter roles, team-defense credits, and the fumble/lateral credit passes.
function matchNarrativeActors(play, nameIndex) {
  const actors = collectPlayActors(play, {
    narrative: play?.narrative,
    defensiveActors: play?.defensiveActors,
    normalize: normalizeStarterName,
  });
  if (!actors.length) return null;

  const matches = new Map();
  const teamDefenseMatches = nameIndex.teamDefenseIds?.get?.(play.defenseTeamAbbr);
  // A kick's team-defense credits are special teams, settled below by side.
  if (teamDefenseMatches && !isSpecialTeamsPlay(play) && isTeamDefenseScoringPlay(play)) {
    teamDefenseMatches.forEach((playerId) => matches.set(playerId, {
      playerId,
      role: 'team_defense',
      textPos: -1,
      detail: null,
    }));
  }
  // The offense's own team defense, when it took the ball back after a
  // turnover on the same snap (an interception returned and fumbled to it).
  if (!isSpecialTeamsPlay(play) && isOffenseTakeawayPlay(play)) {
    nameIndex.teamDefenseIds?.get?.(play.offenseTeamAbbr)?.forEach((playerId) => {
      if (!matches.has(playerId)) matches.set(playerId, { playerId, role: 'team_defense', textPos: -1, detail: TEAM_DEFENSE_TAKEAWAY });
    });
  }

  if (play.inferredPasserName) {
    const record = lookupPlayerByName(nameIndex, play.inferredPasserName, {
      team: play.offenseTeamAbbr,
      normalize: normalizeStarterName,
    });
    const playerId = getIndexedPlayerId(nameIndex, record);
    if (playerId) {
      matches.set(playerId, {
        playerId,
        role: 'passer',
        textPos: -0.5,
        detail: null,
      });
    }
  }

  const kickReturn = isKickReturnPlay(play);
  const attributed = attributePlayActors(play, nameIndex, {
    actors,
    normalize: normalizeStarterName,
    normalizeTeam: getTeamAbbr,
    surnameFallback: true,
  });

  // Special teams for team defenses, in Sleeper's keys: the receiving side's
  // return yards (and the score when the returner took it in), and the kicking
  // side's coverage tackle, forced fumble, and recovery.
  // A blocked kick is the defense's play and is scored on the general path.
  if (kickReturn && isSpecialTeamsPlay(play) && play?.narrative?.confident) {
    const returnYards = Number(play.narrative.returnYards);
    const returned = Number.isFinite(returnYards) && returnYards !== 0;
    if (returned || /(?:kickoff|punt)-return-touchdown/.test(String(play.type ?? ''))) {
      nameIndex.teamDefenseIds?.get?.(play.defenseTeamAbbr)?.forEach((playerId) => {
        const existing = matches.get(playerId);
        if (existing) existing.detail = TEAM_DEFENSE_RETURN;
        else matches.set(playerId, { playerId, role: 'team_defense', textPos: -1, detail: TEAM_DEFENSE_RETURN });
      });
    }
    if (getKickCoverageCredit(play)) {
      nameIndex.teamDefenseIds?.get?.(play.offenseTeamAbbr)?.forEach((playerId) => {
        if (!matches.has(playerId)) matches.set(playerId, { playerId, role: 'team_defense', textPos: -1, detail: TEAM_DEFENSE_COVERAGE });
      });
    }
  }

  // Solo or assisted, from the gamebook's tackle group (`parseTackleShares`).
  // A narrative actor carries no share; its defensive-actor twin does.
  const shareOf = (actor) => {
    if (actor.role !== PLAY_ROLES.TACKLER) return null;
    if (actor.share) return actor.share;
    const name = normalizeStarterName(actor.name);
    return (play?.defensiveActors ?? []).find((candidate) => (
      candidate.role === PLAY_ROLES.TACKLER && candidate.share && normalizeStarterName(candidate.name) === name
    ))?.share ?? null;
  };
  attributed.forEach(({ actor, textPos, record, playerId }) => {
    if (!playerId) return;
    // Falling on your own side's fumble is no recovery in Sleeper's lines.
    if (actor.role === PLAY_ROLES.RECOVERER && actor.ownRecovery) return;
    const role = getFantasyRoleForActor(actor.role, record, play, actor);
    if (!role) return;
    const existing = matches.get(playerId);
    if (existing) {
      // A passer who caught their own pass (batted back at the line) keeps
      // the pass and earns the catch too, as Sleeper's line reads: one
      // match, priced as both (`credit.selfCatch` in `buildPlayStatDelta`).
      if (role === 'receiver' && existing.role === 'passer') existing.selfCatch = true;
      if (role === 'defense' && !existing.tackleShare && shareOf(actor)) existing.tackleShare = shareOf(actor);
      // An earlier match may carry no defensive roles at all: the inferred
      // passer of a pick who then makes the tackle on the return.
      if (role === 'defense' && existing.attributionRoles && !existing.attributionRoles.includes(actor.role)) {
        existing.attributionRoles.push(actor.role);
      }
      // A kicker or punter who brings down the returner of their own kick
      // keeps the kick and earns the special-teams tackle.
      if (['kicker', 'punter'].includes(existing.role) && isSpecialTeamsPlay(play)) {
        if (actor.role === PLAY_ROLES.TACKLER) existing.specialTeamsTackle = true;
        // And the forced fumble (W10 JAX at TEN: J.Slye).
        if (actor.role === PLAY_ROLES.FORCER) existing.specialTeamsForce = true;
      }
      return;
    }
    matches.set(playerId, {
      playerId,
      role,
      textPos,
      detail: actor.detail ?? null,
      attributionRoles: role === 'defense' ? [actor.role] : [],
      ...(role === 'defense' && shareOf(actor) ? { tackleShare: shareOf(actor) } : {}),
    });
  });

  // A successful two-point try in the same row: its passer, receiver, or
  // rusher is credited for the try, on top of any part in the touchdown.
  const conversion = play?.narrative?.conversion;
  if (conversion?.good === true) {
    conversion.actors.forEach((actor, index) => {
      const record = lookupPlayerByName(nameIndex, actor.name, {
        team: play.offenseTeamAbbr,
        normalize: normalizeStarterName,
      });
      const playerId = getIndexedPlayerId(nameIndex, record);
      const role = playerId ? getFantasyRoleForActor(actor.role, record, play) : null;
      if (!role) return;
      const existing = matches.get(playerId);
      // A passer who caught their own try is credited both sides of it; the
      // second actor must not replace the first (or flip `only`).
      if (existing?.conversion) {
        if (role === 'receiver' && existing.conversion.role === 'passer') existing.conversion.selfCatch = true;
      } else if (existing) existing.conversion = { role, only: false };
      else {
        matches.set(playerId, {
          playerId,
          role,
          textPos: actors.length + index,
          detail: null,
          attributionRoles: [],
          conversion: { role, only: true },
        });
      }
    });
  }

  return [...matches.values()].sort((left, right) => left.textPos - right.textPos);
}

// Who fumbled, and whether the other side came up with it. A fumble is charged
// to that player's own involvement in the play (the sack, the run, the catch,
// the return) rather than inferred from the word "fumble" in the sentence.
// An abbreviated fumbler ("B.Robinson") can name two rostered teammates. The
// fumbler is one of this snap's own actors, so an ambiguous name settles on
// the single already-matched player it fits.
function lookupFumbler(nameIndex, name, team, matches) {
  const options = { team, normalize: normalizeStarterName };
  const record = lookupPlayerByName(nameIndex, name, options);
  if (record || !matches.length) return record;
  const matched = new Set(matches.map((match) => match.playerId));
  const index = new Map();
  nameIndex.index.forEach((owners, key) => {
    const kept = owners.filter((id) => matched.has(id));
    if (kept.length) index.set(key, kept);
  });
  return lookupPlayerByName({ ...nameIndex, index, namesakes: null }, name, options);
}

function withFumbleCredit(matches, play, nameIndex) {
  // A snap with two fumbles names each fumbler in the narrative; the gamebook
  // reader below only finds the first.
  const listed = play?.narrative?.fumbles;
  if (Array.isArray(listed) && listed.length) {
    let next = matches;
    listed.forEach((entry, index) => {
      // An interception returner or a defender who recovered and fumbled
      // again is on the defense's roster.
      const record = lookupFumbler(nameIndex, entry.fumbler, entry.side === 'defense' ? play.defenseTeamAbbr : play.offenseTeamAbbr, matches);
      const playerId = getIndexedPlayerId(nameIndex, record);
      if (!playerId) return;
      const credit = { lost: Boolean(entry.lost) };
      if (next.some((match) => match.playerId === playerId)) {
        next = next.map((match) => (match.playerId === playerId ? { ...match, fumble: credit } : match));
      } else {
        // Fumbling is this player's only part in the snap.
        next = [...next, { playerId, role: 'rusher', textPos: 100 + index, detail: null, attributionRoles: [], lateral: { onlyFumble: true }, fumble: credit }];
      }
    });
    return next;
  }
  // A muffed punt is the returner's fumble in Sleeper's lines, whoever fell
  // on it: weeks 2–6 of 2026, S.Moore, P.Washington, C.Dike, J.Cowing (own
  // recoveries) and D.Davis, J.Cowing (the kicking team's, also `fum_lost`).
  // A muffed kickoff the returner kept is not (X.Smith, J.Wright, K.Wetjen,
  // B.Covey, K.Mitchell, R.Ali: no `fum`), and the narrative reads muffs on
  // punts only.
  if (play?.narrative?.fumble?.muff) {
    const lost = /\bMUFFS catch[^.]*\bRECOVERED by\b/.test(authoritativeText(play?.raw?.text ?? ''));
    return matches.map((match) => (match.role === 'returner' && !match.fumble ? { ...match, fumble: { lost } } : match));
  }
  const fumble = parseFumbleCredit(play?.raw?.text ?? play?.description);
  if (!fumble?.fumbledBy) return matches;
  // The snapper or punter who lost the ball before the punt got away: Sleeper
  // charges `fum` and nothing else (W9 and W12 of 2026: B.Mann, M.Araiza; W16: N.Moore).
  if (isPuntAfterLooseSnap({ rawText: play?.raw?.text ?? play?.description })) {
    const playerId = getIndexedPlayerId(nameIndex, lookupPlayerByName(nameIndex, fumble.fumbledBy, { team: play.offenseTeamAbbr, normalize: normalizeStarterName }));
    if (!playerId) return matches;
    return [...matches.filter((match) => match.playerId !== playerId), {
      playerId, role: 'rusher', textPos: 100, detail: null, attributionRoles: [], lateral: { onlyFumble: true }, fumble: { lost: false },
    }];
  }
  const record = lookupFumbler(nameIndex, fumble.fumbledBy, isKickReturnPlay(play) ? play.defenseTeamAbbr : play.offenseTeamAbbr, matches);
  const playerId = getIndexedPlayerId(nameIndex, record);
  return matches.map((match) => (
    match.playerId === playerId && ['passer', 'rusher', 'receiver', 'returner'].includes(match.role)
      ? { ...match, fumble: { lost: Boolean(fumble.recoveredByTeam && record.team && fumble.recoveredByTeam !== record.team) } }
      : match
  ));
}

// A lineman who fumbles the snap ("T.McKee Aborted. J.Majors FUMBLES …",
// "C.Humphrey to KC 16 for -4 yards. FUMBLES, recovered by KC-P.Mahomes …")
// is charged the fumble and nothing else: Sleeper gives every such lineman in
// weeks 1–10 of 2026 `fum` and no carry or catch (J.Slaughter, G.Barton,
// C.Humphrey, E.Jenkins, L.Wattenberg, J.Majors, C.Beebe, J.Wilson and more).
const LINEMAN_POSITIONS = new Set(['OL', 'C', 'G', 'T', 'OT', 'OG', 'LS']);
// The player who fell on the loose snap and ran with it is credited the
// snap's net gain, and nothing for a loss: Sleeper's lines in weeks 1–10 of
// 2026 have C.Williams +17 (W2), D.Maye +1 (W8) and J.Taylor +4 (W3), and 0
// for A.Rodgers (-6), T.Huntley (-3), C.Wentz (-22), J.Daniels (-11) and
// D.Jones (-1).
const SNAP_RUN = /(?:\brecovers|\brecovered by [A-Z]{2,3}-\S+) at [^.]*\.\s*[A-Z][A-Za-z'’-]*\.[A-Za-z.'’-]+ (?:to|pushed ob at|ran ob at) /;
function withSnapFumbleCredit(matches, play, nameIndex) {
  const snap = play?.narrative?.fumble?.snap ? play.narrative.fumble : null;
  const runner = snap?.recoverer && SNAP_RUN.test(authoritativeText(play?.raw?.text ?? ''))
    ? getIndexedPlayerId(nameIndex, lookupPlayerByName(nameIndex, snap.recoverer, { team: play.offenseTeamAbbr, normalize: normalizeStarterName }))
    : null;
  return matches.map((match) => {
    if (match.fumble && !match.lateral && ['rusher', 'receiver'].includes(match.role)
      && LINEMAN_POSITIONS.has(String(nameIndex?.meta?.get?.(match.playerId)?.position ?? '').toUpperCase())) {
      return { ...match, lateral: { onlyFumble: true } };
    }
    return runner && match.playerId === runner && match.role === 'rusher' ? { ...match, snapRun: true } : match;
  });
}

// After an interception or a lost fumble the offense chases the ball: any of
// its players can make the stop or knock the ball loose, and Sleeper credits
// them at every position (W13 BUF at NE: J.Allen tackles after his own pick;
// W12 ATL at MIN: K.Hinton, a guard, after a strip-sack; W14 PIT at JAX:
// T.Lawrence tackles C.Heyward and forces the fumble). A player with another
// part in the snap (the passer, the receiver) keeps it and earns the tackle on
// top. Only the return's own clauses count, never the tackle or the force
// that came before the ball changed hands.
function withReturnDefense(matches, play, nameIndex) {
  if (!play.offenseTeamAbbr || isWipedOut(play)) return matches;
  const text = authoritativeText(play?.raw?.text ?? '');
  const { tacklers, forcers } = readReturnDefense(text, play);
  if (!tacklers.length && !forcers.length) return matches;
  const playerIdOf = (name) => getIndexedPlayerId(nameIndex, lookupPlayerByName(nameIndex, name, {
    team: play.offenseTeamAbbr, normalize: normalizeStarterName,
  }));
  let next = matches;
  const credit = (name, role, share) => {
    const playerId = playerIdOf(name);
    if (!playerId) return;
    const existing = next.find((match) => match.playerId === playerId);
    if (!existing) {
      next = [...next, {
        playerId, role: 'defense', textPos: 200, detail: null, attributionRoles: [role], ...(share ? { tackleShare: share } : {}),
      }];
    } else if (existing.role === 'defense') {
      if (existing.attributionRoles?.includes(role)) return;
      next = next.map((match) => (match === existing
        ? { ...match, attributionRoles: [...(match.attributionRoles ?? []), role], ...(share && !match.tackleShare ? { tackleShare: share } : {}) }
        : match));
    } else {
      next = next.map((match) => (match === existing
        ? { ...match, ...(role === PLAY_ROLES.TACKLER ? { returnTackle: true, ...(share ? { tackleShare: share } : {}) } : { returnForce: true }) }
        : match));
    }
  };
  tacklers.forEach(({ name, share }) => credit(name, PLAY_ROLES.TACKLER, share));
  forcers.forEach((name) => credit(name, PLAY_ROLES.FORCER, null));
  return next;
}

function readReturnDefense(text, play) {
  const none = { tacklers: [], forcers: [] };
  if (isSpecialTeamsPlay(play) || /blocked/.test(String(play.type ?? '')) || /\bBLOCKED\b/.test(text)) return none;
  const chain = parseTurnoverChain(text);
  if (chain?.kick) return none;
  if (chain?.complete) {
    return {
      tacklers: chain.events.filter((event) => event.tacklerSide === 'offense').flatMap((event) => event.tackleShares),
      forcers: chain.events.filter((event) => event.type === 'fumble' && event.forcerSide === 'offense').flatMap((event) => event.forcedBy),
    };
  }
  // A clause the chain does not know: the recovery return's own tackle group.
  const fumble = parseFumbleCredit(text);
  const recoveryAt = text.search(/\bRECOVERED by\b/);
  if (!fumble?.recoveredByTeam || fumble.recoveredByTeam === play.offenseTeamAbbr || recoveryAt < 0) return none;
  return { tacklers: parseTackleShares(text.slice(recoveryAt)), forcers: [] };
}

// A completed pass followed by laterals has one reception, but each carrier
// receives their own share of receiving yards. The provider's net play yards
// includes a fumble lost behind the last carrier's spot; use the remainder for
// that carrier instead of assigning the entire snap to every named receiver.
function withPassLateralCredit(matches, play, nameIndex) {
  // The version that stands: replay can take the lateral away and leave the
  // catch (W14 IND at PHI, A.Richardson to L.Treadwell).
  const text = authoritativeText(play?.raw?.text ?? '');
  if (!/\blateral to\b/i.test(text)) return matches;
  if (!/\bpass\b/i.test(text.slice(0, text.search(/\blateral to\b/i)))) return matches;
  // The lateral credit below owns every receiving line, the catcher's
  // included; a passer who caught their own pass must not earn it twice.
  matches = matches.map((match) => {
    if (!match.selfCatch) return match;
    const copy = { ...match };
    delete copy.selfCatch;
    return copy;
  });
  // A spaced surname ("A.St. Brown") is one name; the pass used to skip it
  // and read the lateral as the catch (W4 DET at CAR: St. Brown's catch went
  // to J.Gibbs).
  const name = "[A-Z][A-Za-z.'’-]*\\.[A-Za-z.'’-]+(?: [A-Z][A-Za-z'’-]+)?";
  // "to D.Montgomery pushed ob at DAL 6 for 19 yards": a carrier run out of
  // bounds is written with the spot after "pushed ob at" / "ran ob at".
  const spot = '(?:to|(?:pushed|ran) ob at) (?:[A-Z]{2,3} -?\\d+|50)';
  const pass = new RegExp(`\\bpass\\b.*?\\bto (${name})\\s+${spot} for (-?\\d+) yards?`).exec(text);
  // A carrier who scores has no spot: "Lateral to D.Samuel for 80 yards, TOUCHDOWN"
  // (W3 ARI at SF; Sleeper: Samuel rec_yd 80, rec_td 1).
  const laterals = [...text.matchAll(new RegExp(`\\b[Ll]ateral to (${name})(?:\\s+${spot})? for (-?\\d+) yards?`, 'g'))];
  let total = play?.raw?.stat_yardage;
  const fumble = parseFumbleCredit(text);
  if (fumble?.recoveredByTeam && fumble.recoveredByTeam !== play.offenseTeamAbbr && laterals.length) {
    // On this provider shape stat_yardage is the defender's return, not the
    // pass. Measure the lost ball from the final carrier's spot to recovery.
    const end = /\b(?:to|ob at) ([A-Z]{2,3} -?\d+) for -?\d+ yards?/i.exec(laterals.at(-1)[0])?.[1];
    const recovery = /RECOVERED by [A-Z]{2,3}-[^ ]+ at ([A-Z]{2,3} -?\d+)/i.exec(text)?.[1];
    const from = possessionTextToPercent(end, { homeTeam: play.defenseTeamAbbr });
    const to = possessionTextToPercent(recovery, { homeTeam: play.defenseTeamAbbr });
    total = from == null || to == null ? null : Number(pass?.[2] ?? 0) + laterals.reduce((sum, part) => sum + Number(part[2]), 0) + to - from;
  }
  // Do not invent per-player credits for a partial or penalty-adjusted record.
  if (!pass || !laterals.length || laterals.length !== (text.match(/\blateral to\b/gi) ?? []).length
    || total == null || !Number.isFinite(Number(total)) || /\bpenalty\b/i.test(text)) {
    const safe = matches.filter((match) => !['receiver', 'rusher'].includes(match.role));
    const fumbler = parseFumbleCredit(text)?.fumbledBy;
    const record = fumbler && lookupPlayerByName(nameIndex, fumbler, { team: play.offenseTeamAbbr, normalize: normalizeStarterName });
    const playerId = getIndexedPlayerId(nameIndex, record);
    if (playerId) safe.push({ playerId, role: 'receiver', textPos: 0, detail: null, attributionRoles: [], lateral: { onlyFumble: true } });
    return safe;
  }
  const carriers = [pass, ...laterals].map((part) => ({ name: part[1], yards: Number(part[2]) }));
  carriers[carriers.length - 1].yards = Number(total) - carriers.slice(0, -1).reduce((sum, carrier) => sum + carrier.yards, 0);
  const offensive = new Map();
  carriers.forEach((carrier, index) => {
    // The catcher is also the narrative's receiver, named in full from the
    // compact text: "A.St. Brown" alone is ambiguous with DET's Aamaris Brown.
    const fullName = index === 0 ? play?.narrative?.actors?.find((actor) => actor.role === PLAY_ROLES.RECEIVER)?.name : null;
    const record = lookupPlayerByName(nameIndex, carrier.name, { team: play.offenseTeamAbbr, normalize: normalizeStarterName })
      ?? (fullName ? lookupPlayerByName(nameIndex, fullName, { team: play.offenseTeamAbbr, normalize: normalizeStarterName }) : null);
    const playerId = getIndexedPlayerId(nameIndex, record);
    if (!playerId) return;
    const existing = offensive.get(playerId) ?? { playerId, role: 'receiver', textPos: index, detail: null, attributionRoles: [], lateral: { yards: 0, reception: false, finalCarrier: false, turnover: Boolean(fumble?.recoveredByTeam && fumble.recoveredByTeam !== play.offenseTeamAbbr) } };
    existing.lateral.yards += carrier.yards;
    existing.lateral.reception ||= index === 0;
    existing.lateral.finalCarrier ||= index === carriers.length - 1;
    offensive.set(playerId, existing);
  });
  return [...matches.filter((match) => !['receiver', 'rusher'].includes(match.role)).map((match) => (
    match.role === 'passer' ? { ...match, lateral: { passingYards: Number(total), turnover: Boolean(fumble?.recoveredByTeam && fumble.recoveredByTeam !== play.offenseTeamAbbr) } } : match
  )), ...offensive.values()];
}

/**
 * Returns [{ playerId, role }] for starters involved in the play.
 * Roles: passer | receiver | rusher | returner | kicker | defense | team_defense.
 */
export function matchPlayToStarters(play, nameIndex) {
  const narrativeMatches = matchNarrativeActors(play, nameIndex);
  if (play?.narrative?.confident && narrativeMatches) return withSnapFumbleCredit(withReturnDefense(withFumbleCredit(withPassLateralCredit(narrativeMatches, play, nameIndex), play, nameIndex), play, nameIndex), play, nameIndex);

  const { index, meta, teamDefenseIds } = nameIndex;
  // A touchdown row can carry its two-point try. That try's players are not
  // part of the touchdown, so the scan stops where the try begins.
  // Injury notes name a player who took no part in the play ("** Injury
  // Update: CIN-A.Mims has returned to the game." credited a lineman with
  // T.Higgins' catch: W2 CIN at HOU).
  const scanned = String(play.description ?? '').split(/two.?point conversion attempt/i)[0]
    .replace(/\*\*\s*Injury Update:.*?(?=\s*(?:\*\*|PENALTY on|Penalty on|$))/gi, ' ')
    .replace(/\b[A-Z]{2,3}-[A-Z][A-Za-z.'’-]*(?: [A-Z][A-Za-z.'’-]+)? was injured during the play\./g, ' ')
    // So does a flag's summary in compact text ("Kingsley Suamataia 10 Yd
    // Pnlty Kenneth Walker III 3 Yd Rush": W2 IND at KC, no rush for the
    // lineman in Sleeper's line).
    .replace(/(?:[A-Z][A-Za-z.'’-]*\s){1,3}\d+ Yd Pnlty\b/g, ' ')
    // The snapper and holder of a kick are not part of the play ("Center-
    // J.Weeks, Holder-C.Waitman" made both rushers on a blocked field goal:
    // W2 MIN at CHI, W4 DEN at SF; Sleeper credits neither).
    .replace(/\b(?:Center|Holder)-[A-Z][A-Za-z.'’-]*/g, ' ');
  const normalizedDesc = ` ${normalizeStarterName(scanned)} `;
  const type = play.type;
  // Gamebook passes read "pass short right to ..." / "pass deep left to ...",
  // and a catch-and-fumble row is typed as the fumble, not the pass.
  const isPass = type.includes('pass') || /\bpass (?:complete|incomplete|to|short|deep)\b/i.test(play.description);
  const isKick = type.includes('field') || type.includes('extra') || /field goal|extra point|\bPAT\b/i.test(play.description);
  const isReturnPlay = type.includes('punt') || type.includes('kickoff')
    || /punt|kickoff|return(?:ed)? for|fair catch by/i.test(play.description);
  const matches = new Map(); // playerId -> position in text

  (narrativeMatches ?? []).forEach((match) => matches.set(match.playerId, match));

  const teamDefenseMatches = teamDefenseIds?.get?.(play.defenseTeamAbbr);
  if (teamDefenseMatches && isTeamDefenseScoringPlay(play)) {
    teamDefenseMatches.forEach((playerId) => {
      if (!matches.has(playerId)) matches.set(playerId, -1);
    });
  }
  if (!isSpecialTeamsPlay(play) && isOffenseTakeawayPlay(play)) {
    teamDefenseIds?.get?.(play.offenseTeamAbbr)?.forEach((playerId) => {
      if (!matches.has(playerId)) matches.set(playerId, { playerId, role: 'team_defense', textPos: -1, detail: TEAM_DEFENSE_TAKEAWAY, attributionRoles: [] });
    });
  }

  index.forEach((owners, variant) => {
    const at = normalizedDesc.indexOf(` ${variant} `);
    if (at < 0) return;
    const eligible = owners.filter((playerId) => {
      const playerMeta = meta.get(playerId);
      // Every non-defensive fallback candidate is checked against the team its
      // eventual role implies: non-kicking returners belong to the resolved
      // defense, and every other eligible fallback role belongs to the offense.
      const expectedTeam = getExpectedCandidateTeam(play, playerMeta, isReturnPlay);
      // This branch only runs when the narrative parser could not identify
      // actors. A defensive starter mentioned in a mixed pass/fumble sentence
      // is not, by itself, evidence that they made the recovery or tackle.
      // Those credits require the parser's explicit defensive actor; otherwise
      // leave the play unattributed instead of manufacturing an IDP event.
      if (isDefensivePosition(playerMeta?.position)) return false;
      // A rostered player's team is positive attribution evidence, not a hint.
      // When the provider row lacks enough game context to resolve the team
      // implied by the candidate's role, fail closed. This prevents a same-name
      // defender from another game from surviving an ambiguous fallback scan.
      return !playerMeta?.team || playerMeta.team === expectedTeam;
    });
    // "brobinson" names one of the teammates who share it, not each of them.
    const short = /^([a-z]) ?(.+)$/.exec(variant);
    const named = short && eligible.every((playerId) => {
      const tokens = String(meta.get(playerId)?.normalizedName ?? '').split(' ');
      return tokens.length > 1 && [`${tokens[0][0]} ${tokens.at(-1)}`, `${tokens[0][0]}${tokens.at(-1)}`].includes(variant);
    });
    const credited = named && eligible.length
      ? [pickNamesake(nameIndex, eligible.map((playerId) => meta.get(playerId)), `${short[1]}.${short[2]}`)?.id].filter((id) => id != null)
      : eligible;
    credited.forEach((playerId) => {
      const existing = matches.get(playerId);
      if (existing == null || (typeof existing === 'number' && at < existing)) matches.set(playerId, at);
    });
  });

  const isSack = /sack/i.test(play.description);
  const isBlockedKick = /blocked/.test(String(type).toLowerCase());

  return withSnapFumbleCredit(withReturnDefense(withFumbleCredit(withPassLateralCredit([...matches.entries()]
    .sort((left, right) => {
      const leftPos = typeof left[1] === 'number' ? left[1] : left[1].textPos;
      const rightPos = typeof right[1] === 'number' ? right[1] : right[1].textPos;
      return leftPos - rightPos;
    })
    .map(([playerId, match]) => {
      if (typeof match === 'object') return match;
      const textPos = match;
      const playerMeta = meta.get(playerId) ?? {};
      let role = 'rusher';
      if (isKick && playerMeta.position === 'K') role = 'kicker';
      else if (isTeamDefensePosition(playerMeta.position)) role = 'team_defense';
      else if (isDefensivePosition(playerMeta.position)) role = 'defense';
      else if (isReturnPlay && ['K', 'P'].includes(playerMeta.position)) role = 'punter';
      else if (isReturnPlay && !['K', 'P'].includes(playerMeta.position)) role = 'returner';
      else if (isPass) role = PASSER_POSITIONS.has(playerMeta.position) ? 'passer' : 'receiver';
      else if (isSack && PASSER_POSITIONS.has(playerMeta.position)) role = 'passer';
      // Nobody on the kicking side ran, caught or threw on a blocked kick; a
      // name in its return is a tackler or forcer the narrative did not read
      // (W4 DEN at SF: L.Farrell and C.McKivitz were credited 54-yard runs).
      if (isBlockedKick && ['rusher', 'receiver', 'passer'].includes(role)) return null;
      return { playerId, role, textPos, detail: null, attributionRoles: [] };
    }).filter(Boolean), play, nameIndex), play, nameIndex), play, nameIndex), play, nameIndex);
}

function isTeamDefensePosition(position) {
  return ['DEF', 'DST', 'D/ST'].includes(position);
}

function isDefensivePosition(position) {
  return isTeamDefensePosition(position) || ['DL', 'DE', 'DT', 'LB', 'ILB', 'OLB', 'DB', 'CB', 'S', 'SS', 'FS'].includes(position);
}

/**
 * The team a name-match candidate must belong to, given the play and the
 * candidate's own position — used to reject a same-name player on the wrong
 * roster before a role is even assigned.
 *
 * On a punt or kickoff, BDL's `team` names the RECEIVING side — whoever ends
 * up with the ball — so the resolved offense is the kicking team and the
 * resolved defense is the returning team (see `resolveOffenseDefenseTeams`).
 * The returner is therefore checked against the defense and the kicker/punter
 * against the offense. Everything else (passer, rusher, receiver, kicker,
 * punter) is checked against the resolved offense. Defensive positions never
 * reach this fallback at all — `matchPlayToStarters` skips them, so kick
 * coverage tacklers are routed by `getActorExpectedTeam` instead.
 */
function getExpectedCandidateTeam(play, playerMeta, isReturnPlay) {
  const position = playerMeta?.position;
  if (isReturnPlay && !['K', 'P'].includes(position)) return play.defenseTeamAbbr ?? null;
  return play.offenseTeamAbbr ?? play.teamAbbr ?? null;
}

function buildPlayGlance(play, game) {
  const away = getTeamAbbr(game?.visitor_team);
  const home = getTeamAbbr(game?.home_team);
  const awayScore = play.awayScore ?? game?.visitor_team_score;
  const homeScore = play.homeScore ?? game?.home_team_score;
  const hasScore = Number.isFinite(Number(awayScore)) && Number.isFinite(Number(homeScore)) && (away || home);
  const clock = [play.period ? `Q${play.period}` : null, play.clock].filter(Boolean).join(' ') || null;
  if (!hasScore && !clock) return null;
  return {
    score: hasScore ? `${away} ${awayScore} · ${home} ${homeScore}` : `${away} @ ${home}`,
    clock: clock ?? '',
    live: false,
  };
}

/**
 * How far into its own game a play happened, 0..1.
 *
 * This is the pace chart's x-axis. Wallclock is the wrong axis for a fantasy
 * slate: a 1pm game and a 4pm game are at completely different points of their
 * own stories at the same moment, and pace is about how far through a game a
 * team is, not what time it is. Overtime clamps to 1 rather than running past
 * the right edge, and a play with no clock sits mid-quarter, the honest guess.
 * The arithmetic is `playByPlay/gameClock.js`.
 */
export function getPlayProgress(play) {
  return getGameProgress(play?.period, play?.clock, {
    strict: false,
    missingClockSecondsLeft: 450,
    overtime: 'clamp',
  });
}

function getGameKickoffMs(game) {
  const kickoff = Date.parse(game?.date ?? '');
  return Number.isFinite(kickoff) ? kickoff : null;
}

// The per-game order (`sortPlaysChronologically`) is game-local. Feed
// ordering needs a key shared across games, though: without a wallclock, yesterday's completed Q4 otherwise sorts
// above today's live Q2. Kickoff plus the play's own progress preserves the
// real slate order without changing the per-game progress used by scoring.
function getPlayTimelineOrder(play, game, fallbackGameIndex = 0, fallbackStart = 0) {
  if (play?.wallclock != null && Number.isFinite(Number(play.wallclock))) {
    return Number(play.wallclock);
  }
  const kickoff = getGameKickoffMs(game);
  const base = kickoff ?? fallbackStart + fallbackGameIndex * GAME_DURATION_MS;
  const progress = getPlayProgress(play);
  return base + (Number.isFinite(Number(progress)) ? Number(progress) : 0) * GAME_DURATION_MS;
}

function compareDescending(left, right) {
  return right - left;
}

function firstFiniteEventValue(event, keys) {
  for (const key of keys) {
    if (event?.[key] == null || event?.[key] === '') continue;
    const value = Number(event?.[key]);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

/** Newest first on the shared chart/feed axis. */
export function compareLiveFeedEvents(left, right) {
  const leftProgress = left?.progress == null || left?.progress === ''
    ? Number.NaN
    : Number(left.progress);
  const rightProgress = right?.progress == null || right?.progress === ''
    ? Number.NaN
    : Number(right.progress);
  if (Number.isFinite(leftProgress) && Number.isFinite(rightProgress)
    && leftProgress !== rightProgress) {
    return compareDescending(leftProgress, rightProgress);
  }
  if (Number.isFinite(leftProgress) !== Number.isFinite(rightProgress)) {
    return Number.isFinite(rightProgress) ? 1 : -1;
  }

  const leftTime = firstFiniteEventValue(left, ['timelineAt', 'at']);
  const rightTime = firstFiniteEventValue(right, ['timelineAt', 'at']);
  if (leftTime != null && rightTime != null && leftTime !== rightTime) {
    return compareDescending(leftTime, rightTime);
  }
  if ((leftTime != null) !== (rightTime != null)) return rightTime != null ? 1 : -1;

  const leftOrder = Number(left?.order);
  const rightOrder = Number(right?.order);
  if (Number.isFinite(leftOrder) && Number.isFinite(rightOrder) && leftOrder !== rightOrder) {
    return compareDescending(leftOrder, rightOrder);
  }
  if (Number.isFinite(leftOrder) !== Number.isFinite(rightOrder)) {
    return Number.isFinite(rightOrder) ? 1 : -1;
  }
  return String(right?.id ?? '').localeCompare(String(left?.id ?? ''), undefined, { numeric: true });
}

export function sortLiveFeedEvents(events = []) {
  return [...events].sort(compareLiveFeedEvents);
}

function compareUnmappedFeedEvents(left, right) {
  const leftTime = firstFiniteEventValue(left, ['timelineAt']);
  const rightTime = firstFiniteEventValue(right, ['timelineAt']);
  if (leftTime != null && rightTime != null && leftTime !== rightTime) {
    return compareDescending(leftTime, rightTime);
  }
  if ((leftTime != null) !== (rightTime != null)) return rightTime != null ? 1 : -1;

  const leftOrder = Number(left?.order);
  const rightOrder = Number(right?.order);
  if (Number.isFinite(leftOrder) && Number.isFinite(rightOrder) && leftOrder !== rightOrder) {
    return compareDescending(leftOrder, rightOrder);
  }
  if (Number.isFinite(leftOrder) !== Number.isFinite(rightOrder)) {
    return Number.isFinite(rightOrder) ? 1 : -1;
  }

  const leftAt = firstFiniteEventValue(left, ['at']);
  const rightAt = firstFiniteEventValue(right, ['at']);
  if (leftAt != null && rightAt != null && leftAt !== rightAt) return compareDescending(leftAt, rightAt);
  return String(right?.id ?? '').localeCompare(String(left?.id ?? ''), undefined, { numeric: true });
}

/** Same reading, from a rendered glance clock such as `Q3 7:12`. */
export function parseGlanceProgress(clock) {
  const match = /Q(\d)(?:\s+(\d{1,2}):(\d{2}))?/i.exec(String(clock ?? ''));
  if (!match) return null;
  return getPlayProgress({
    period: Number(match[1]),
    clock: match[2] ? `${match[2]}:${match[3]}` : null,
  });
}

/**
 * Builds feed events from raw plays for the matchup's starters.
 * `positionsById`: Map playerId -> position. `gamesById`: Map gameId -> BDL game.
 */
// Single-game threshold bonuses. A stat line reports them as flags, so the play
// that carries a player across the line earns the bonus (and a play that drops
// them back under, a negative run say, gives it back). Without this the bonus
// only reached the feed as a residual on whichever play happened to be last.
const MILESTONE_BONUSES = [
  ['bonus_pass_yd_300', (s) => s.pass_yd, 300],
  ['bonus_pass_yd_400', (s) => s.pass_yd, 400],
  ['bonus_pass_cmp_25', (s) => s.pass_cmp, 25],
  ['bonus_rush_yd_100', (s) => s.rush_yd, 100],
  ['bonus_rush_yd_200', (s) => s.rush_yd, 200],
  ['bonus_rush_att_20', (s) => s.rush_att, 20],
  ['bonus_rec_yd_100', (s) => s.rec_yd, 100],
  ['bonus_rec_yd_200', (s) => s.rec_yd, 200],
  ['bonus_rush_rec_yd_100', (s) => s.rush_yd + s.rec_yd, 100],
  ['bonus_rush_rec_yd_200', (s) => s.rush_yd + s.rec_yd, 200],
  ['bonus_sack_2p', (s) => s.idp_sack, 2],
  ['bonus_tkl_10p', (s) => s.idp_tkl, 10],
  ['idp_pass_def_3p', (s) => s.idp_pd, 3],
];
const MILESTONE_STATS = ['pass_yd', 'pass_cmp', 'rush_yd', 'rush_att', 'rec_yd', 'idp_sack', 'idp_tkl', 'idp_pd'];

function crossedMilestones(before, after) {
  const crossed = {};
  MILESTONE_BONUSES.forEach(([key, read, threshold]) => {
    const change = Number(read(after) >= threshold) - Number(read(before) >= threshold);
    if (change) crossed[key] = change;
  });
  return crossed;
}

/**
 * The sentence for one credited player. A touchdown row also carries the extra
 * point, and the kicker credited from it must not be shown the scorer's run or
 * catch.
 */
export function describePlayForRole(play, role, playerName = null) {
  const extraPoint = play?.narrative?.extraPoint;
  if (role === 'kicker' && extraPoint?.sentence) return extraPoint.sentence;
  if (role === 'defense' && playerName && /intercept/i.test(play?.raw?.text ?? '')
    && play?.defensiveActors?.some((actor) => actor.role === PLAY_ROLES.TACKLER)) {
    return `${play?.description ?? ''} ${playerName} made the tackle.`;
  }
  return describeLivePassFumble(play) ?? play?.description ?? '';
}

// The shared narrative owns a pass-fumble it could read, so the feed, the
// shared Matchups row, and Statistics all say the same sentence. The Live-only
// wording remains for the lateral chains the narrative leaves unparsed.
function describeLivePassFumble(play) {
  return play?.narrative?.fumble ? null : describePassFumble(play?.raw);
}

// `appearanceOf(playerId)` is what the week's official stats show the player
// did (`readAppearance`); in a final game it tells namesakes apart
// (`nflPlays/namesakes.js`).
export function buildPlayEvents(playsByGame, starterIndex, scoringSettings, positionsById, gamesById, { playerNumbers = null, appearanceOf = null } = {}) {
  const events = [];
  const milestoneTotals = new Map();
  const gameIds = Object.keys(playsByGame ?? {}).sort((leftId, rightId) => {
    const left = gamesById?.get?.(String(leftId));
    const right = gamesById?.get?.(String(rightId));
    const leftKickoff = getGameKickoffMs(left);
    const rightKickoff = getGameKickoffMs(right);
    if (leftKickoff != null && rightKickoff != null && leftKickoff !== rightKickoff) {
      return leftKickoff - rightKickoff;
    }
    if (leftKickoff != null) return -1;
    if (rightKickoff != null) return 1;
    return String(leftId).localeCompare(String(rightId), undefined, { numeric: true });
  });
  const knownKickoffs = gameIds
    .map((gameId) => getGameKickoffMs(gamesById?.get?.(String(gameId))))
    .filter((kickoff) => kickoff != null);
  const fallbackStart = knownKickoffs.length ? Math.min(...knownKickoffs) : 0;
  const gameIndexById = new Map(gameIds.map((gameId, index) => [String(gameId), index]));

  gameIds.forEach((gameId) => {
    const rawPlays = playsByGame?.[gameId];
    const game = gamesById?.get?.(String(gameId)) ?? null;
    const fallbackGameIndex = gameIndexById.get(String(gameId)) ?? 0;
    const context = {
      awayTeam: getGameTeamAbbr(game?.visitor_team ?? game?.away),
      homeTeam: getGameTeamAbbr(game?.home_team ?? game?.home),
    };
    // Full names the game's compact texts spell out, for sentences built from
    // the abbreviated official description (an interception's thrower).
    const nameHints = collectPlayNames(rawPlays ?? []);
    const nameIndex = withNamesakeEvidence(starterIndex, {
      texts: (rawPlays ?? []).map((raw) => raw?.text),
      teams: [context.awayTeam, context.homeTeam],
      appearanceOf: isFinalGame(game) ? appearanceOf : null,
    });
    const normalized = (rawPlays ?? [])
      .map((raw, rawIndex) => {
        const play = normalizePlay(raw, gameId, { nameHints, playerNumbers });
        if (!play || raw.id != null || raw.sequence != null) return play;
        // Some provider snapshots omit both id and sequence. A description is
        // not an identity: repeated short plays must not collapse into one
        // shared row when the snapshot is reconciled or grouped later.
        return { ...play, id: `${gameId}-${rawIndex}-${play.id}` };
      })
      .filter(Boolean);
    // One chronological order shared with Statistics Scores and the season
    // dashboards (`playByPlay/playOrder.js`): game clock, then wallclock, then
    // arrival order. The old key compared wallclock epochs against a
    // period/clock number, so a row missing its wallclock sorted ahead of
    // every row that had one — and milestone bonuses fired on the wrong play.
    const ordered = sortPlaysChronologically(normalized);
    const contextual = enrichPlaySequenceContext(ordered, context).map((play) => (
      play.inferredPasserName
        ? {
            ...normalizePlay(play.raw, gameId, { inferredPasserName: play.inferredPasserName, nameHints, playerNumbers }),
            id: play.id,
          }
        : play
    ));
    contextual.forEach((play) => {
      if (!play) return;
      // One shared rule for who ran the snap — see
      // `playByPlay/normalizePlay.js`. It is wider than Fantasy Live's old
      // interception/opponent-fumble test: kickoffs, punts, missed or blocked
      // field goals, and turnovers on downs now flip too, matching Statistics
      // Scores' drive grouping and field graphics.
      let { offenseTeam, defenseTeam } = resolveOffenseDefenseTeams(play, {
        homeTeam: context.homeTeam,
        awayTeam: context.awayTeam,
        normalizeTeam: getTeamAbbr,
      });
      // Some pass-lateral fumbles retain a pass slug even though `team` is
      // the recovery side. A uniquely matched fumbler supplies the missing
      // offense, without guessing from the side of the field.
      if (/\blateral to\b/i.test(authoritativeText(play.raw?.text ?? ''))) {
        const fumble = parseFumbleCredit(play.raw?.text);
        const player = fumble?.fumbledBy && lookupPlayerByName(nameIndex, fumble.fumbledBy, { normalize: normalizeStarterName });
        if (player?.team && fumble.recoveredByTeam && player.team !== fumble.recoveredByTeam
          && [context.homeTeam, context.awayTeam].includes(player.team)
          && [context.homeTeam, context.awayTeam].includes(fumble.recoveredByTeam)) {
          offenseTeam = player.team;
          defenseTeam = fumble.recoveredByTeam;
        }
      }
      play.defenseTeamAbbr = defenseTeam;
      play.offenseTeamAbbr = offenseTeam;
      matchPlayToStarters(play, nameIndex).forEach(({ playerId, role, detail, attributionRoles, conversion, fumble, lateral, returnForce, returnTackle, selfCatch, snapRun, specialTeamsForce, specialTeamsTackle, tackleShare }) => {
        const position = positionsById.get(playerId) ?? 'FLEX';
        const credit = { conversion, fumble, lateral, returnForce, returnTackle, selfCatch, snapRun, specialTeamsForce, specialTeamsTackle, tackleShare };
        const statDelta = buildPlayStatDelta(play, role, detail, attributionRoles, credit);
        // An offensive player can make a real tackle after an interception.
        // Price this explicit defensive action without opening IDP scoring for
        // every offensive player's unrelated provider stat line.
        // A kick's special-teams credits are priced at the player's own
        // position, so an offensive player's `st_ff` counts and their `idp_ff`
        // stays IDP-only.
        const scoringPosition = role === 'defense' && !isDefensivePosition(position) && !isSpecialTeamsPlay(play) ? null : position;
        let pts = estimatePlayPoints(play, role, scoringPosition, scoringSettings, detail, attributionRoles, credit);
        // Running game totals, kept even for plays worth nothing on their own
        // (a no-gain carry still counts toward 20 carries).
        const totalsKey = `${gameId}:${playerId}`;
        const before = milestoneTotals.get(totalsKey)
          ?? Object.fromEntries(MILESTONE_STATS.map((key) => [key, 0]));
        const after = { ...before };
        MILESTONE_STATS.forEach((key) => { after[key] += Number(statDelta[key]) || 0; });
        milestoneTotals.set(totalsKey, after);
        Object.entries(crossedMilestones(before, after)).forEach(([key, change]) => {
          const bonus = calcPoints({ [key]: 1 }, scoringSettings, position);
          if (!bonus) return;
          statDelta[key] = change;
          pts = Math.round((pts + change * bonus) * 100) / 100;
        });
        if (!Number.isFinite(pts) || pts === 0) return; // only fantasy-relevant involvements
        const classification = getPlayEventClassification(play, role, position, statDelta);
        events.push({
          id: `play-${play.id}-${playerId}`,
          // One NFL snap can credit several rostered players (for example the
          // quarterback and receiver on a passing touchdown). Keep the raw
          // play identifier so the presentation layer can make that one
          // shared fantasy moment without conflating unrelated plays.
          sharedPlayId: String(play.id),
          playerId,
          position,
          role,
          offPositionDefense: role === 'defense' && !isDefensivePosition(position),
          returnTackle: Boolean(returnTackle),
          returnForce: Boolean(returnForce),
          tackleShare: tackleShare ?? null,
          ...classification,
          desc: `${describePlayForRole(play, role, nameIndex.meta.get(playerId)?.name)}${returnTackle || returnForce ? ` ${nameIndex.meta.get(playerId)?.name} ${[returnTackle && 'made the tackle', returnForce && 'forced a fumble'].filter(Boolean).join(' and ')}.` : ''}`,
          pts,
          stats: statDelta,
          at: play.wallclock ?? Date.now(),
          // Unlike `at`, this stays null when a backfilled play has no real
          // timestamp. Replay must not mistake build time for event time.
          timelineAt: play.wallclock,
          progress: getPlayProgress(play),
          // `order` is shared across games. The per-game game clock remains in
          // `progress`; using the local quarter/clock number here made a
          // completed earlier game outrank a live later game.
          order: getPlayTimelineOrder(play, game, fallbackGameIndex, fallbackStart),
          gameId,
          source: 'play',
          estimated: true,
          glance: buildPlayGlance(play, game),
          play,
          // Game metadata is fetched separately from the provider's play row
          // and is not guaranteed to be embedded at raw.game. Carry the
          // resolved record so provider-backed feed rows can always build the
          // field replay when their play geometry is present.
          playGame: game,
        });
      });
    });
  });
  return events.sort((left, right) => right.order - left.order);
}

/**
 * Merges play events (approximate, full history) with live stat-delta events
 * (exact, session-only). A delta covered by a recent matching play absorbs the
 * play's description/glance and the play event is dropped; otherwise both
 * streams interleave newest-first.
 */
export function mergePlayEvents(playEvents, deltaEvents, { coverageWindowMs = 120000, ptsTolerance = 1.5 } = {}) {
  const consumedPlayIds = new Set();
  const enrichedDeltas = (deltaEvents ?? []).map((event) => {
    const candidates = (playEvents ?? [])
      .filter((play) => {
        if (consumedPlayIds.has(play.id)) return false;
        if (play.playerId !== event.playerId || play.kind !== event.kind) return false;
        const sameGame = play.gameId != null && event.gameId != null
          && String(play.gameId) === String(event.gameId);
        if (play.gameId != null && event.gameId != null && !sameGame) return false;
        const closeInTime = Math.abs((play.at ?? 0) - (event.at ?? 0)) <= coverageWindowMs;
        const closeInProgress = Number.isFinite(Number(play.progress))
          && Number.isFinite(Number(event.progress))
          && Math.abs(Number(play.progress) - Number(event.progress)) <= 0.05;
        const sameStats = statLinesMatch(play.stats, event.stats);
        const closeEnough = closeInTime || closeInProgress;
        // A replay snapshot can be emitted before its provider play hydrates.
        // When the stat line identifies the same single play, allow the wider
        // replay interval to enrich the existing row, but keep a game and time
        // boundary so two identical catches cannot merge arbitrarily.
        const replayHydrationWindow = sameStats && sameGame
          && Math.abs((play.at ?? 0) - (event.at ?? 0)) <= coverageWindowMs * 5;
        return (Math.abs((play.pts ?? 0) - (event.pts ?? 0)) <= ptsTolerance && closeEnough)
          || (sameStats && (closeEnough || replayHydrationWindow));
      })
      .sort((left, right) => Math.abs((left.at ?? 0) - (event.at ?? 0)) - Math.abs((right.at ?? 0) - (event.at ?? 0)));
    const match = candidates[0] ?? null;
    if (!match) return event;
    consumedPlayIds.add(match.id);
    return {
      ...event,
      desc: match.desc,
      glance: match.glance ?? event.glance,
      mechanism: event.mechanism ?? match.mechanism ?? null,
      // The play knows its game clock; the stat delta only knows "just now".
      progress: match.progress ?? event.progress ?? null,
      gameId: event.gameId ?? match.gameId ?? null,
      // A stats-delta timestamp means "the poll arrived", not necessarily
      // when the matched play happened. Prefer the provider play's time for
      // hydrated rows; unmatched deltas keep their poll time.
      timelineAt: event.source === 'stats-delta'
        ? match.timelineAt ?? event.timelineAt ?? event.at ?? null
        : event.timelineAt ?? match.timelineAt ?? event.at ?? null,
      order: event.source === 'stats-delta'
        ? match.order ?? event.order ?? null
        : event.order ?? match.order ?? null,
      play: event.play ?? match.play ?? null,
      playGame: event.playGame ?? match.playGame ?? null,
      sharedPlayId: event.sharedPlayId ?? match.sharedPlayId ?? null,
      source: 'play+delta',
    };
  });

  const remainingPlays = (playEvents ?? []).filter((play) => !consumedPlayIds.has(play.id));
  // Prefer a real play timestamp, then the shared kickoff/game-time order, and
  // only use the polling timestamp for unmatched stat-delta rows.
  return [...enrichedDeltas, ...remainingPlays]
    .sort(compareUnmappedFeedEvents);
}

export function statLinesMatch(left, right) {
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  const sharedKeys = [...PLAY_MATCH_STATS].filter((key) => (
    Math.abs(Number(left[key]) || 0) > 0
    && Math.abs(Number(right[key]) || 0) > 0
  ));
  return sharedKeys.length > 0 && sharedKeys.every((key) => (
    Math.abs((Number(left[key]) || 0) - (Number(right[key]) || 0)) < 0.001
  ));
}

const SHARED_KIND_PRIORITY = ['td', 'to', 'fg', 'xp'];

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function describeSharedPlay(primary, contributors) {
  const description = contributors.find((contributor) => / made the tackle\.$/.test(contributor.desc ?? ''))?.desc
    ?? describeLivePassFumble(primary.play) ?? primary.play?.description ?? primary.desc;
  const extraPoint = primary.play?.narrative?.extraPoint;
  if (!extraPoint || !contributors.some((contributor) => contributor.role === 'kicker')) return description;
  return `${description} ${extraPoint.kicker} ${extraPoint.good ? 'made' : 'missed'} the extra point.`.replace(/\.\.+/g, '.');
}

/**
 * Collapses contributors from the same NFL snap only when they belong to the
 * same fantasy side. Opposing managers can each benefit from a shared snap
 * (such as a receiver's catch and an opponent's defensive score); those must
 * remain distinct feed and chart events so each side keeps its own movement.
 */
export function groupSharedPlayEvents(events = [], sideKeyOf) {
  const groups = new Map();

  events.forEach((event, index) => {
    const sharedPlayId = event?.sharedPlayId;
    const sideKey = sideKeyOf?.(event) ?? null;
    if (!sharedPlayId || !sideKey) {
      groups.set(`event:${event?.id ?? index}`, { events: [event], index, sideKey: null });
      return;
    }
    const key = `play:${event.gameId ?? 'unknown'}:${sharedPlayId}:side:${sideKey}`;
    const group = groups.get(key);
    if (group) group.events.push(event);
    else groups.set(key, { events: [event], index, sideKey });
  });

  return [...groups.values()]
    .sort((left, right) => left.index - right.index)
    .map((group) => {
      const [primary, ...rest] = group.events;
      if (!rest.length && !group.sideKey) return primary;
      const contributors = group.events.map((event) => ({
        playerId: event.playerId,
        pts: event.pts,
        stats: event.stats,
        position: event.position,
        role: event.role,
        offPositionDefense: event.offPositionDefense,
        returnTackle: event.returnTackle,
        returnForce: event.returnForce,
        tackleShare: event.tackleShare,
        desc: event.desc,
        kind: event.kind,
        mechanism: event.mechanism,
        estimated: event.estimated,
        source: event.source,
        // Reconciled rows arrive with the displayed total in `pts` and the
        // play's own score moved to `rawPts`. The scoring-math expansion reads
        // both per contributor, so dropping them here made every expansion
        // score against the displayed total and hid the adjustment line.
        // Undefined when absent, leaving demo and preseason rows unchanged.
        rawPts: event.rawPts,
        adjustment: event.adjustment,
        adjustmentParts: event.adjustmentParts,
        displayPts: event.displayPts,
        status: event.status,
        confirmedBy: event.confirmedBy,
      }));
      if (!rest.length) {
        return {
          ...primary,
          // Use the shared-snap identity even before every same-side contributor
          // has arrived. The row therefore keeps its selection/chart identity
          // when a later replay snapshot adds the receiver to the quarterback's
          // already-visible play (or vice versa).
          id: `shared-${primary.sharedPlayId}-${group.sideKey}`,
          contributorIds: [primary.playerId],
          contributors,
        };
      }
      const sum = (read) => round2(group.events.reduce((total, event) => total + (Number(read(event)) || 0), 0));
      const reconciled = group.events.some((event) => event.rawPts !== undefined);
      return {
        ...primary,
        id: `shared-${primary.sharedPlayId}-${group.sideKey}`,
        // The snap's own sentence. A kicker credited from a touchdown row
        // carries an extra-point sentence of their own (describePlayForRole),
        // so a primary kicker must not stand in for the whole play.
        desc: describeSharedPlay(primary, contributors),
        pts: sum((event) => event.pts),
        ...(reconciled ? {
          rawPts: sum((event) => event.rawPts ?? (Number(event.pts) || 0) - (Number(event.adjustment) || 0)),
          adjustment: sum((event) => event.adjustment),
        } : {}),
        ...(group.events.some((event) => event.displayPts !== undefined)
          ? { displayPts: sum((event) => event.displayPts ?? event.pts) }
          : {}),
        // The most telling contributor kind names the row: a touchdown pass
        // reads as a touchdown even when the quarterback came first.
        kind: SHARED_KIND_PRIORITY.find((kind) => contributors.some((contributor) => contributor.kind === kind))
          ?? primary.kind,
        status: group.events.some((event) => event.status === 'pending') ? 'pending' : primary.status,
        contributorIds: contributors.map((contributor) => contributor.playerId),
        contributors,
      };
    });
}

/** Join the two fantasy sides of the same NFL snap into one replay moment. */
export function groupMatchupPlayMoments(events = []) {
  const groups = new Map();
  events.forEach((event, index) => {
    const key = event.sharedPlayId && event.source !== 'stat-update'
      ? `moment-${event.gameId ?? 'unknown'}-${event.sharedPlayId}` : `event-${index}`;
    const group = groups.get(key);
    if (group) group.push(event);
    else groups.set(key, [event]);
  });
  return [...groups.entries()].map(([key, sides]) => {
    if (!sides[0].sharedPlayId || sides[0].source === 'stat-update') return sides[0];
    const primary = sides[0];
    return {
      ...primary,
      id: key,
      sideEvents: sides,
      status: sides.some((event) => event.status === 'pending') ? 'pending' : primary.status,
      contributors: sides.flatMap((event) => event.contributors?.length ? event.contributors : [{
        playerId: event.playerId, pts: event.pts, stats: event.stats, position: event.position,
        role: event.role, kind: event.kind, desc: event.desc, rawPts: event.rawPts,
        adjustment: event.adjustment, adjustmentParts: event.adjustmentParts,
        offPositionDefense: event.offPositionDefense,
      }]),
    };
  });
}
