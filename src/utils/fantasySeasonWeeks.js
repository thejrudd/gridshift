// Resolves the last NFL week a connected fantasy league actually plays a
// matchup in. Fantasy views must never score or display weeks past this
// boundary — a 17-week league has no week 18 matchup, so week 18 NFL
// production is not fantasy production for that league.

function positiveInteger(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : null;
}

function getNflSeasonWeekCount(league) {
  const season = Number(league?.season);
  return Number.isFinite(season) && season < 2021 ? 17 : 18;
}

// Sleeper reports the bracket size rather than a round count. Byes still
// consume a round, so the round count is the bracket depth for the seeded
// field (6 teams -> 3 rounds, the same as an 8-team bracket).
function getPlayoffRoundCount(settings) {
  const teams = positiveInteger(settings?.playoff_teams);
  if (!teams || teams < 2) return null;
  const rounds = Math.ceil(Math.log2(teams));

  // playoff_round_type: 0 = one week per round, 1 = two-week championship,
  // 2 = two weeks per round.
  const roundType = Number(settings?.playoff_round_type);
  if (roundType === 2) return rounds * 2;
  if (roundType === 1) return rounds + 1;
  return rounds;
}

function getPlayoffEndWeek(settings) {
  const playoffStart = positiveInteger(settings?.playoff_week_start);
  if (!playoffStart) return null;
  const rounds = getPlayoffRoundCount(settings);
  return rounds ? playoffStart + rounds - 1 : playoffStart;
}

/**
 * Resolve the active matchup week reported by a Sleeper league snapshot.
 * `last_scored_leg` is the most recently completed week, so the active week
 * is the following leg while the league is in season. Some snapshots expose
 * the active leg directly; prefer that when available.
 */
export function getFantasyLeagueCurrentWeek(league) {
  const settings = league?.settings ?? {};
  const directWeek = [settings.leg, settings.week, league?.leg, league?.week]
    .map(positiveInteger)
    .find((value) => value != null);
  if (directWeek != null) return directWeek;

  const lastScoredLeg = Number(settings.last_scored_leg);
  return Number.isFinite(lastScoredLeg) && lastScoredLeg >= 0
    ? Math.floor(lastScoredLeg) + 1
    : null;
}

/**
 * True when Sleeper reports the NFL playoffs or the offseason. Its week then
 * does not count regular-season weeks (the playoffs restart at 1), so it must
 * never set a regular-season league's week.
 */
export function isOutsideNflRegularSeason(state) {
  return state?.season_type === 'post' || state?.season_type === 'off';
}

/**
 * Resolve Sleeper's live NFL week for a selected league season, or null when
 * the state has no regular-season week for it.
 * `leg` is the fantasy-relevant regular-season week; `display_week` is a UI
 * hint and can intentionally differ from the current NFL week.
 */
export function getSleeperCurrentWeek(state, season = null) {
  if (isOutsideNflRegularSeason(state)) return null;

  const stateSeason = state?.league_season ?? state?.season;
  if (
    season != null
    && stateSeason != null
    && String(stateSeason) !== String(season)
  ) return null;

  return [state?.leg, state?.week]
    .map(positiveInteger)
    .find((value) => value != null) ?? null;
}

// True once the NFL regular season of the selected league has been played.
// `off` can also describe the months before a season, so it needs the start date.
function isLeagueSeasonOver(state, season, nowMs) {
  const stateSeason = state?.league_season ?? state?.season;
  if (season == null || stateSeason == null || String(stateSeason) !== String(season)) return false;
  if (state.season_type === 'post') return true;
  return state.season_type === 'off' && Date.parse(state.season_start_date ?? '') < nowMs;
}

/**
 * Resolve the current fantasy week for a selected league.
 *
 * Sleeper's live NFL state is the authority for the active season. The league
 * snapshot remains the fallback for historical seasons, the NFL playoffs and
 * offseason, and a temporary state endpoint failure. Keeping that fallback here means callers do not
 * each have to decide whether a live week belongs to the selected season.
 *
 * Once the league's season is over, its last week is the answer. The browser
 * can hold a league snapshot saved months earlier, so its own week is not
 * proof of the final one.
 */
export function getFantasyCurrentWeek({ state = null, league = null, season = null, nowMs = Date.now() } = {}) {
  const liveWeek = getSleeperCurrentWeek(state, season);
  if (liveWeek != null) return liveWeek;
  if (league && isLeagueSeasonOver(state, season ?? league.season, nowMs)) return getFantasyLeagueMaxWeek(league);
  return getFantasyLeagueCurrentWeek(league);
}

/**
 * Resolve the week Fantasy Matchups opens on. Sleeper moves `week` and `leg`
 * forward as soon as the last game ends, but keeps `display_week` on the
 * finished week while people still look at its results.
 */
export function getFantasyDisplayWeek({ state = null, currentWeek = null, season = null } = {}) {
  const current = positiveInteger(currentWeek);
  if (current == null || getSleeperCurrentWeek(state, season) !== current) return current;
  const display = positiveInteger(state?.display_week);
  return display != null && display < current ? display : current;
}

/**
 * True while a playoff week should wait behind the finished week: Sleeper has
 * not decided every opponent, and none of the week's games has kicked off.
 */
export function isPlayoffWeekUndecided(rows, weekSchedule = null, nowMs = Date.now()) {
  if (!(rows ?? []).some((row) => row?.playoffOpponentPending === true)) return false;
  return !Object.values(weekSchedule ?? {}).some((entry) => Date.parse(entry?.kickoff ?? '') <= nowMs);
}

export function getFantasyLeagueMaxWeek(league) {
  const seasonWeekCount = getNflSeasonWeekCount(league);
  if (!league) return seasonWeekCount;

  const settings = league.settings ?? {};
  // The playoff bracket sets the last fantasy week.
  const explicit = getPlayoffEndWeek(settings);
  if (!explicit) return seasonWeekCount;

  return Math.min(explicit, seasonWeekCount);
}

export default getFantasyLeagueMaxWeek;
