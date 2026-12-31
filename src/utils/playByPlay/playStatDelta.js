// playStatDelta.js — fantasy stat attribution for one player's involvement in
// one BALLDONTLIE play.
//
// Moved out of livePlaysFeed.js so Statistics Scores and Fantasy Live can share
// one owner of per-play stat semantics. Behavior is unchanged from the Fantasy
// Live original: every key emitted here must stay in step with
// scoringEngine.js's STAT_TO_SCORING_KEY / DEFAULT_SCORING (see
// docs/Scoring Call Sites.md).
//
// Nothing in this file filters plays. A play with no fantasy relevance returns
// an empty delta and it is the consumer's choice whether to drop it.

import { calcPoints } from '../scoringEngine.js';
import { PLAY_ROLES, authoritativeText, parseTackleShares, parseTurnoverChain } from '../nflPlays/playNarrative.js';
import {
  isInterceptionSummaryRow, isKickFiledUnderFumble, isKickPlay, isKickPossessionPlay, kickingTeamRecovered,
} from '../nflPlays/fieldGeometry.js';
import { canonicalTeam, FIELD_SPOT_PATTERN, possessionTextToPercent } from '../nflPlays/fieldSpots.js';

// A kickoff or punt: its defensive credits are special-teams stats in Sleeper's
// lines (`st_tkl_solo`, `st_ff`, `st_fum_rec`, `st_td`), not IDP ones. A blocked
// kick is the defense's play and keeps its IDP credits. A punt or kickoff filed
// under a fumble slug is read from its text (`isKickFiledUnderFumble`).
export function isSpecialTeamsPlay(play) {
  const type = String(play?.type ?? play?.typeSlug ?? play?.raw?.type_slug ?? '').toLowerCase();
  if (/kickoff|punt/.test(type) && !/blocked/.test(type) && isKickPossessionPlay({ typeSlug: type })) return true;
  return isKickFiledUnderFumble({ typeSlug: type, rawText: playText(play) });
}

function playText(play) {
  return play?.raw?.text ?? play?.rawText ?? play?.description ?? '';
}

// A flag wiped the snap out ("… - No Play"). Only the standing version of a
// reversed play counts: a replay that overturns the ruling can restore a play
// first written as "No Play" (W3 LAC at BUF: J.Allen's 8-yard run and
// A.Mesidor's tackle; W4 PIT at CLE: R.Spears-Jennings' interception and
// J.Sawyer's tip and hit, all in Sleeper's lines).
// A play a penalty erased ("No Play", "wiped out by"): it credits no stats.
export function isWipedOut(play) {
  if (play?.narrative?.negated === true) return true;
  return /\bno play\b|wiped out by/i.test([
    authoritativeText(play?.description ?? ''),
    play?.raw?.short_text,
    authoritativeText(play?.raw?.text ?? ''),
  ].filter(Boolean).join(' '));
}

/**
 * What the kicking side's team defense earned on a kick: a coverage tackle
 * when one defender stopped a return, a forced fumble, and the recovery when
 * the kicking team came up with the ball (and the score if it went in).
 */
export function getKickCoverageCredit(play) {
  if (!isSpecialTeamsPlay(play)) return null;
  const actors = play?.defensiveActors ?? [];
  // On a return that ends in a fumble the coverage tackle is the one before the
  // ball came loose; the group after the recovery is the returning side's
  // (W16 NE at NYJ, M.Moore).
  const text = authoritativeText(playText(play));
  const recoveredAt = kickingTeamRecovered({ rawText: text }) ? text.search(/\bFUMBLES\b/) : -1;
  const before = recoveredAt >= 0 ? parseTackleShares(text.slice(0, recoveredAt)).length : null;
  const tacklers = before || actors.filter((actor) => actor.role === PLAY_ROLES.TACKLER).length;
  const returnYards = Number(play?.narrative?.returnYards);
  const credit = {
    // A lone stop counts on any return, including one for no gain.
    tackle: tacklers === 1 && Number.isFinite(returnYards),
    forced: actors.some((actor) => actor.role === PLAY_ROLES.FORCER),
    recovered: kickingTeamRecovered({ rawText: play?.raw?.text ?? play?.rawText ?? play?.description }),
  };
  credit.touchdown = credit.recovered && Boolean(play?.scoring) && /touchdown/i.test(scoringText(play));
  return credit.tackle || credit.forced || credit.recovered ? credit : null;
}

// A missing value (null, undefined, '') falls through to the next source.
// `Number(null)` is 0, which read an absent return or credit as zero yards.
function firstFinite(...values) {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue;
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric;
  }
  return null;
}

export function isFirstDownPlay(play) {
  const description = String(play?.description ?? '');
  if (/first down/i.test(description)) return true;

  // BALLDONTLIE exposes the down at the start and end of the snap. An
  // offensive play ending on a new first down is still a first down when the
  // provider's sentence omits the phrase (which is common in short_text).
  // Leave incompletions, sacks, interceptions, and no-plays to their existing
  // branches so an end_down value cannot invent a positive offensive stat.
  const raw = play?.raw ?? {};
  const endDown = firstFinite(raw.end_down, raw.endDown);
  const incomplete = play?.narrative?.playKind === 'incompletion'
    || String(play?.type ?? '').toLowerCase().includes('incompletion')
    || /\bincomplete\b/i.test(description);
  const negated = isWipedOut(play);
  if (incomplete || negated || /\bintercept/i.test(String(play?.type ?? '')) || /\bsack\b/i.test(description)) {
    return false;
  }
  // With a flag on the play the new set of downs may be the penalty's (an
  // automatic first down), not the player's. They earned it only if their own
  // credited yards reached the line to gain (below).
  const credited = firstFinite(play?.narrative?.creditedYards);
  const distance = firstFinite(raw.start_distance, raw.startDistance);
  // After a fumble the other side kept, Sleeper credits no first down, even
  // when the gain reached the line first (weeks 1–10 of 2026: T.Higbee,
  // J.Taylor, D.Kincaid, C.Okonkwo and every other such catch or run).
  const typeText = String(play?.type ?? '').toLowerCase();
  if ((/fumble/.test(typeText) && /opp/.test(typeText)) || play?.narrative?.turnover) return false;
  // The new set of downs is the player's only when their own gain reached the
  // line. A fourth down stopped short ends "1st and 10" for the other side
  // (weeks 1–10 of 2026: every failed fourth-down run and catch), and a flag
  // can hand the offense an automatic first down the player did not earn.
  // A catch followed by laterals, or a fumble the offense fell on itself, is
  // measured over the whole snap (the provider's net), as Sleeper does: W4 DAL
  // at HOU D.Schultz 2 yards + D.Montgomery 19 on 3rd and 14, W10 NE at DET
  // R.Gilliam 6 yards and A.Brown's recovery on 1st and 10, W2 MIN at CHI
  // C.Williams' aborted snap run (17) on 2nd and 3.
  const wholeSnap = /\blateral to\b/i.test(authoritativeText(playText(play)))
    || (play?.narrative?.fumble && !play.narrative.turnover);
  const gain = (wholeSnap ? firstFinite(play?.raw?.stat_yardage, play?.yards) : null)
    ?? credited ?? firstFinite(play?.yards);
  if (distance != null && gain != null && gain < distance) return false;
  // A foul by the offense during the play moves the ball back from its spot; a
  // gain that no longer reaches the line earns nothing (W6 LAC at KC, X.Worthy;
  // W16 BUF at DEN, J.Cook). A foul after the play leaves the first down alone.
  const flag = play?.narrative?.penalty;
  if (flag && !flag.declined && /holding|illegal block|block in the back|chop block|clipping|trip/i.test(String(flag.infraction ?? ''))
    && flag.team && play?.offenseTeamAbbr && canonicalTeam(flag.team) === canonicalTeam(play.offenseTeamAbbr)
    && Number.isFinite(Number(flag.yards)) && distance != null && credited != null && credited - Number(flag.yards) < distance) return false;
  return endDown === 1;
}

