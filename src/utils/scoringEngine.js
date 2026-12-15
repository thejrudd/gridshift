// ── Default scoring settings ──────────────────────────────────────────────────

export const SCORING_PRESETS = {
  ppr: {
    label: 'PPR',
    rec: 1.0,
  },
  half_ppr: {
    label: 'Half PPR',
    rec: 0.5,
  },
  standard: {
    label: 'Standard',
    rec: 0.0,
  },
};

export const DEFAULT_SCORING = {
  // Passing
  pass_yd: 0.04,       // 1 pt per 25 yards
  pass_td: 4.0,
  pass_int: -2.0,
  pass_int_td: 0.0,    // pick 6 thrown (extra penalty when INT returned for TD)
  pass_2pt: 2.0,
  pass_sack: 0.0,
  pass_cmp: 0.0,
  pass_att: 0.0,
  pass_inc: 0.0,
  pass_fd: 0.0,        // first down (passing)

  // Rushing
  rush_yd: 0.1,        // 1 pt per 10 yards
  rush_td: 6.0,
  rush_2pt: 2.0,
  rush_fd: 0.0,        // first down (rushing)
  rush_att: 0.0,       // per rushing attempt
  bonus_rush_att: 0.0, // per-carry bonus

  // Receiving
  rec: 1.0,            // PPR by default
  rec_yd: 0.1,
  rec_td: 6.0,
  rec_2pt: 2.0,
  rec_fd: 0.0,         // first down (receiving)
  bonus_rec_te: 0.0,   // TE premium (extra pts per TE reception)
  bonus_rec_rb: 0.0,   // per-reception bonus for RBs only
  bonus_rec_wr: 0.0,   // per-reception bonus for WRs only
  // Tiered reception bonuses (points per catch of a specific distance range)
  rec_0_4:   0.0,
  rec_5_9:   0.0,
  rec_10_19: 0.0,
  rec_20_29: 0.0,
  rec_30_39: 0.0,

  // Misc / Fumbles / Special Teams
  fum: 0.0,            // fumble (any)
  fum_lost: -2.0,
  fum_rec: 0.0,        // offensive fumble recovery
  fum_ret_td: 6.0,
  st_td: 6.0,
  // GridShift-only and never in a Sleeper stat line: Sleeper pays a return TD
  // through `st_td`. A nonzero default here
  // scored phantom points in every Sleeper league, which never lists it.
  ret_td: 0.0,
  kr_td: 0.0,          // kickoff return TD
  pr_td: 0.0,          // punt return TD
  blk_kick: 2.0,
  blk_kick_ret_td: 0.0,
  // Special teams player stats
  kr_yd: 0.0,          // kick return yards
  pr_yd: 0.0,          // punt return yards
  st_tkl_solo: 0.0,    // special teams solo tackle
  st_ff: 0.0,          // special teams forced fumble (any position)
  st_fum_rec: 0.0,     // special teams fumble recovery (any position)
  blk_kick_ret_yd: 0.0,
  fg_ret_yd: 0.0,      // missed FG return yards
  fum_ret_yd: 0.0,     // fumble return yards (player)

  // Position-specific first down bonuses
  bonus_fd_qb: 0.0,    // extra pts per first down for QBs (pass + rush FDs)
  bonus_fd_rb: 0.0,    // extra pts per first down for RBs (rush + rec FDs)
  bonus_fd_wr: 0.0,    // extra pts per first down for WRs (rec FDs)
  bonus_fd_te: 0.0,    // extra pts per first down for TEs (rec FDs)

  // Yardage-milestone bonuses (binary per-game flags, off by default)
  bonus_pass_yd_300: 0.0,
  bonus_pass_yd_400: 0.0,
  bonus_rush_yd_100: 0.0,
  bonus_rush_yd_200: 0.0,
  bonus_rec_yd_100: 0.0,
  bonus_rec_yd_200: 0.0,
  bonus_rush_rec_yd_100: 0.0, // combined rush + rec 100+ yards
  bonus_rush_rec_yd_200: 0.0, // combined rush + rec 200+ yards

  // Game-threshold bonuses (binary per-game flags)
  bonus_pass_cmp_25: 0.0,  // 25+ completions in a game
  bonus_rush_att_20: 0.0,  // 20+ rush attempts in a game

  // Big-play TD / completion bonuses (off by default)
  bonus_pass_td_40p: 0.0,  // bonus pts per 40+ yard passing TD
  bonus_pass_td_50p: 0.0,  // bonus pts per 50+ yard passing TD
  bonus_pass_cmp_40p: 0.0, // bonus pts per 40+ yard completion
  bonus_rush_td_40p: 0.0,  // bonus pts per 40+ yard rushing TD
  bonus_rush_td_50p: 0.0,  // bonus pts per 50+ yard rushing TD
  bonus_rec_td_40p: 0.0,   // bonus pts per 40+ yard receiving TD
  bonus_rec_td_50p: 0.0,   // bonus pts per 50+ yard receiving TD
  bonus_rec_40p: 0.0,      // bonus pts per 40+ yard reception
  bonus_rush_40p: 0.0,     // bonus pts per 40+ yard rush
  // Defense/ST big-play bonuses
  bonus_def_fum_td_50p: 0.0, // 50+ yard fumble return TD
  bonus_def_int_td_50p: 0.0, // 50+ yard INT return TD

  // IDP — off by default (most leagues don't use IDP)
  idp_tkl: 0.0,
  idp_tkl_solo: 0.0,
  idp_tkl_ast: 0.0,
  idp_tkl_loss: 0.0,
  idp_sack: 0.0,
  idp_sack_yd: 0.0,
  idp_int: 0.0,
  idp_int_ret_yd: 0.0,
  idp_int_td: 0.0,
  idp_ff: 0.0,
  idp_fr: 0.0,
  idp_fr_yd: 0.0,
  idp_fr_td: 0.0,
  idp_def_td: 0.0,     // generic defensive TD
  idp_pd: 0.0,
  idp_qbhit: 0.0,
  idp_safety: 0.0,
  idp_blk_kick: 0.0,
  // IDP threshold bonuses
  bonus_sack_2p: 0.0,      // 2+ sack game bonus
  bonus_tkl_10p: 0.0,      // 10+ tackle game bonus
  idp_pass_def_3p: 0.0,    // 3+ pass deflections bonus

  // Kicker — off by default
  fgm: 0.0,
  fgm_0_19: 0.0,
  fgm_20_29: 0.0,
  fgm_30_39: 0.0,
  fgm_0_39: 0.0,
  fgm_40_49: 0.0,
  fgm_50_59: 0.0,
  fgm_60p: 0.0,
  fgm_50p: 0.0,           // Sleeper: any 50+ yard make
  fgmiss_50p: 0.0,        // Sleeper: any 50+ yard miss
  fgmiss: 0.0,
  fgmiss_0_19: 0.0,
  fgmiss_20_29: 0.0,
  fgmiss_30_39: 0.0,
  fgmiss_0_39: 0.0,
  fgmiss_40_49: 0.0,
  fgmiss_50_59: 0.0,
  fgmiss_60p: 0.0,
  xpm: 0.0,
  xpmiss: 0.0,
  fgm_yds: 0.0,          // pts per FG yard
  fgm_yds_over_30: 0.0,  // pts per FG yard beyond 30

  // Team Defense / DST — off by default
  def_td: 0.0,
  def_2pt: 0.0,
  def_1pt_safe: 0.0,
  def_int_td: 0.0,
  def_fum_td: 0.0,
  def_ff: 0.0,
  def_3_and_out: 0.0,
  def_4_and_stop: 0.0,
  def_forced_punts: 0.0,
  def_pass_def: 0.0,
  def_st_tkl_solo: 0.0,
  def_st_td: 0.0,         // D/ST special-teams TD (return or blocked kick)
  def_st_ff: 0.0,         // D/ST forced fumble on a kick
  def_st_fum_rec: 0.0,    // D/ST fumble recovery on a kick
  def_kr_yd: 0.0,
  def_pr_yd: 0.0,
  sack: 0.0,              // team DST sack (distinct from idp_sack)
  sack_half: 0.0,         // half-sack scoring unit
  sack_yd: 0.0,           // team DST sack yards
  int: 0.0,               // team DST interception
  int_ret_yd: 0.0,        // team DST INT return yards
  safe: 0.0,              // team DST safety
  tkl: 0.0,               // team DST tackles
  tkl_solo: 0.0,
  tkl_ast: 0.0,
  tkl_3: 0.0,             // every 3 total tackles
  tkl_5: 0.0,             // every 5 total tackles
  tkl_loss: 0.0,
  qb_hit: 0.0,            // team DST QB hit
  def_kr_yd_10: 0.0,      // every 10 kickoff return yards
  def_kr_yd_25: 0.0,      // every 25 kickoff return yards
  def_pr_yd_10: 0.0,      // every 10 punt return yards
  def_pr_yd_25: 0.0,      // every 25 punt return yards
  pts_allow: 0.0,         // per-point-allowed (rate; mutually exclusive with tier brackets)
  pts_allow_0: 0.0,
  pts_allow_1_6: 0.0,
  pts_allow_7_13: 0.0,
  pts_allow_14_17: 0.0,
  pts_allow_18_21: 0.0,
  pts_allow_22_27: 0.0,
  pts_allow_14_20: 0.0,
  pts_allow_21_27: 0.0,
  pts_allow_28_34: 0.0,
  pts_allow_35_45: 0.0,
  pts_allow_46p: 0.0,
  pts_allow_35p: 0.0,
  yds_allow: 0.0,         // per-yard-allowed (rate)
  yds_allow_0_100: 0.0,
  yds_allow_100_199: 0.0,
  yds_allow_200_299: 0.0,
  yds_allow_300_349: 0.0,
  yds_allow_350_399: 0.0,
  yds_allow_400_449: 0.0,
  yds_allow_450_499: 0.0,
  yds_allow_500_549: 0.0,
  yds_allow_550p: 0.0,
};