/**
 * Approximate fantasy points for one player's involvement in one play,
 * scored through the league settings (position always passed — scoring rule).
 */
export function estimatePlayPoints(
  play,
  role,
  position,
  scoringSettings,
  roleDetail = null,
  attributionRoles = null,
  credit = null,
) {
  const delta = buildPlayStatDelta(play, role, roleDetail, attributionRoles, credit);
  let points = calcPoints(delta, scoringSettings, position);
  // A tackle stays a generic `idp_tkl` in the stat delta (the text does not say
  // solo or assisted, and the delta is what Sleeper confirms against). Most IDP
  // leagues pay solo and assisted tackles rather than `idp_tkl`, which would
  // price the tackle at 0 and drop the play from the feed. Price it the way the
  // league does instead: one tackler named reads as solo, several as assisted.
  const tackleKey = getPricedTackleKey(play, delta, scoringSettings, credit?.tackleShare);
  const tacklePosition = credit?.returnTackle ? null : position;
  if (credit?.returnTackle && !tackleKey) {
    const tackle = { idp_tkl: delta.idp_tkl };
    points += calcPoints(tackle, scoringSettings, tacklePosition) - calcPoints(tackle, scoringSettings, position);
  }
  // Likewise a fumble the passer or receiver forced on the return.
  if (credit?.returnForce) {
    points += calcPoints({ idp_ff: 1 }, scoringSettings, null) - calcPoints({ idp_ff: 1 }, scoringSettings, position);
  }
  if (tackleKey) points += calcPoints({ [tackleKey]: 1 }, scoringSettings, tacklePosition);
  return Math.round(points * 100) / 100;
}

/**
 * The key a play's generic tackle is priced as, or null when the league pays
 * `idp_tkl` itself (or the play has no tackle). `share` is the player's own
 * credit from the gamebook's tackle group (`parseTackleShares`: "(A, B)" is
 * A's solo tackle and B's assist); without one, a lone defender credited with
 * the stop reads as solo and several as assisted. Shared by the estimate and
 * by the scoring-play breakdown so the two always agree.
 */
export function getPricedTackleKey(play, delta, scoringSettings, share = null) {
  if (!((Number(delta?.idp_tkl) || 0) > 0) || (Number(scoringSettings?.idp_tkl) || 0)) return null;
  return getTackleShare(play, share) === 'solo' ? 'idp_tkl_solo' : 'idp_tkl_ast';
}

/**
 * 'solo' or 'assisted' for one defender's tackle on a play: the gamebook's own
 * `share` when it gives one, else solo for a lone defender credited with the
 * stop and assisted when several are. Statistics Scores' quarter split counts
 * solo tackles by the same rule the fantasy estimate prices them.
 */
export function getTackleShare(play, share = null) {
  if (share === 'solo' || share === 'assisted') return share;
  return countTacklers(play) > 1 ? 'assisted' : 'solo';
}

// Defenders credited with the stop: tacklers, or the sackers on a sack.
function countTacklers(play) {
  const actors = play?.defensiveActors ?? [];
  const sackers = actors.filter((actor) => actor.role === PLAY_ROLES.SACKER).length;
  return sackers || actors.filter((actor) => actor.role === PLAY_ROLES.TACKLER).length;
}

// A run or catch the stop left behind the line.
function isStopForLoss(play) {
  const carried = firstFinite(play.narrative?.creditedYards);
  // A loose snap the offense kept is a carry for no gain, but the defender who
  // stops the recovery behind the line has a tackle for loss (W15 SEA at PHI,
  // "T.McKee to SEA 39 for -3 yards (C.O'Toole)").
  if (play.narrative?.playKind === 'aborted-snap' && !play.narrative.turnover
    && firstFinite(play.raw?.stat_yardage, play.statYardage) < 0) return true;
  return carried != null && carried < 0 && play.narrative?.playKind !== 'incompletion';
}

// The sack's own loss from its clause ("sacked at TB 39 for -7 yards"): on a
// strip-sack the provider's yardage can be the recovery (week 1 of 2026:
// B.Mafe, R.McCreary, G.Rousseau each a tackle for loss in Sleeper's lines).
function sackLossYards(play) {
  const text = authoritativeText(playText(play));
  const clause = /\bsacked\b[^.]*?\bfor (-?\d+) yards?/i.exec(text)?.[1];
  if (clause != null) return Math.abs(Number(clause));
  return Math.abs(firstFinite(play.raw?.stat_yardage, play.yards) ?? 0);
}

function hasSoloStopForLoss(play, sack) {
  const actors = play?.defensiveActors ?? [];
  const sackers = actors.filter((actor) => actor.role === PLAY_ROLES.SACKER).length;
  if (sack) return sackers === 1 && sackLossYards(play) > 0;
  if (!isStopForLoss(play)) return false;
  // The offense's stop on a turnover's return is not the defense's.
  const tacklers = actors.filter((actor) => actor.role === PLAY_ROLES.TACKLER && actor.side !== 'offense');
  return tacklers.length === 1 || tacklers.some((actor) => actor.share === 'solo');
}

// Whether a sack is also the sacker's quarterback hit in Sleeper's lines
// (weeks 1–10 of 2026). Not when the quarterback was run out of bounds
// ("sacked ob at …": D.Thomas, R.Height, E.Jones and 12 more lines one hit
// over), and not on a strip-sack, where the gamebook brackets the hitter
// after FUMBLES ("FUMBLES (K.Gordon) [K.Gordon]") and a sacker it leaves out
// gets none (J.Carter twice, K.Chaisson, W.Anderson). The bracketed hitter is
// credited as a `QB_HITTER` either way.
function isSackQuarterbackHit(play) {
  const text = authoritativeText(playText(play));
  if (!text) return true;
  if (/\bsacked ob\b/i.test(text)) return false;
  return !/\bsacked\b[\s\S]*\bFUMBLES\b/.test(text);
}