const ROUND_2 = (value) => Math.round(value * 100) / 100;

function normalizePosition(position) {
  const pos = String(position ?? '').toUpperCase();
  if (pos === 'DST' || pos === 'D/ST') return 'DEF';
  if (['DE', 'DT'].includes(pos)) return 'DL';
  if (['CB', 'S', 'SS', 'FS'].includes(pos)) return 'DB';
  if (['ILB', 'OLB'].includes(pos)) return 'LB';
  return pos;
}

export function getFlatScoringSettings(scoring) {
  if (!scoring) return { ...DEFAULT_SCORING };
  const base = scoring.settings && typeof scoring.settings === 'object'
    ? scoring.settings
    : scoring;
  return { ...DEFAULT_SCORING, ...base };
}

export function getPositionScoringSettings(scoring, position = null) {
  const flat = getFlatScoringSettings(scoring);
  const pos = normalizePosition(position);
  const overrides = scoring?.positionOverrides?.[pos] ?? {};
  return { ...flat, ...overrides };
}

// Per-row scoring reads the same merged settings for every row of a position,
// so they are built once per scoring object and position. Scoring objects are
// never edited in place (profiles are rebuilt), so the object is a safe key.
const POSITION_SETTINGS_CACHE = new WeakMap();
const DEFAULT_SCORING_KEY = {};