// Yards from the offense's own goal line to a gamebook spot.
function yardsFromOwnGoal(spot, offenseTeam) {
  const percent = possessionTextToPercent(spot, { homeTeam: offenseTeam });
  return percent == null ? null : 100 - percent;
}

const STRIP_SACK = new RegExp(`\\bsacked (?:ob )?at ${FIELD_SPOT_PATTERN} for (-?\\d+) yards?[^]*?\\bFUMBLES\\b([^]*)`);
const LOOSE_BALL = new RegExp(`\\b(touched|recovered by ([A-Z]{2,3})-\\S+(?: [A-Z][A-Za-z'’-]+)?|and recovers|ball out of bounds) at ${FIELD_SPOT_PATTERN}`, 'gi');

/**
 * A strip-sack's team yards, or null for any other sack. Sleeper measures from
 * the line of scrimmage to the first spot the loose ball was touched or
 * recovered, not to the end of the return the provider's yardage holds (W11
 * TEN at DAL: 13 yards, not 70). Two exceptions:
 * - The offense's own recovery counts as the play it is, any run after it
 *   included, unless a defender touched the ball before a teammate got to it.
 * - A ball that rolls forward out of bounds counts to the sack's own spot.
 */
function getStripSackYards(play) {
  const match = STRIP_SACK.exec(authoritativeText(playText(play)));
  if (!match) return null;
  const [, sackSpot, loss, afterFumble] = match;
  const offenseTeam = play.offenseTeamAbbr ?? play.offenseTeam;
  const sackYards = Math.abs(Number(loss));
  const from = offenseTeam ? yardsFromOwnGoal(sackSpot, offenseTeam) : null;
  const events = [...afterFumble.matchAll(LOOSE_BALL)].map(([, how, recoveredBy, spot]) => ({
    kind: /^touched/i.test(how) ? 'touched' : /bounds/i.test(how) ? 'out' : 'recovered',
    byFumbler: /^and recovers/i.test(how),
    byOffense: /^and recovers/i.test(how) || (recoveredBy != null && canonicalTeam(recoveredBy) === canonicalTeam(offenseTeam)),
    spot,
  }));
  const [first] = events;
  if (from == null || !first) return sackYards;

  const recovery = events.find(event => event.kind === 'recovered');
  const net = firstFinite(play.raw?.stat_yardage, play.statYardage);
  if (net != null && !play.narrative?.turnover && !play.narrative?.penalty
    && recovery?.byOffense && (first === recovery || recovery.byFumbler)) return Math.max(0, -net);

  // A ball loose in the end zone is measured to the goal line.
  const to = yardsFromOwnGoal(first.spot, offenseTeam);
  if (to == null || (first.kind === 'out' && to > from)) return sackYards;
  return Math.max(0, sackYards + from - Math.max(0, to));
}

function getSackYards(play, description) {
  const providerYards = firstFinite(play.raw?.stat_yardage);
  if (providerYards != null) return Math.abs(providerYards);
  const describedYards = extractYardsFromText(description);
  if (describedYards) return Math.abs(describedYards);
  return Math.abs(firstFinite(play.yards) ?? 0);
}

// The feed clamps its display sentence; an official description that runs
// long loses its closing "TOUCHDOWN" there, so a defensive score also reads
// the provider's own text.
function scoringText(play) {
  return [play?.description, play?.raw?.text].filter(Boolean).join(' ');
}

// A blocked kick's scoring summary may say only "54 Yd Return of Blocked Field
// Goal"; the play type names the touchdown (W15 SF at LAC, D.Jackson).
function isBlockedKickTouchdown(play) {
  const type = String(play?.type ?? play?.typeSlug ?? play?.raw?.type_slug ?? '').toLowerCase();
  return /blocked/.test(type) && /touchdown/.test(type);
}

function buildAttributedDefensiveDelta(play, attributionRoles, tackleShare = null) {
  const roles = new Set(attributionRoles ?? []);
  const delta = {};
  if (isSpecialTeamsPlay(play)) return buildSpecialTeamsDelta(play, roles);
  // Returning a blocked kick is a special-teams score in Sleeper's lines
  // (`st_td`), not a fumble recovery; the blocker keeps `idp_blk_kick`.
  if (/blocked/.test(String(play.type ?? '').toLowerCase()) && roles.has(PLAY_ROLES.RECOVERER)) {
    if (play.scoring && (/touchdown/i.test(scoringText(play)) || isBlockedKickTouchdown(play))) delta.st_td = 1;
    if (roles.has(PLAY_ROLES.KICK_BLOCKER)) delta.idp_blk_kick = 1;
    return delta;
  }
  const description = play.description;
  const touchdown = play.scoring && (
    /touchdown|return td/i.test(scoringText(play))
    || /touchdown|return-touchdown|return_td/.test(String(play.type ?? '').toLowerCase())
    || isInterceptionSummaryRow(play)
  );
  const returnYards = firstFinite(
    play.narrative?.returnYards,
    extractReturnYards(description),
    play.yards,
  ) ?? 0;
  const sackYards = getSackYards(play, description);
  const stoppers = countTacklers(play);
  const alone = stoppers === 1;

  // BDL play rows name tacklers but do not label the credit solo/assisted.
  // Keep the play at generic `idp_tkl` (estimatePlayPoints prices it solo or
  // assisted by how many are named). A tackle for loss is credited only to a
  // lone tackler behind the line, the way Sleeper's lines report it; a shared
  // stop for loss carries none there.
  // "(A, B)" is A's solo stop, and A's tackle for loss (`tackleShare`).
  if (roles.has(PLAY_ROLES.TACKLER)) {
    delta.idp_tkl = 1;
    const solo = tackleShare ? tackleShare === 'solo' : alone;
    if (solo && isStopForLoss(play)) delta.idp_tkl_loss = 1;
  }
  // A sack is also a tackle and a quarterback hit in Sleeper's stat lines, and
  // a lone sacker's is a tackle for loss. A shared sack is half each.
  if (roles.has(PLAY_ROLES.SACKER)) {
    const share = alone ? 1 : 0.5;
    delta.idp_sack = share;
    if (sackYards) delta.idp_sack_yd = Math.round(sackYards * share * 10) / 10;
    delta.idp_tkl = 1;
    if (isSackQuarterbackHit(play)) delta.idp_qbhit = 1;
    if (alone && sackLossYards(play) > 0) delta.idp_tkl_loss = 1;
  }
  if (roles.has(PLAY_ROLES.FORCER)) delta.idp_ff = 1;
  if (roles.has(PLAY_ROLES.PASS_DEFENDER)) delta.idp_pd = 1;
  if (roles.has(PLAY_ROLES.QB_HITTER)) delta.idp_qbhit = 1;
  if (roles.has(PLAY_ROLES.SAFETY)) delta.idp_safety = 1;
  if (roles.has(PLAY_ROLES.KICK_BLOCKER)) delta.idp_blk_kick = 1;

  if (roles.has(PLAY_ROLES.INTERCEPTER)) {
    delta.idp_int = 1;
    if (returnYards) delta.idp_int_ret_yd = returnYards;
    if (touchdown) {
      delta.idp_def_td = 1;
      delta.idp_int_td = 1;
      if (returnYards >= 50) delta.bonus_def_int_td_50p = 1;
    }
  }

  if (roles.has(PLAY_ROLES.RECOVERER)) {
    delta.idp_fr = 1;
    // A fumble written after a kick return carries the kick's return yards on
    // `narrative.returnYards`; the recovery's own advance is on `fumble`.
    const recoveryYards = play.narrative?.fumble ? play.narrative.fumble.returnYards : returnYards;
    if (recoveryYards) delta.idp_fr_yd = recoveryYards;
    if (touchdown) {
      delta.idp_def_td = 1;
      delta.idp_fr_td = 1;
      if (recoveryYards >= 50) delta.bonus_def_fum_td_50p = 1;
    }
  }

  return delta;
}