function getCachedPositionScoringSettings(scoring, position) {
  const key = scoring && typeof scoring === 'object' ? scoring : DEFAULT_SCORING_KEY;
  let byPosition = POSITION_SETTINGS_CACHE.get(key);
  if (!byPosition) {
    byPosition = new Map();
    POSITION_SETTINGS_CACHE.set(key, byPosition);
  }
  const pos = normalizePosition(position);
  let merged = byPosition.get(pos);
  if (!merged) {
    merged = getPositionScoringSettings(scoring, position);
    byPosition.set(pos, merged);
  }
  return merged;
}

export function normalizeScoringProfile(scoring, provider = 'sleeper') {
  const flat = getFlatScoringSettings(scoring);
  const normalizedProvider = scoring?.provider ?? provider;
  return {
    ...flat,
    provider: normalizedProvider,
    settings: flat,
    positionOverrides: scoring?.positionOverrides ?? {},
    sourceMeta: scoring?.sourceMeta ?? null,
  };
}

function getAppliedFantasyPoints(stats) {
  const value = stats?._fantasyPoints ?? stats?.fantasy_points ?? stats?.appliedTotal;
  if (Number.isFinite(Number(value))) return Number(value);

  const contributions = stats?._fantasyContributions;
  if (!contributions || typeof contributions !== 'object') return null;

  let total = 0;
  let hasContribution = false;
  for (const points of Object.values(contributions)) {
    const numeric = Number(points);
    if (!Number.isFinite(numeric)) continue;
    total += numeric;
    hasContribution = true;
  }

  return hasContribution ? total : null;
}