// Coverage and return-team credits on a kick, the way Sleeper's lines carry
// them: a lone tackle is `st_tkl_solo` (a shared one is not credited), a
// forced fumble is both `idp_ff` and `st_ff`, and a recovery is `st_fum_rec`.
function buildSpecialTeamsDelta(play, roles) {
  const delta = {};
  if (roles.has(PLAY_ROLES.TACKLER) && countTacklers(play) === 1) delta.st_tkl_solo = 1;
  if (roles.has(PLAY_ROLES.FORCER)) {
    delta.idp_ff = 1;
    delta.st_ff = 1;
  }
  // Only a recovery that changed hands (capital RECOVERED: the kicking team
  // came up with it). The receiving side falling on its own muff or fumble
  // ("recovered by SEA-C.Surratt") earns nothing in Sleeper's lines: none of
  // the 11 such recoverers in weeks 1–10 of 2026 has `st_fum_rec`.
  if (roles.has(PLAY_ROLES.RECOVERER) && kickingTeamRecovered({ rawText: playText(play) })) {
    delta.st_fum_rec = 1;
    if (play.scoring && /touchdown/i.test(scoringText(play))) delta.st_td = 1;
  }
  return delta;
}

const TWO_POINT_KEYS = Object.freeze({ passer: 'pass_2pt', receiver: 'rec_2pt', rusher: 'rush_2pt' });
const TWO_POINT_TEXT = /two.?point conversion|2.?point conversion/i;

/**
 * `credit` carries what the matcher learned beyond the player's role:
 * - `conversion: { role, only }` when the player took part in the successful
 *   two-point try written into the same row as a touchdown — `only` when the
 *   try is their whole involvement (the try's receiver), otherwise it is
 *   credited on top of their part in the touchdown (a passer who threw both);
 *   `selfCatch` when the try's passer also caught it (both keys);
 * - `fumble: { lost }` when this player is the one the gamebook says fumbled;
 * - `snapRun` when this player fell on a loose snap and ran with it;
 * - `selfCatch` when this passer also caught the pass (batted back at the
 *   line): the receiving line is credited on top of the passing line.
 */
export function buildPlayStatDelta(play, role, roleDetail = null, attributionRoles = null, credit = null) {
  const conversion = credit?.conversion ?? null;
  const conversionKeys = conversion
    ? [TWO_POINT_KEYS[conversion.role], conversion.selfCatch ? TWO_POINT_KEYS.receiver : null].filter(Boolean)
    : [];
  if (conversion?.only) return Object.fromEntries(conversionKeys.map((key) => [key, 1]));
  if (credit?.lateral?.onlyFumble) {
    const delta = {};
    if (!isWipedOut(play)) addFumble(delta, credit.fumble);
    return delta;
  }
  const delta = buildInvolvementDelta(play, role, roleDetail, attributionRoles, credit?.fumble ?? null, credit?.tackleShare ?? null);
  if (role === 'passer' && credit?.selfCatch) {
    Object.assign(delta, buildInvolvementDelta(play, 'receiver', roleDetail, attributionRoles, credit?.fumble ?? null, null));
  }
  // A defender who fumbled after taking the ball away (an interception or a
  // recovery returned and lost again) is charged like anyone else.
  if (role === 'defense' && credit?.fumble && !isWipedOut(play)) {
    addFumble(delta, credit.fumble);
  }
  // The kicker's own tackle on the return (see `buildSpecialTeamsDelta`).
  if (credit?.specialTeamsTackle && countTacklers(play) === 1) delta.st_tkl_solo = 1;
  if (credit?.specialTeamsForce && !isWipedOut(play)) {
    delta.idp_ff = 1;
    delta.st_ff = 1;
  }
  if (credit?.returnTackle && !isWipedOut(play)) {
    delta.idp_tkl = 1;
  }
  if (credit?.returnForce && !isWipedOut(play)) {
    delta.idp_ff = 1;
  }
  if (role === 'passer' && credit?.lateral?.passingYards != null) {
    delta.pass_yd = credit.lateral.passingYards;
    if (credit.lateral.turnover) delete delta.pass_fd;
  }
  if (role === 'receiver' && credit?.lateral) {
    const { yards, reception, finalCarrier } = credit.lateral;
    if (!reception) delete delta.rec;
    delta.rec_yd = yards;
    // A lateral recipient did not make a second catch; the last carrier earns
    // the touchdown. The first down is the catcher's in Sleeper's lines (W4
    // DAL at HOU D.Schultz, W5 LV at NE E.Chism, W6 CHI at ATL R.Odunze; none
    // of D.Montgomery, T.Henderson or R.Johnson for the lateral).
    if (!reception) delete delta.rec_fd;
    if (!finalCarrier) {
      delete delta.rec_td;
      delete delta.rec_td_40p;
      delete delta.rec_td_50p;
    }
    if (credit.lateral.turnover) delete delta.rec_fd;
    delete delta.rec_40p;
    if (yards >= 40) delta.rec_40p = 1;
    if (delta.rec_td) {
      delete delta.rec_td_40p;
      delete delta.rec_td_50p;
      if (yards >= 40) delta.rec_td_40p = 1;
      if (yards >= 50) delta.rec_td_50p = 1;
    }
  }
  // The run after a loose snap: the snap's net gain, never a loss (see
  // `withSnapFumbleCredit` in livePlaysFeed.js).
  if (role === 'rusher' && credit?.snapRun && delta.rush_att) {
    delta.rush_yd = Math.max(0, firstFinite(play?.raw?.stat_yardage) ?? 0);
  }
  conversionKeys.forEach((key) => { delta[key] = (delta[key] ?? 0) + 1; });
  addReceptionBand(delta);
  return delta;
}

// Sleeper's per-catch length buckets: rec_0_4 … rec_30_39, rec_40p.
const RECEPTION_BANDS = ['rec_0_4', 'rec_5_9', 'rec_10_19', 'rec_20_29', 'rec_30_39'];
function addReceptionBand(delta) {
  RECEPTION_BANDS.forEach((key) => { delete delta[key]; });
  if (!delta.rec) return;
  const yards = Number(delta.rec_yd) || 0;
  if (yards >= 40) { delta.rec_40p = 1; return; }
  delta[yards < 5 ? 'rec_0_4' : yards < 10 ? 'rec_5_9' : yards < 20 ? 'rec_10_19' : yards < 30 ? 'rec_20_29' : 'rec_30_39'] = 1;
}

// Sleeper's kick distance bands, plus its 50+ total: a 58-yarder is both
// `fgm_50_59` and `fgm_50p`.
function kickDistanceBands(prefix, yards) {
  if (!(yards > 0)) return {};
  const band = yards < 20 ? '0_19' : yards < 30 ? '20_29' : yards < 40 ? '30_39' : yards < 50 ? '40_49' : yards < 60 ? '50_59' : '60p';
  return { [`${prefix}_${band}`]: 1, ...(yards >= 50 ? { [`${prefix}_50p`]: 1 } : {}) };
}

function buildInvolvementDelta(play, role, roleDetail, attributionRoles, fumble, tackleShare = null) {
  const description = play.description;
  const yards = play.yards || extractYardsFromText(description) || 0;
  // Rushing and receiving credit. An accepted penalty is netted into the
  // provider's yardage, so the narrative's credited yards win when one exists.
  const creditedYards = firstFinite(play.narrative?.creditedYards);
  // So is a fumble written after the play: the provider's yardage on a lost
  // fumble is the defense's recovery return, not the catch or run.
  const scrimmageYards = (play.narrative?.penalty && !play.narrative.penalty.declined && creditedYards != null)
    // A lost fumble's own row ("2 Yd Rush … Fumble … 43 Yd Fumble Recovery")
    // parses as a fumble play without a separate fumble clause.
    || ((play.narrative?.fumble || play.narrative?.chain || play.narrative?.playKind === 'fumble') && play.narrative.creditedYards != null)
    ? creditedYards
    : yards;
  const type = String(play.type ?? '').toLowerCase();
  const kickContext = [
    type,
    description,
    play.raw?.short_text,
    play.raw?.text,
    roleDetail,
  ].filter(Boolean).join(' ');
  // A touchdown after the other side took the ball away is theirs, not the
  // passer's, receiver's, or runner's (week 5 of 2026: three fumble returns).
  const touchdown = play.scoring && !(play.narrative?.turnover && ['passer', 'receiver', 'rusher'].includes(role)) && (
    /touchdown|return td/i.test(description)
    || /touchdown|return-touchdown|return_td/.test(type)
    // The runner or receiver who fell on his own fumble in the end zone keeps
    // the score, though the row is filed as a recovery (W16 CIN at IND, J.Taylor).
    || (role !== 'defense' && /\bFUMBLES\b(?: \([^)]*\))?(?: \[[^\]]*\])?, and recovers at [^.]*\.\s*TOUCHDOWN\b(?! NULLIFIED)/.test(authoritativeText(playText(play))))
  );
  // A row that is itself a two-point try. A touchdown row that also carries
  // its try ("... TOUCHDOWN. TWO-POINT CONVERSION ATTEMPT ...") is scored as
  // the touchdown; the try's players are credited through `conversion`.
  const twoPoint = /two.?point|2.?point/.test(type)
    || (TWO_POINT_TEXT.test(description) && !/touchdown/i.test(description.split(TWO_POINT_TEXT)[0]));
  const incomplete = play.narrative?.playKind === 'incompletion'
    || type.includes('incompletion')
    || /\bincomplete\b/i.test(description);
  const negated = isWipedOut(play);
  const delta = {};
  const firstDown = isFirstDownPlay(play);

  // Keep the provider's raw yardage on the normalized play for field geometry,
  // but a snap explicitly ruled "No Play" has no fantasy stat attribution.
  if (negated) return delta;

  if (role === 'kicker') {
    const missedExtraPoint = /(?:extra point|\bPAT\b).*?(?:fail|miss|no good)|(?:fail|miss|no good).*?(?:extra point|\bPAT\b)/i.test(kickContext)
      // Whatever the defense then did with it ("DEFENSIVE TWO-POINT ATTEMPT …
      // ATTEMPT SUCCEEDS": W14 TB at BAL, C.McLaughlin).
      || /\bextra point is Blocked\b/i.test(kickContext);
    const madeExtraPoint = /extra point good|extra point.*?is good|\bPAT\b.*?good/i.test(kickContext)
      || /extra point good/i.test(String(roleDetail ?? ''));
    if (missedExtraPoint) delta.xpmiss = 1;
    else if (madeExtraPoint || (type.includes('extra') && play.scoring)) delta.xpm = 1;
    else if (/field goal.*?(?:miss|no good|blocked)/i.test(kickContext) || /blocked-field-goal|field-goal-missed/.test(type)) {
      delta.fgmiss = 1;
      Object.assign(delta, kickDistanceBands('fgmiss', firstFinite(play.narrative?.distance, extractYardsFromText(kickContext))));
    } else if (/field goal is good|field goal.*good/i.test(kickContext) || (type.includes('field') && play.scoring)) {
      const fieldGoalYards = extractYardsFromText(kickContext);
      delta.fgm = 1;
      if (fieldGoalYards) {
        delta.fgm_yds = fieldGoalYards;
        delta.fgm_yds_over_30 = Math.max(0, fieldGoalYards - 30);
        Object.assign(delta, kickDistanceBands('fgm', fieldGoalYards));
      }
    }
    else return {};
  } else if (role === 'returner') {
    const kickoff = type.includes('kickoff') || /kickoff/i.test(description);
    // The parsed return, when there is one: a return for no gain leaves the
    // provider yardage at 0 and the text fallback would read the kick distance.
    const returnYards = firstFinite(play.narrative?.returnYards) ?? yards;
    if (kickoff) delta.kr_yd = returnYards;
    else delta.pr_yd = returnYards;
    addFumble(delta, fumble);
    // Sleeper carries a return touchdown as `st_td`; the kick-specific
    // `kr_td` / `pr_td` keys score only where a league sets them.
    if (touchdown) {
      delta.st_td = 1;
      if (kickoff) delta.kr_td = 1;
      else delta.pr_td = 1;
    }
  } else if (role === 'punter') {
    // Punt distance belongs to the kicking play, not a fantasy rushing line.
    return {};
  } else if (role === 'team_defense') {
    return buildTeamDefensePlayDelta(play, roleDetail);
  } else if (role === 'defense') {
    if (Array.isArray(attributionRoles) && attributionRoles.length) {
      return buildAttributedDefensiveDelta(play, attributionRoles, tackleShare);
    }
    if (/sack/i.test(description)) {
      delta.idp_sack = 1;
      const sackYards = getSackYards(play, description);
      if (sackYards) delta.idp_sack_yd = sackYards;
    }
    if (/intercept/i.test(description)) delta.idp_int = 1;
    if (/forced fumble|fumble forced/i.test(description)) delta.idp_ff = 1;
    if (/fumble.*recover/i.test(description)) {
      delta.idp_fr = 1;
      const fumbleReturnYards = firstFinite(
        play.narrative?.returnYards,
        extractReturnYards(description),
      );
      if (fumbleReturnYards != null && fumbleReturnYards > 0) delta.idp_fr_yd = fumbleReturnYards;
    }
    if (/safety/i.test(description)) delta.idp_safety = 1;
    if (/pass (?:defensed|defended|broken up)|pass breakup|incomplete/i.test(description)) delta.idp_pd = 1;
    if (touchdown) {
      delta.idp_def_td = 1;
      if (/intercept/i.test(description)) {
        delta.idp_int_td = 1;
        delta.idp_int_ret_yd = extractReturnYards(description) || yards;
        if (delta.idp_int_ret_yd >= 50) delta.bonus_def_int_td_50p = 1;
      } else if (/fumble/i.test(description)) {
        delta.idp_fr_td = 1;
        delta.idp_fr_yd = extractReturnYards(description) || yards;
        if (delta.idp_fr_yd >= 50) delta.bonus_def_fum_td_50p = 1;
      }
    }
    if (!Object.keys(delta).length) delta.idp_tkl = 1;
  } else if (role === 'passer') {
    // A passer charged with a fumble dropped the snap or was stripped; he
    // keeps the charge however the play ended (W13 SF at NYG: B.Purdy).
    if (!twoPoint) addFumble(delta, fumble);
    if (twoPoint) {
      delta.pass_2pt = 1;
    } else if (/intercept/i.test(description)) {
      delta.pass_int = 1;
      delta.pass_att = 1;
      delta.pass_inc = 1;
      // Sleeper's "Pick 6 Thrown".
      if (play.scoring && /touchdown/i.test(scoringText(play))) delta.pass_int_td = 1;
    } else if (/sack/i.test(description)) {
      delta.pass_sack = 1;
    } else if (incomplete) {
      delta.pass_att = 1;
      delta.pass_inc = 1;
    } else {
      delta.pass_yd = scrimmageYards;
      delta.pass_cmp = 1;
      delta.pass_att = 1;
      if (touchdown) delta.pass_td = 1;
      if (firstDown) delta.pass_fd = 1;
      if (touchdown && scrimmageYards >= 40) delta.pass_td_40p = 1;
      if (touchdown && scrimmageYards >= 50) delta.pass_td_50p = 1;
      if (scrimmageYards >= 40) delta.pass_cmp_40p = 1;
    }
  } else if (role === 'receiver') {
    if (twoPoint) {
      delta.rec_2pt = 1;
    } else if (incomplete || /intercept/i.test(description)) {
      // The intended receiver of a pick caught nothing.
      return delta;
    } else {
      addFumble(delta, fumble);
      delta.rec = 1;
      delta.rec_yd = scrimmageYards;
      if (touchdown) delta.rec_td = 1;
      if (firstDown) delta.rec_fd = 1;
      if (touchdown && scrimmageYards >= 40) delta.rec_td_40p = 1;
      if (touchdown && scrimmageYards >= 50) delta.rec_td_50p = 1;
      if (scrimmageYards >= 40) delta.rec_40p = 1;
    }
  } else {
    if (twoPoint) {
      delta.rush_2pt = 1;
    } else {
      if (fumble) addFumble(delta, fumble);
      // A parsed fumble names its fumbler, and `fumble` already says whether
      // this player was it; the sentence's wording is not evidence.
      else if (!play.narrative?.fumble && /fumble/i.test(description) && /lost|recovered by/i.test(description)) delta.fum_lost = 1;
      delta.rush_att = 1;
      delta.rush_yd = scrimmageYards;
      if (touchdown) delta.rush_td = 1;
      if (firstDown) delta.rush_fd = 1;
      if (touchdown && scrimmageYards >= 40) delta.rush_td_40p = 1;
      if (touchdown && scrimmageYards >= 50) delta.rush_td_50p = 1;
      if (scrimmageYards >= 40) delta.rush_40p = 1;
    }
  }

  return delta;
}