// Stat keys that Sleeper uses, mapped to our scoring setting keys
// (Most are 1:1; entries with different keys use explicit mapping)
export const STAT_TO_SCORING_KEY = {
  // Passing
  pass_yd: 'pass_yd',
  pass_td: 'pass_td',
  pass_int: 'pass_int',
  pass_int_td: 'pass_int_td',  // pick 6 thrown
  int_ret_td: 'pass_int_td',   // Sleeper scoring_settings alternate key
  pass_2pt: 'pass_2pt',
  pass_sack: 'pass_sack',
  pass_cmp: 'pass_cmp',
  pass_att: 'pass_att',
  pass_inc: 'pass_inc',
  pass_fd: 'pass_fd',
  // Rushing
  rush_yd: 'rush_yd',
  rush_td: 'rush_td',
  rush_2pt: 'rush_2pt',
  rush_fd: 'rush_fd',
  rush_att: 'rush_att',
  // NOTE: bonus_rush_att is position-specific (RB only) — handled in calcPoints position block
  // Receiving
  rec: 'rec',
  rec_yd: 'rec_yd',
  rec_td: 'rec_td',
  rec_2pt: 'rec_2pt',
  rec_fd: 'rec_fd',
  // Tiered reception bonuses
  rec_0_4:   'rec_0_4',
  rec_5_9:   'rec_5_9',
  rec_10_19: 'rec_10_19',
  rec_20_29: 'rec_20_29',
  rec_30_39: 'rec_30_39',
  // NOTE: bonus_rec_te/rb/wr are position-specific — handled in calcPoints position block
  // Misc / Fumbles / ST
  fum: 'fum',
  fum_lost: 'fum_lost',
  fum_rec: 'fum_rec',
  fum_ret_td: 'fum_ret_td',
  fum_rec_td: 'fum_ret_td',    // Sleeper alternate key
  st_td: 'st_td',
  ret_td: 'ret_td',
  kr_td: 'kr_td',
  pr_td: 'pr_td',
  blk_kick: 'blk_kick',
  blk_kick_ret_td: 'blk_kick_ret_td',
  kr_yd: 'kr_yd',
  pr_yd: 'pr_yd',
  st_tkl_solo: 'st_tkl_solo',
  st_ff: 'st_ff',
  st_fum_rec: 'st_fum_rec',
  blk_kick_ret_yd: 'blk_kick_ret_yd',
  fg_ret_yd: 'fg_ret_yd',
  fum_ret_yd: 'fum_ret_yd',
  // NOTE: bonus_fd_* are position-specific — handled in calcPoints position block
  // Yardage-milestone bonuses
  bonus_pass_yd_300: 'bonus_pass_yd_300',
  bonus_pass_yd_400: 'bonus_pass_yd_400',
  bonus_rush_yd_100: 'bonus_rush_yd_100',
  bonus_rush_yd_200: 'bonus_rush_yd_200',
  bonus_rec_yd_100:  'bonus_rec_yd_100',
  bonus_rec_yd_200:  'bonus_rec_yd_200',
  bonus_rush_rec_yd_100: 'bonus_rush_rec_yd_100',
  bonus_rush_rec_yd_200: 'bonus_rush_rec_yd_200',
  // Game-threshold bonuses
  bonus_pass_cmp_25: 'bonus_pass_cmp_25',
  bonus_rush_att_20: 'bonus_rush_att_20',
  // Big-play TD / completion bonuses — Sleeper weekly stat key → scoring setting key
  pass_td_40p:  'bonus_pass_td_40p',
  pass_td_50p:  'bonus_pass_td_50p',
  pass_cmp_40p: 'bonus_pass_cmp_40p',
  rush_td_40p:  'bonus_rush_td_40p',
  rush_td_50p:  'bonus_rush_td_50p',
  rec_td_40p:   'bonus_rec_td_40p',
  rec_td_50p:   'bonus_rec_td_50p',
  rec_40p:      'bonus_rec_40p',
  rush_40p:     'bonus_rush_40p',
  bonus_def_fum_td_50p: 'bonus_def_fum_td_50p',
  bonus_def_int_td_50p: 'bonus_def_int_td_50p',
  // IDP
  idp_tkl: 'idp_tkl',
  idp_tkl_solo: 'idp_tkl_solo',
  idp_tkl_ast: 'idp_tkl_ast',
  idp_tkl_loss: 'idp_tkl_loss',
  idp_sack: 'idp_sack',
  idp_sack_yd: 'idp_sack_yd',
  idp_int: 'idp_int',
  idp_int_ret_yd: 'idp_int_ret_yd',
  idp_int_td: 'idp_int_td',
  idp_ff: 'idp_ff',
  idp_fr: 'idp_fr',
  idp_fum_rec: 'idp_fr',          // Sleeper alternate key
  idp_fr_yd: 'idp_fr_yd',
  idp_fum_ret_yd: 'idp_fr_yd',    // Sleeper alternate key
  idp_fr_td: 'idp_fr_td',
  idp_def_td: 'idp_def_td',
  idp_pd: 'idp_pd',
  idp_pass_def: 'idp_pd',         // Sleeper alternate weekly stat key
  idp_qbhit: 'idp_qbhit',
  idp_qb_hit: 'idp_qbhit',        // Sleeper alternate weekly stat key
  idp_safety: 'idp_safety',
  idp_safe: 'idp_safety',          // Sleeper alternate key
  idp_blk_kick: 'idp_blk_kick',
  bonus_sack_2p: 'bonus_sack_2p',
  bonus_tkl_10p: 'bonus_tkl_10p',
  idp_pass_def_3p: 'idp_pass_def_3p',
  // Kicker
  fgm: 'fgm',
  fgm_0_19: 'fgm_0_19',
  fgm_20_29: 'fgm_20_29',
  fgm_30_39: 'fgm_30_39',
  fgm_0_39: 'fgm_0_39',
  fgm_40_49: 'fgm_40_49',
  fgm_50_59: 'fgm_50_59',
  fgm_60p: 'fgm_60p',
  fgm_50p: 'fgm_50p',
  fgmiss_50p: 'fgmiss_50p',
  fgmiss: 'fgmiss',
  fgmiss_0_19: 'fgmiss_0_19',
  fgmiss_20_29: 'fgmiss_20_29',
  fgmiss_30_39: 'fgmiss_30_39',
  fgmiss_0_39: 'fgmiss_0_39',
  fgmiss_40_49: 'fgmiss_40_49',
  fgmiss_50_59: 'fgmiss_50_59',
  fgmiss_60p: 'fgmiss_60p',
  xpm: 'xpm',
  xpmiss: 'xpmiss',
  fgm_yds: 'fgm_yds',
  fgm_yds_over_30: 'fgm_yds_over_30',
  // Team Defense / DST
  def_td: 'def_td',
  def_2pt: 'def_2pt',
  def_1pt_safe: 'def_1pt_safe',
  def_int_td: 'def_int_td',
  def_fum_td: 'def_fum_td',
  def_ff: 'def_ff',
  def_3_and_out: 'def_3_and_out',
  def_4_and_stop: 'def_4_and_stop',
  def_forced_punts: 'def_forced_punts',
  def_pass_def: 'def_pass_def',
  def_st_tkl_solo: 'def_st_tkl_solo',
  def_st_td: 'def_st_td',
  def_st_ff: 'def_st_ff',
  def_st_fum_rec: 'def_st_fum_rec',
  // Sleeper's D/ST forced fumble is plain `ff` on the team's stat line.
  ff: 'def_ff',
  def_kr_yd: 'def_kr_yd',
  def_pr_yd: 'def_pr_yd',
  sack: 'sack',
  sack_half: 'sack_half',
  sack_yd: 'sack_yd',
  int: 'int',
  int_ret_yd: 'int_ret_yd',
  safe: 'safe',
  tkl: 'tkl',
  tkl_solo: 'tkl_solo',
  tkl_ast: 'tkl_ast',
  tkl_3: 'tkl_3',
  tkl_5: 'tkl_5',
  tkl_loss: 'tkl_loss',
  qb_hit: 'qb_hit',
  def_kr_yd_10: 'def_kr_yd_10',
  def_kr_yd_25: 'def_kr_yd_25',
  def_pr_yd_10: 'def_pr_yd_10',
  def_pr_yd_25: 'def_pr_yd_25',
  pts_allow: 'pts_allow',
  pts_allow_0: 'pts_allow_0',
  pts_allow_1_6: 'pts_allow_1_6',
  pts_allow_7_13: 'pts_allow_7_13',
  pts_allow_14_17: 'pts_allow_14_17',
  pts_allow_18_21: 'pts_allow_18_21',
  pts_allow_22_27: 'pts_allow_22_27',
  pts_allow_14_20: 'pts_allow_14_20',
  pts_allow_21_27: 'pts_allow_21_27',
  pts_allow_28_34: 'pts_allow_28_34',
  pts_allow_35_45: 'pts_allow_35_45',
  pts_allow_46p: 'pts_allow_46p',
  pts_allow_35p: 'pts_allow_35p',
  yds_allow: 'yds_allow',
  yds_allow_0_100: 'yds_allow_0_100',
  yds_allow_100_199: 'yds_allow_100_199',
  yds_allow_200_299: 'yds_allow_200_299',
  yds_allow_300_349: 'yds_allow_300_349',
  yds_allow_350_399: 'yds_allow_350_399',
  yds_allow_400_449: 'yds_allow_400_449',
  yds_allow_450_499: 'yds_allow_450_499',
  yds_allow_500_549: 'yds_allow_500_549',
  yds_allow_550p: 'yds_allow_550p',
};