// Special teams for a team defense, which some leagues score instead of (or as
// well as) takeaways: the receiving side's kick and punt return yards, and the
// kicking side's coverage tackles. `detail` says which side this team was.
export const TEAM_DEFENSE_RETURN = 'return';
export const TEAM_DEFENSE_COVERAGE = 'coverage';
// The offense's own team defense, when it took the ball back on the same snap.
export const TEAM_DEFENSE_TAKEAWAY = 'takeaway';

/**
 * The snap's turnovers when the gamebook spells them out (`parseTurnoverChain`),
 * or null: a kick, a flag that wiped the snap out, or a clause the reader does
 * not know. Sides are relative to the snap (`offense` ran it).
 */
function readTurnoverChain(play) {
  const text = String(play?.raw?.text ?? play?.rawText ?? '');
  if (!text || isKickPlay({ typeSlug: play?.type ?? play?.typeSlug ?? play?.raw?.type_slug, rawText: text })) return null;
  if (play?.narrative?.negated || /\bno play\b/i.test(authoritativeText(text))) return null;
  const chain = parseTurnoverChain(text);
  return chain?.complete && !chain.kick ? chain : null;
}

/**
 * Takeaways one side of the snap earned, the way Sleeper's team lines count
 * them (checked against weeks 1–9 of 2026): `int` (and its return yards) to
 * the side that picked it off; `fum_rec` (and return yards) only when the
 * recovering side is not the side that fumbled — falling on your own fumble is
 * no recovery; `def_ff` only for a force by the side that was on defense, since
 * Sleeper files a force by the offense after a turnover as `ff_misc` (IND, NO
 * and CIN in weeks 3 and 5), which no league scores.
 */
function chainTakeaways(chain, side) {
  const delta = {};
  const add = (key, value) => { if (value) delta[key] = (delta[key] ?? 0) + value; };
  chain.events.forEach((event) => {
    if (event.type === 'interception') {
      if (side !== 'defense') return;
      add('int', 1);
      add('int_ret_yd', event.returnYards);
      return;
    }
    if (side === 'defense' && event.forcerSide === 'defense' && event.forcedBy.length) add('def_ff', 1);
    if (event.changed && event.outcome === 'recovered' && event.recovererSide === side) {
      add('fum_rec', 1);
      add('fum_ret_yd', event.returnYards);
    }
  });
  return delta;
}

/** The offense took the ball back after a turnover on the same snap. */
export function isOffenseTakeawayPlay(play) {
  const chain = readTurnoverChain(play);
  return Boolean(chain && chainTakeaways(chain, 'offense').fum_rec);
}