let statScoringEntries = null;
function getStatScoringEntries() {
  statScoringEntries ??= Object.entries(STAT_TO_SCORING_KEY);
  return statScoringEntries;
}

// ── Core calculation ──────────────────────────────────────────────────────────

/**
 * Calculate fantasy points for a single game/week stats object.
 * @param {Object} stats - Sleeper stat object for one player one week
 * @param {Object} scoring - Scoring settings (merged with DEFAULT_SCORING)
 * @param {string|null} position - Player position for position-specific bonuses
 * @returns {number} Fantasy points (rounded to 2 decimal places)
 */
function calcPointsWithSettings(stats, settings, position = null) {
  if (!stats) return 0;
  const appliedTotal = getAppliedFantasyPoints(stats);
  if (appliedTotal != null) return ROUND_2(appliedTotal);

  const positionSettings = getCachedPositionScoringSettings(settings, position);
  let pts = 0;

  let hasRawStats = false;
  // Sleeper scores IDP stats for whoever records them — a receiver's tackle
  // after an interception earns the league's solo-tackle points (checked
  // against Sleeper's awarded totals).
  for (const [statKey, scoringKey] of getStatScoringEntries()) {
    const statVal = stats[statKey];
    if (!statVal) continue;
    hasRawStats = true;
    if (positionSettings[scoringKey]) {
      pts += statVal * positionSettings[scoringKey];
    }
  }

  // Position-specific bonuses (require position context)
  if (position) {
    // Per-reception bonuses by position. Sleeper's line carries its own count
    // (`bonus_rec_wr` for a two-way player listed at DB who caught passes), so
    // that wins; otherwise the roster position decides.
    const recBonusKeys = ['bonus_rec_te', 'bonus_rec_rb', 'bonus_rec_wr'];
    if (recBonusKeys.some((key) => stats[key] != null)) {
      recBonusKeys.forEach((key) => { if (stats[key] && positionSettings[key]) pts += stats[key] * positionSettings[key]; });
    } else if (stats.rec) {
      if (position === 'TE' && positionSettings.bonus_rec_te) pts += stats.rec * positionSettings.bonus_rec_te;
      if (position === 'RB' && positionSettings.bonus_rec_rb) pts += stats.rec * positionSettings.bonus_rec_rb;
      if (position === 'WR' && positionSettings.bonus_rec_wr) pts += stats.rec * positionSettings.bonus_rec_wr;
    }
    // Per-carry bonus (RBs only)
    if (position === 'RB' && positionSettings.bonus_rush_att && stats.rush_att) {
      pts += stats.rush_att * positionSettings.bonus_rush_att;
    }
    // Position-specific first down bonuses
    // Position first-down bonuses count every first down the player earned,
    // passing, rushing, or receiving (Sleeper's `bonus_fd_te` for a tight end
    // with one catch and one run for a first down is 2). Sleeper's own count
    // on the stat line wins when it is there.
    const fdBonusKeys = ['bonus_fd_qb', 'bonus_fd_rb', 'bonus_fd_wr', 'bonus_fd_te'];
    if (fdBonusKeys.some((key) => stats[key] != null)) {
      fdBonusKeys.forEach((key) => { if (stats[key] && positionSettings[key]) pts += stats[key] * positionSettings[key]; });
    } else {
      const fdKey = { QB: 'bonus_fd_qb', RB: 'bonus_fd_rb', WR: 'bonus_fd_wr', TE: 'bonus_fd_te' }[position];
      if (fdKey && positionSettings[fdKey]) {
        pts += ((stats.pass_fd ?? 0) + (stats.rush_fd ?? 0) + (stats.rec_fd ?? 0)) * positionSettings[fdKey];
      }
    }
  }

  // Fallback: a line with no raw stats at all, only Sleeper's pre-computed
  // points. A real line that nets to exactly 0 (a missed field goal against
  // two extra points) stays 0.
  if (pts === 0 && !hasRawStats) {
    const rec = positionSettings.rec ?? 1.0;
    if (rec >= 1.0 && stats.pts_ppr != null)      return ROUND_2(stats.pts_ppr);
    if (rec >= 0.5 && stats.pts_half_ppr != null)  return ROUND_2(stats.pts_half_ppr);
    if (stats.pts_std != null)                     return ROUND_2(stats.pts_std);
    if (stats.pts_ppr != null)                     return ROUND_2(stats.pts_ppr);
  }

  return ROUND_2(pts);
}