function isReturnTouchdown(play) {
  const type = String(play?.type ?? play?.typeSlug ?? play?.raw?.type_slug ?? '').toLowerCase();
  return Boolean(play?.scoring) && /(?:kickoff|punt)-return-touchdown/.test(type);
}

// A return with laterals counts every carrier's yards: W9 LV at SF, "D.Laube
// to LV 16 for 16 yards. Lateral to D.Young pushed ob at LV 37 for 21 yards"
// (Sleeper's LV `def_kr_yd` is 25 more than the first carriers' alone).
function getKickReturnYards(play) {
  const yards = firstFinite(play?.narrative?.returnYards);
  if (yards == null) return yards;
  const text = authoritativeText(playText(play));
  const laterals = [...text.matchAll(/\bLateral to .+? for (-?\d+) yards?/g)];
  const total = laterals.reduce((sum, match) => sum + Number(match[1]), yards);
  // A foul on the return ends it at the spot of the foul. The summary's figure
  // already says so for one carrier, never for a lateral (W15 DEN at LV:
  // caught at LV 4, foul at LV 14, 10 yards of the 20).
  const penalty = play?.narrative?.penalty;
  if (!laterals.length || !penalty || penalty.declined || !penalty.enforcedAt) return total;
  const caught = new RegExp(`\\b(?:kicks|punts) \\d+ yards?(?: from ${FIELD_SPOT_PATTERN})? to ${FIELD_SPOT_PATTERN}`).exec(text)?.[2];
  const start = yardsFromOwnGoal(caught, penalty.team);
  const foul = yardsFromOwnGoal(penalty.enforcedAt, penalty.team);
  return start == null || foul == null || foul < start ? total : Math.min(total, foul - start);
}

function isPuntPlay(play) {
  return /punt/i.test(`${play?.type ?? ''} ${play?.narrative?.playKind ?? ''}`);
}

// Every fumble counts in `fum`; one the other side recovered is also lost.
function addFumble(delta, fumble) {
  if (!fumble) return;
  delta.fum = 1;
  if (fumble.lost) delta.fum_lost = 1;
}

export function buildTeamDefensePlayDelta(play, detail = null) {
  const description = play.description;
  const delta = {};
  if (detail === TEAM_DEFENSE_COVERAGE) {
    const credit = getKickCoverageCredit(play);
    if (!credit) return delta;
    if (credit.tackle) delta.def_st_tkl_solo = 1;
    if (credit.forced) delta.def_st_ff = 1;
    if (credit.recovered) delta.def_st_fum_rec = 1;
    // The recovery run back is the coverage side's `fum_ret_yd` (W11 PIT at
    // PHI, C.Bruener 2; W16 NE at NYJ, M.Moore 7).
    const advance = credit.recovered ? Number(play?.narrative?.fumble?.returnYards) : 0;
    if (advance) delta.fum_ret_yd = advance;
    if (credit.touchdown) delta.def_st_td = 1;
    return delta;
  }
  if (detail === TEAM_DEFENSE_RETURN) {
    const returnYards = getKickReturnYards(play);
    if (returnYards) delta[isPuntPlay(play) ? 'def_pr_yd' : 'def_kr_yd'] = returnYards;
    // The returner scored: Sleeper's `def_st_td`, plus the kick-specific key.
    if (isReturnTouchdown(play)) {
      delta.def_st_td = 1;
      delta[isPuntPlay(play) ? 'pr_td' : 'kr_td'] = 1;
    }
    return delta;
  }
  const chain = readTurnoverChain(play);
  if (detail === TEAM_DEFENSE_TAKEAWAY) return chain ? chainTakeaways(chain, 'offense') : delta;
  const interception = /intercept|picked off|pick six/i.test(description);
  const fumble = /fumble/i.test(description);
  // A touchdown is the defense's only when the defense scored it: a pick, a
  // fumble that changed hands (the gamebook capitalizes RECOVERED for that),
  // or a blocked kick. The word "touchdown" alone is the offense's score —
  // every passing touchdown used to credit the defense that gave it up.
  const type = String(play.type ?? play.typeSlug ?? play.raw?.type_slug ?? '').toLowerCase();
  // A summary-only "fumble return touchdown" row cannot say which side fell
  // on the ball (an offense recovering its own fumble in the end zone uses the
  // same slug), so without the gamebook's RECOVERED it is not the defense's.
  // With the gamebook's turnover chain, whoever held the ball at the end.
  const defenseScored = chain
    ? chain.finalSide === 'defense'
    : interception
      || /blocked/.test(type)
      || (fumble && /\bRECOVERED by\b/.test(String(play.raw?.text ?? '')));
  // A scoring summary that is only the return ("Jaden Dugger 35 Yd
  // Interception Return (Eddy Pineiro Kick)") never says touchdown.
  const touchdown = play.scoring && (/touchdown/i.test(scoringText(play)) || isInterceptionSummaryRow(play) || isBlockedKickTouchdown(play)) && defenseScored;
  // A blocked kick returned for a score is a special-teams touchdown in
  // Sleeper's lines (`def_st_td`, plus `blk_kick_ret_td`), not `def_td`.
  const blockedKickScore = touchdown && /blocked/.test(type);
  const sack = /sack/i.test(description);

  if (sack) {
    delta.sack = 1;
    delta.sack_yd = getStripSackYards(play) ?? Math.abs(play.yards || extractYardsFromText(description) || 0);
  }
  if (/blocked/.test(type) || /\bBLOCKED\b/.test(String(play.raw?.text ?? ''))) delta.blk_kick = 1;
  // A blocked try after the offense's touchdown is the defense's blocked kick
  // ("extra point is Blocked (J.Carter)", summary "(Ryan Fitzgerald PAT
  // blocked)"): weeks 1, 3 and 7 of 2026, PHI, CHI, LV and TB in Sleeper's lines.
  if (!play.narrative?.turnover && /\bextra point is Blocked\b|\bPAT blocked\)/.test(`${play.raw?.text ?? ''} ${play.raw?.short_text ?? ''}`)) delta.blk_kick = 1;
  if (!isWipedOut(play)) {
    // The defense came up with a fumble (the gamebook capitalizes RECOVERED
    // for a change of possession).
    if (!chain && fumble && /\bFUMBLES\b[^]*?\bRECOVERED by\b/.test(String(play.raw?.text ?? ''))) delta.fum_rec = 1;
    // A stop behind the line that one defender is credited with: Sleeper's
    // team `tkl_loss` is the sum of its players' `idp_tkl_loss` (281 of 300
    // team lines in weeks 1–10 of 2026), so a stop shared "(A; B)" or a split
    // sack counts none, and a lone sack or "(A, B)" stop counts one.
    if (hasSoloStopForLoss(play, sack)) delta.tkl_loss = 1;
    if (play.turnoverOnDowns) delta.def_4_and_stop = 1;
    // A fourth down the defense ended by taking the ball away is a stop too
    // in Sleeper's lines (W5 DEN at LAC, W5 CHI at GB, W10 KC at ATL, W10 CAR
    // at NO: four interceptions, each team's `def_4_and_stop`), except one it
    // returned for a touchdown (W4 ARI at NYG, D.Banks: none).
    if (!play.turnoverOnDowns && Number(play.raw?.start_down) === 4 && !touchdown
      && !isKickPlay({ typeSlug: type, rawText: playText(play) })
      && (chain ? chain.finalSide === 'defense' : interception || (/fumble/.test(type) && /opp/.test(type)))) delta.def_4_and_stop = 1;
  }
  if (chain) {
    Object.assign(delta, chainTakeaways(chain, 'defense'));
    // A foul by the returning side ends the official return where it happened;
    // the summary carries that figure (W15 NYJ at ARI, G.Williams: a 19-yard
    // run counts 3).
    const official = play.narrative?.penalty && !play.narrative.penalty.declined && chain.events.length === 1
      ? /(-?\d+) Yd Interception Return\b/.exec(String(play.raw?.short_text ?? play.shortText ?? ''))?.[1]
      : null;
    if (official != null && delta.int) delta.int_ret_yd = Number(official);
  }
  else if (interception) delta.int = 1;
  if (/safety/i.test(description)) delta.safe = 1;
  // Sleeper's team pass defensed is its defenders' own: each one the gamebook
  // names breaking a pass up, tipping it, or intercepting it. An incompletion
  // nobody is credited with is not one.
  const passDefenders = new Set((play.defensiveActors ?? [])
    .filter((actor) => actor.role === PLAY_ROLES.PASS_DEFENDER)
    .map((actor) => actor.name));
  if (passDefenders.size) delta.def_pass_def = passDefenders.size;
  // Sleeper's D/ST forced fumble needs a defender who forced it; a fumbled
  // snap or a ball dropped untouched is not one.
  const forced = (play.defensiveActors ?? []).some((actor) => actor.role === PLAY_ROLES.FORCER)
    || /forced fumble|fumble forced/i.test(description);
  // "Fumble Forced by 98-M.Crosby" stands in for a force the clause omits.
  if (!chain && forced) delta.def_ff = 1;
  else if (chain && !delta.def_ff && /forced fumble|fumble forced/i.test(description)
    && chain.events.some((event) => event.type === 'fumble' && event.forcerSide === 'defense')) delta.def_ff = 1;
  if (blockedKickScore) {
    delta.def_st_td = 1;
    delta.blk_kick_ret_td = 1;
  } else if (touchdown) {
    delta.def_td = 1;
    const scored = chain?.events.filter((event) => event.type === 'interception' || event.changed).at(-1);
    if (scored ? scored.type === 'interception' : interception) {
      delta.def_int_td = 1;
      delta.int_ret_yd = extractReturnYards(description) || play.yards || 0;
      if (delta.int_ret_yd >= 50) delta.bonus_def_int_td_50p = 1;
    } else if (scored || fumble) {
      delta.def_fum_td = 1;
      delta.fum_ret_yd = extractReturnYards(description) || play.yards || 0;
      if (delta.fum_ret_yd >= 50) delta.bonus_def_fum_td_50p = 1;
    }
  }

  return delta;
}