export function calcPoints(stats, scoring, position = null) {
  return calcPointsWithSettings(stats, scoring ?? DEFAULT_SCORING, position);
}

export function createPointsCalculator(scoring) {
  const settings = scoring ?? DEFAULT_SCORING;
  return (stats, position = null) => calcPointsWithSettings(stats, settings, position);
}

/**
 * Calculate season total fantasy points from an array of weekly stat objects.
 * @param {Object[]} weeks - Array of weekly stat objects
 * @param {Object} scoring - Scoring settings
 * @returns {number} Season total fantasy points
 */
export function calcSeasonPoints(weeks, scoring, position = null) {
  if (!weeks?.length) return 0;
  return weeks.reduce((sum, week) => sum + calcPoints(week, scoring, position), 0);
}

/**
 * Calculate points from an already-aggregated season stats object.
 * @param {Object} seasonStats - Aggregated stats object (summed across weeks)
 * @param {Object} scoring - Scoring settings
 * @returns {number} Season total fantasy points
 */
export function calcPointsFromTotals(seasonStats, scoring, position = null) {
  return calcPoints(seasonStats, scoring, position);
}

// ── Preset helpers ────────────────────────────────────────────────────────────

export function applyPreset(preset, currentSettings) {
  const presetRec = SCORING_PRESETS[preset]?.rec ?? 1.0;
  return { ...currentSettings, rec: presetRec };
}