export function isTeamDefenseScoringPlay(play) {
  return Object.keys(buildTeamDefensePlayDelta(play)).length > 0;
}

export function extractYardsFromText(description) {
  const match = /(-?\d+)\s*(?:yard|yd)/i.exec(description);
  return match ? Number(match[1]) : 0;
}

export function extractReturnYards(description) {
  const match = /(?:returned|return)\s+(?:for\s+)?(-?\d+)\s*(?:yard|yd)/i.exec(description)
    ?? /(-?\d+)\s*(?:yard|yd)\s+(?:interception|fumble)?\s*return/i.exec(description);
  return match ? Number(match[1]) : 0;
}

function getPlayMechanism(play, role) {
  if (role === 'defense' || role === 'team_defense') return 'def';
  if (role === 'returner' || /kickoff|punt|punt.*return|return(?:ed)? for/i.test(`${play.type} ${play.description}`)) return 'return';
  if (role === 'passer' || role === 'receiver') return 'pass';
  if (role === 'rusher') return 'rush';
  return null;
}

export function getPlayEventClassification(play, role, position, statDelta = null) {
  const delta = statDelta ?? buildPlayStatDelta(play, role);
  const stat = (key) => Number(delta?.[key]) || 0;
  const mechanism = getPlayMechanism(play, role);
  const touchdown = stat('pass_td') + stat('rush_td') + stat('rec_td')
    + stat('ret_td') + stat('st_td') + stat('kr_td') + stat('pr_td')
    + stat('def_td') + stat('idp_def_td') + stat('idp_int_td')
    + stat('idp_fr_td') > 0;
  let kind = null;

  if (touchdown) kind = 'td';
  else if (role === 'kicker' && (stat('xpm') + stat('xpmiss')) > 0) kind = 'xp';
  else if (role === 'kicker') kind = 'fg';
  else if ((stat('pass_int') + stat('fum_lost')) > 0) kind = 'to';
  else if (mechanism) kind = mechanism;
  else if (position === 'K' || position === 'PK') kind = 'fg';
  else kind = 'rush';

  return {
    kind,
    mechanism: mechanism && mechanism !== kind ? mechanism : null,
  };
}

// Provider-derived play stats may carry optional bonus fields that the live box
// score does not expose, while a snapshot delta may carry several plays at once.
// Compare the core per-play counting stats so a one-play fallback can be
// rehydrated without requiring every provider-specific field to line up.
export const PLAY_MATCH_STATS = new Set([
  'pass_yd', 'pass_cmp', 'pass_att', 'pass_inc', 'pass_fd', 'pass_td', 'pass_int', 'pass_2pt',
  'rush_yd', 'rush_att', 'rush_fd', 'rush_td', 'rush_2pt',
  'rec', 'rec_yd', 'rec_fd', 'rec_td', 'rec_2pt',
  'kr_yd', 'kr_td', 'pr_yd', 'pr_td', 'ret_td',
  'st_td', 'st_tkl_solo', 'st_ff', 'st_fum_rec',
  'fgm', 'fgmiss', 'xpm', 'xpmiss', 'fum_lost', 'fum_ret_td',
  'fgm_yds', 'fgm_yds_over_30',
  'idp_tkl', 'idp_tkl_solo', 'idp_tkl_ast', 'idp_tkl_loss',
  'idp_sack', 'idp_sack_yd',
  'idp_int', 'idp_int_ret_yd', 'idp_int_td',
  'idp_ff', 'idp_fr', 'idp_fr_yd', 'idp_fr_td', 'idp_def_td',
  'idp_pd', 'idp_qbhit', 'idp_safety', 'idp_blk_kick',
  'bonus_sack_2p', 'bonus_tkl_10p', 'idp_pass_def_3p',
]);