export function detectPreset(scoring) {
  const merged = getFlatScoringSettings(scoring);
  if (merged.rec === 1.0) return 'ppr';
  if (merged.rec === 0.5) return 'half_ppr';
  if (merged.rec === 0.0) return 'standard';
  return 'custom';
}

// ── Sleeper league scoring import ─────────────────────────────────────────────

// Some scoring_settings keys from the league endpoint differ from weekly stat keys.
// Map scoring_settings key → our internal key where they diverge.
const SCORING_SETTINGS_ALIASES = {
  idp_qb_hit:     'idp_qbhit',
  idp_pass_def:   'idp_pd',
  idp_fum_rec:    'idp_fr',
  idp_fum_ret_yd: 'idp_fr_yd',
  idp_safe:       'idp_safety',  // Sleeper scoring_settings uses idp_safe
  fum_rec_td:     'fum_ret_td',  // Sleeper scoring_settings uses fum_rec_td
  ff:             'def_ff',      // Sleeper scoring_settings: D/ST forced fumble
  int_ret_td:     'pass_int_td', // Sleeper scoring_settings key for Pick 6 Thrown
  // Sleeper's `rush_att` setting is points per carry for every position (a
  // quarterback's runs earn it too), so it stays `rush_att`, not the RB-only
  // `bonus_rush_att`.
  // Big-play bonuses: Sleeper scoring_settings omits the bonus_ prefix (e.g. pass_td_40p)
  // but our internal key and calcPoints lookup uses the bonus_ prefix form.
  pass_td_40p:  'bonus_pass_td_40p',
  pass_td_50p:  'bonus_pass_td_50p',
  pass_cmp_40p: 'bonus_pass_cmp_40p',
  rush_td_40p:  'bonus_rush_td_40p',
  rush_td_50p:  'bonus_rush_td_50p',
  rec_td_40p:   'bonus_rec_td_40p',
  rec_td_50p:   'bonus_rec_td_50p',
  rec_40p:      'bonus_rec_40p',
  rush_40p:     'bonus_rush_40p',
};

/**
 * Convert a Sleeper league's scoring_settings object to our scoring format.
 * Handles cases where scoring_settings key names differ from weekly stat key names.
 */
export function importLeagueScoring(leagueScoringSettings) {
  if (!leagueScoringSettings) return {};
  const result = {};
  for (const [key, val] of Object.entries(leagueScoringSettings)) {
    const internalKey = SCORING_SETTINGS_ALIASES[key] ?? key;
    // Accept keys that are stat-scoring keys OR any key in DEFAULT_SCORING
    // (covers position-specific bonuses like bonus_rec_te that aren't stat keys)
    if (internalKey in STAT_TO_SCORING_KEY || internalKey in DEFAULT_SCORING) {
      result[internalKey] = val;
    }
  }
  return result;
}

// ── Recent form ───────────────────────────────────────────────────────────────

/**
 * Get the last N weeks of fantasy points for a player.
 * @param {Object[]} weeks - Array of weekly stat objects (with .week property)
 * @param {Object} scoring
 * @param {number} n - Number of recent weeks
 * @returns {{ week: number, pts: number }[]}
 */
export function getRecentForm(weeks, scoring, n = 4, position = null) {
  if (!weeks?.length) return [];
  const sorted = [...weeks].sort((a, b) => b.week - a.week).slice(0, n);
  return sorted.map(w => ({ week: w.week, pts: calcPoints(w, scoring, position) }));
}

/**
 * Compute average fantasy points over recent weeks.
 */
export function getRecentAvg(weeks, scoring, n = 4, position = null) {
  const form = getRecentForm(weeks, scoring, n, position);
  if (!form.length) return 0;
  return Math.round((form.reduce((s, w) => s + w.pts, 0) / form.length) * 10) / 10;
}
