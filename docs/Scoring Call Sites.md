# Scoring Call Sites

When making any change to scoring logic (new fields in `DEFAULT_SCORING`/`STAT_TO_SCORING_KEY`, position bonuses, new Sleeper stat keys), audit every location in this checklist:

## Core Engine (update first)

| File | What to check |
|---|---|
| `src/utils/scoringEngine.js` — `DEFAULT_SCORING` | Add new scoring field with `0.0` default |
| `src/utils/scoringEngine.js` — `STAT_TO_SCORING_KEY` | Map Sleeper weekly stat key → scoring key; add alias keys for variants |
| `src/utils/scoringEngine.js` — `SCORING_SETTINGS_ALIASES` | Map Sleeper `scoring_settings` key → internal key when they differ |
| `src/utils/scoringEngine.js` — `getFlatScoringSettings` / `getPositionScoringSettings` | Keep flat Sleeper reads valid while applying position overrides during calculation |
| `src/utils/scoringEngine.js` — `calcPoints` position block | Add position-specific bonus handling |
| `src/context/SleeperContext.jsx` | Verify startup re-derives from `league.scoring_settings` via `importLeagueScoring` or `normalizeScoringProfile` |

## Sleeper Parity (verified)

`calcPoints()` reproduces the points Sleeper awarded exactly for 132,147
rostered player-weeks: 38 sampled leagues with distinct scoring (2025 season)
plus the maintainer's leagues (2025, 2026 weeks 1–9). Rules that parity needed:

- Sleeper pays IDP stats to whoever records them (a receiver's tackle after an
  interception earns the league's tackle points). There is no IDP position
  gate.
- Sleeper's `rush_att` setting is per carry for every position; it is not
  aliased to the RB-only `bonus_rush_att`.
- Position bonuses: Sleeper's own `bonus_rec_*` / `bonus_fd_*` counts on the
  stat line win (a two-way player listed at DB earns `bonus_rec_wr`). Without
  them, first-down bonuses count passing, rushing and receiving first downs.
- `fgm_50p` / `fgmiss_50p` are scored alongside the 10-yard bands.
- The `pts_ppr` / `pts_std` fallback applies only to a line with no raw stats;
  a real line that nets to 0 stays 0.
- A player's return TD is Sleeper's `st_td`; the GridShift-only `ret_td`
  defaults to 0 because Sleeper leagues never list it.

Live estimates emit Sleeper's keys per play wherever a play can carry them:
`fgm_*` / `fgmiss_*` distance bands (plus `_50p`), `rec_0_4` … `rec_40p`
per catch, `pass_int_td`, and the team defense's `fum_rec`, `tkl_loss` and
`def_4_and_stop`. Game totals (`pts_allow_*`, `yds_allow_*`) and solo/assisted
tackle splits arrive through reconciliation with Sleeper's stat line.

## Live Provider Play And Reconciliation Boundary

Fantasy Live and Statistics Scores share the canonical provider semantics in
`src/utils/playByPlay/normalizePlay.js`,
`src/utils/nflPlays/playNarrative.js`, and
`src/utils/playByPlay/playStatDelta.js`. Keep this boundary aligned with the
scoring engine when adding or changing a stat key:

- `parseDefensiveActors()` may emit an IDP role only when the provider's
  narrative explicitly names that role and the resolved defense team supports
  the attribution. A defender merely mentioned in a description is not a
  fantasy event.
- `buildPlayStatDelta()` must emit the same Sleeper stat keys that
  `calcPoints()` consumes, including IDP tackles, sacks, interceptions, forced
  fumbles, recoveries, pass defenses, quarterback hits, safeties, blocked kicks,
  and defensive touchdowns where the active scoring profile supports them.
- A tackle stays generic `idp_tkl` in the stat delta. `estimatePlayPoints()`
  prices it the league's way when the league does not pay `idp_tkl`, through
  `getPricedTackleKey(play, delta, settings, share)`: the player's own share
  from the gamebook's tackle group (`parseTackleShares`: a lone tackler and the
  first name of "(A, B)" are `idp_tkl_solo`; the second name of "(A, B)" and
  every name of "(A; B)" are `idp_tkl_ast`), carried on the match, the credit
  and the event as `tackleShare`. Without a share (a sack, a tackler only the
  narrative names) one stopper reads solo and several assisted. Each goes
  through `calcPoints()` with the player's position. The scoring-play card
  (`matchupPlayBreakdown.js`) passes `event.tackleShare` so it agrees. Without this a solo/assisted IDP league priced every
  tackle at 0 and the play never reached the feed. The estimate is display
  only; Sleeper's line settles the exact total through reconciliation.
- A starter explicitly named as a tackler on an interception return is matched
  to the original offense, even at an offensive roster position. Live play
  pricing and its points card score that explicit defensive action using the
  league's tackle rates without changing position gating on general stat lines.
- A passer who caught their own pass is one match with `selfCatch: true`.
  `buildPlayStatDelta()` adds the receiving line to the passing line, so every
  caller that builds a credit from a match (`livePlaysFeed.buildPlayEvents`,
  `playerSeason/playerSeasonGames.buildPlayerGame`) passes `selfCatch`.
- Intercepted passes count as an attempt and incompletion as well as an
  interception. A player explicitly named as a tackler after the opposing
  team's fumble recovery can also earn that tackle on their existing offensive
  play event; price and display the defensive credit separately from their
  position-specific offensive stats. Only the recovery-return tackle clause
  qualifies, and a negated snap earns no tackle.
- IDP credits follow the gamebook's own markers: the parenthetical after an
  incomplete pass names a pass defender (`idp_pd`), square brackets name a
  quarterback hit (`idp_qbhit`), and "(A, B)" is a shared stop like "(A; B)".
  A sack is also a tackle and a quarterback hit (`idp_tkl`, `idp_qbhit`),
  except a sack run out of bounds ("sacked ob") and a strip-sack, where only
  the defender bracketed after FUMBLES gets the hit
  (`isSackQuarterbackHit()`, weeks 1–10 of 2026: QB hit mismatches 67 → 23); a
  lone sacker, or a lone tackler stopping the carrier behind the line, also
  gets `idp_tkl_loss`. "Sack split by A and B" is `idp_sack: 0.5` each, with
  no tackle for loss — the way Sleeper's lines carry them; a spaced surname in
  the split ("K.Van Noy") is read whole.
- Penalty yards never count toward a player. On a play with an accepted
  penalty, rushing and receiving yards come from the narrative's
  `creditedYards` (short_text, the official credit), because the provider's
  `stat_yardage` nets the penalty in. A flag after the play (face mask,
  roughing, taunting) leaves the player the whole gain; an offensive foul
  during the play behind where it ended (holding, an illegal block) credits
  yards only to the spot of the foul ("ran for 8, holding enforced behind the
  run" credits 2; the provider reads -18). Checked against Sleeper's totals for
  every affected player in a week. The same credited yards decide a first down
  (`isFirstDownPlay()`: an automatic first down from a defensive flag is not
  the player's) and a fourth-down conversion (`isTurnoverOnDowns()`, shared
  with Statistics Scores' drives).
- A first down (`pass_fd`, `rush_fd`, `rec_fd`) needs the snap to end on a new
  first down and the player's gain to reach the line (`isFirstDownPlay()`,
  weeks 1–10 of 2026: first-down mismatches 159 → 4). A fourth down stopped
  short ends "1st and 10" for the other side and is no first down; a catch or
  run fumbled to the other side is none even when it reached the line; a
  touchdown is none (every touchdown row ends on down -1, and Sleeper's lines
  agree). A catch with laterals, or a fumble the offense kept, is measured over
  the whole snap (the provider's net).
- A snap a flag wiped out ("No Play") credits nothing; whether it was wiped
  out, and which flag stands, are read from the corrected version of a
  reversed play (`isWipedOut()` in `playStatDelta.js`, `authoritativeText`), so
  a replay that overturns the "No Play" restores the play's credits (weeks 3
  and 4 of 2026).
- A lineman who fumbles the snap is charged `fum` (and `fum_lost`) only; the
  player who fell on the loose snap and ran is credited the snap's net gain,
  never a loss (`credit.snapRun`). A muffed punt is the returner's `fum`
  (`fum_lost` when the kicking team recovered); a muffed kickoff is not.
- Team `def_4_and_stop` also counts a fourth down ended by a takeaway that was
  not returned for a touchdown (weeks 5 and 10 of 2026).
- The scoring-play hover (`buildPlayPointsBreakdown()` in
  `src/utils/matchupPlayBreakdown.js`) scores a play's stat delta through
  `buildFantasyScoringBreakdown()` with the player's position, and prices a
  generic tackle with the same `getPricedTackleKey()` as
  `estimatePlayPoints()`, so the card and the estimate never disagree.
- A touchdown row that carries its two-point try is scored as the touchdown;
  the try's passer, receiver or rusher get `pass_2pt` / `rec_2pt` /
  `rush_2pt` only when it succeeded (`credit.conversion` from the matcher).
  A fumble is charged to the ball carrier the gamebook names (`fum`, plus
  `fum_lost` when the other side recovered; `credit.fumble`), never inferred
  from the word "fumble". The run or catch on a fumble play is credited the
  compact text's yards (`narrative.creditedYards`, including a lost fumble's
  own row, `playKind: 'fumble'`), never the provider's `stat_yardage`, which
  on a lost fumble is the defense's return.
- For an identifiable completed pass followed by laterals, Fantasy Live's
  matcher supplies carrier-specific receiving yardage to `buildPlayStatDelta`;
  only the original receiver has a reception, only the final carrier earns
  a receiving touchdown, and the first down is the catcher's (Sleeper's lines,
  weeks 4–6 of 2026). A carrier run out of bounds ("pushed ob at"), one who
  scores (no spot), and a spaced surname ("A.St. Brown") are all read. On a lost fumble the recovery spot
  determines the final carrier's share; provider yardage can be the return.
  Unclear or penalty-adjusted splits fail closed
  while retaining a separately identifiable fumble.
- Team defenses score special teams through `buildTeamDefensePlayDelta()`'s
  `detail`: the receiving side's `def_kr_yd` / `def_pr_yd` (plus `def_st_td`
  and the kick-specific `kr_td` / `pr_td` when the returner scores), and the kicking
  side's `def_st_tkl_solo` (one tackler named), `def_st_ff`, `def_st_fum_rec`
  and `def_st_td` (`getKickCoverageCredit()`). The generic team-defense path
  does not run on an unblocked kick.
- Special teams follow Sleeper's own lines (checked against weeks 6–8 of
  2026): on a kickoff or punt (`isSpecialTeamsPlay()`), a lone coverage tackle
  is `st_tkl_solo` (a shared one is not credited), a forced fumble is
  `idp_ff` + `st_ff`, a recovery that changed hands (capital `RECOVERED by`)
  is `st_fum_rec` — the receiving side falling on its own muff or fumble earns
  nothing (11 of 11 in weeks 1–10) — and players at any position
  earn them, priced at their own position so IDP keys stay IDP-only. A kicker
  or punter who tackles the returner keeps the kick and adds `st_tkl_solo`. A
  returner's touchdown is `st_td` (plus the kick-specific `kr_td` / `pr_td`); the old
  GridShift-only `ret_td` fell back to a default of 6 in Sleeper leagues that
  score special-teams touchdowns at 0.
- A punt or kickoff the provider filed under a fumble slug
  (`fieldGeometry.isKickFiledUnderFumble()`: the standing gamebook text opens
  with the kick, no "No Play") is a kick for `isSpecialTeamsPlay()`,
  `isKickReturnPlay()`, the team resolution and the turnover chain, so its
  coverage unit earns special-teams keys and its team `def_st_*`, never
  `fum_rec`, `def_ff` or `def_4_and_stop` (weeks 4, 5, 6 and 9 of 2026:
  S.Neal, S.Fehoko, T.Dye, A.Huntington). The game clock keeps the slug
  reading (`isKickPossessionPlay`, `isTurnoverOnDowns` unchanged).
- A blocked kick is the defense's play: the blocker keeps `idp_blk_kick`, the
  team gets `blk_kick`, and a blocked kick returned for a score is `st_td` for
  the scorer and `def_st_td` (plus `blk_kick_ret_td`) for the team, not
  `def_td`.
- A team defense's `def_td` requires the defense to have scored: an
  interception, a fumble the gamebook shows changing hands (capital
  `RECOVERED by`), or a blocked kick. Every passing touchdown used to credit
  the defense that allowed it. `def_ff` requires a defender who forced the
  fumble. A summary-only "fumble return touchdown" row cannot tell an
  offensive end-zone recovery from a defensive one and credits no defense.
- Takeaways follow the gamebook's turnover chain (`parseTurnoverChain`) and
  Sleeper's team lines (weeks 1–9 of 2026): `int` and `int_ret_yd` (every
  return, not only a score) to the side that picked it off; `fum_rec` and
  `fum_ret_yd` only when the recovering side is not the side that fumbled —
  falling on your own side's fumble earns no `fum_rec` and no `idp_fr`;
  `def_ff` only for a force by the side that was on defense, because Sleeper
  files a force by the offense after a turnover as `ff_misc` (scored by no
  league). When the offense takes the ball back on the same snap (a pick
  returned and fumbled to the passing team) its own team defense gets
  `fum_rec` through `TEAM_DEFENSE_TAKEAWAY`; no completed week has shown that
  case yet, so it follows the owner's rule rather than a Sleeper line.
- Team `tkl_loss` is the sum of the team's players' `idp_tkl_loss`, the way
  Sleeper's team lines add up (281 of 300 in weeks 1–10 of 2026): one for a
  stop behind the line with a solo tackler (a lone name, or A in "(A, B)") or
  a lone sacker, none for "(A; B)" or a split sack. A player's
  `idp_tkl_loss` follows the same solo share (`credit.tackleShare`), and a
  sack's loss is read from its own clause ("sacked … for -7 yards"), since a
  strip-sack's provider yardage can be the recovery (`sackLossYards()`).
  Team mismatches 91 → 30.
- A safety's scoring-summary row ("Team Safety", "<Name> Safety") is filed
  under the team that scored it; `getOffenseTeam` flips it
  (`isSafetySummaryRow`), so `safe` goes to that team (weeks 2 and 8).
- A blocked try after the offense's touchdown ("extra point is Blocked
  (J.Carter)", summary "PAT blocked)") is the defense's `blk_kick` and the
  blocker's `idp_blk_kick` (weeks 1, 3 and 7: 4 of 4 team lines).
- Team `sack_yd` on a strip-sack is `getStripSackYards()` (v9.8.6): the
  provider's yardage holds the return, so the yards run to the first spot the
  loose ball was touched or recovered (week 2 NE: C.Barmore 11, clause 9,
  provider 19). Other sacks keep the provider's yardage. The exceptions are in
  [[Play-By-Play Normalization]] ("Audit fixes, weeks 1–15 of 2026").
- Credits that depend on the match carry a flag from
  `livePlaysFeed.buildPlayEvents` to both `buildPlayStatDelta` and
  `estimatePlayPoints`: `returnTackle` and `returnForce` (an offensive player on
  a turnover's return) and `specialTeamsForce` (a kicker or punter who strips
  the returner).
- The team's `def_pass_def` is the number of defenders the gamebook credits
  with a pass defensed on the snap (breakups, tips, interceptions), not every
  incompletion. An interception is also the intercepter's `idp_pd`.
- A defender who fumbles after taking the ball away is charged `fum` (and
  `fum_lost` when the other side recovered) like any carrier; a touchdown after
  the defense took the ball away is never the passer's, receiver's or runner's.
- The try after a defensive or return touchdown is the scoring side's kicker's
  `xpm` / `xpmiss`, read from the scoring summary row (the feed has no separate
  extra-point row).
- `STAT_TO_SCORING_KEY` maps Sleeper's `def_st_td`, `def_st_ff`,
  `def_st_fum_rec`, `st_ff` and `st_fum_rec`; Sleeper's D/ST forced fumble
  `ff` (stat line and `scoring_settings`) maps to the internal `def_ff`.
- Single-game threshold bonuses (`bonus_rush_att_20`, `bonus_pass_yd_300`,
  `bonus_rec_yd_100`, `bonus_tkl_10p`, `bonus_sack_2p`, `idp_pass_def_3p`, and
  the rest of `MILESTONE_BONUSES` in `livePlaysFeed.js`) are added to the play
  that carries the player across the line, priced through `calcPoints()` with
  the position, and taken back by a play that drops them under it. "Carries
  across" is judged in `sortPlaysChronologically()` order
  (`playByPlay/playOrder.js`: game clock, then wallclock, then arrival); the old
  key sorted plays without a wallclock ahead of every timed play.
- `liveReconciliation.js` treats tackles as one family (`idp_tkl`, or
  `idp_tkl_solo` + `idp_tkl_ast`): plays confirm, fallback rows are sized, and
  fallback rows retire on the tackle count, and a fallback row mirrors the
  tackle keys Sleeper reported so it scores exactly as Sleeper's line would.
- Reconciliation audit for the turnover-chain pass: the new or wider
  emissions are `idp_pd` on every interceptor (in `PLAY_MATCH_STATS`, aliased
  to Sleeper's `idp_pass_def`, so the play now confirms against a pass defensed
  Sleeper already counted instead of leaving a surplus), `xpm` / `xpmiss` on a
  return touchdown's try (in the set; the kicker's line confirms it), `fum` on
  a defender (not in the set; `fum_lost` is, and confirms as for any carrier),
  and team `int_ret_yd`, `fum_ret_yd`, a counted `def_pass_def`, and the
  `takeaway` team-defense row (outside the set, so team defense rows stay with
  the points step, as before). No new key can create a `Stat update` row.
- `PLAY_MATCH_STATS` in `playStatDelta.js` is the reconciliation coverage set,
  not a second scoring profile. Every positive key used to confirm an
  individual provider play or create a `Stat update` fallback must be covered,
  including supported aliases in `liveReconciliation.js`.
- `livePlaysFeed.js` remains the individual provider-row boundary. A shared NFL
  snap may produce multiple player rows; `liveReconciliation.js` keeps
  Sleeper-authoritative totals, pending/confirmed/unconfirmed state, and
  incremental fallback retirement. It must preserve negative values and never
  turn an unconfirmed estimate into a visible zero-point row.

Statistics Scores consumes the same canonical normalizer and stat delta, so
changes here require the relevant Statistics Scores normalization/stat-delta
tests in addition to the focused Fantasy Live suite.

## Push Notification Watcher (server)

| File | Function | What to check |
|---|---|---|
| `server/pushWatcher.js` | league context | `importLeagueScoring(league.scoring_settings)` per Sleeper league; `positionsById` comes from Sleeper players so position-aware scoring holds |
| `server/pushWatcher.js` | play alerts | `buildPlayEvents(...)` from `src/utils/livePlaysFeed.js` with the same name index, scoring, and positions inputs as Fantasy Live, so a starter alert's "+N pts" matches the Live feed. It has no weekly stat lines, so two teammates with one gamebook name are told apart by spelling only |
| `server/pushWatcher.js` | window results | Uses Sleeper's official matchup `points`, not recomputed points |

Any change to `buildPlayEvents` or `estimatePlayPoints` also changes push alert points. See [[Push Notifications]].

## Projection / Analytics Engine (pass `position` everywhere)

| File | Function | What to check |
|---|---|---|
| `src/utils/projectionEngine.js` | `getDefenseStrength` | Both `calcPoints` calls must pass `player.position` |
| `src/utils/projectionEngine.js` | `getLeagueAvgPPG` | `calcPoints` call must pass `player.position` |
| `src/utils/projectionEngine.js` | `projectPlayer` | All three `calcPoints` calls must pass `pos` |
| `src/utils/projectionEngine.js` | `buildDefenseTable` | Default `valueFn` uses `(wEntry, position)` — verify new calls also pass position |
| `src/utils/projectionEngine.js` | `computePositionalRanks` | `calcPoints` must pass `p.position` |
| `src/utils/projectionEngine.js` | `getAvgPPG` | Verify signature passes position through to `calcPoints` |
| `src/utils/draftAssistant/index.js` | `computeDraftPositionalRanks` | `calcPoints` must pass `player?.position` |
| `src/utils/draftAssistant/index.js` | `computeDraftPositionalRanks` / `computeDraftOutcomes` | `calcPoints` must pass `player?.position` when calculating the matching season's positional finish |

## Companion Tab Components

The shared `src/components/nflPlays/DrivePlayback.jsx` ticker scores partial and final stat lines with `contributor.position ?? fantasyPosition`. Its `getYardageProgress()` call passes fired beat kinds: formation-aware snaps earn no yardage, and a loss settles at the stop rather than during the backward snap. This changes animation timing only; league scoring rules and the authoritative final play value remain unchanged.

| File | What to check |
|---|---|
| `src/components/companion/CompanionRoster.jsx` | `calcPointsFromTotals` and `getAvgPPG` — both pass `p.position` |
| `src/components/companion/CompanionLeague.jsx` | `calcPointsFromTotals` and `getAvgPPG` — both pass `p.position` |
| `src/utils/playoffLeague/playoffLeagueScores.js` | `createPointsCalculator` with the Playoff League's own `scoring_settings`, only when Sleeper has no usable round score — passes the player's position |
| `src/utils/playoffLeague/playoffLeagueModel.js` | `createPointsCalculator` with the Playoff League's own `scoring_settings` — passes the player's position |
| `src/components/companion/CompanionRankings.jsx` | `calcPointsFromTotals`, `createPointsCalculator`, and projected player scoring — all pass the player's position |
| `src/components/companion/CompanionMatchup.jsx` | `calcPoints` in weekly ranks loop and `enrichPlayer` — both pass `p.position`; `getAvgPPG` passes `p.position` |
| `src/components/companion/matchup/MatchupPlayerHoverCard.jsx` | Season view scores each prior week with `calcPoints(row, scoringSettings, player.position)` |
| `src/utils/defensiveScoringMatchup.js` | Player drilldown for D/ST and IDP: league-wide points allowed via `calcPoints(entry, scoring, player.position)`; group split via `getPositionScoringSettings()` and `STAT_TO_SCORING_KEY`, with any difference from the total kept in Other |
| `src/utils/playTypes/playProfile.js` | Play profile points per play, points allowed, and expected points: `calcPoints(stats, scoring, position)` on summed stats. The keys come from `playStats` in `playTypeModel.js`; a new per-play scoring rule needs its key there |
| `src/utils/playTypes/receiverRole.js` | Points allowed to slot and outside receivers, through the Heatmap's `getCachedOffenseAllowedTable` |
| `src/utils/teamScoringDrilldownModel.js` | Team scoring drilldown: projected categories via `buildPlayerProjectionBreakdown(projection, scoring, position)` and actual categories via `buildFantasyMatchupScoringBreakdown()` (which passes each starter's position); no direct `calcPoints` call |
| `src/hooks/useMatchupLiveFeed.js` | Live layer pipeline (moved from the retired `CompanionLive.jsx`): `calcPoints` for BDL and Sleeper stat lines and `calcPointsFromTotals` for season fallbacks all pass the starter's position |
| `src/components/companion/CompanionDefense.jsx` | `defenseScoredTable` getValue callback `(wEntry, pos)` — called as `getValue(wEntry, player.position)` |
| `src/components/companion/PlayerWeeklySheet.jsx` | `calcPoints` — passes `player?.position` |
| `src/components/companion/CompanionScoring.jsx` | `STAT_GROUPS` — add any new scoring field so it's visible in UI |
| `src/components/PlayerStatTable.jsx` | Fantasy labels, header labels, derived game-log fallback stats, and fantasy section grouping include new scoring field; `getCandidateSeasonTotal` (weekly `calcPoints`, `calcPointsFromTotals` fallback) feeds the Fantasy Values rank pool and passes the candidate's position |
| `src/utils/fantasyValueRanks.js` | Season rank distributions for Fantasy Values — scoring-agnostic, but new stat options must arrive through the caller's option-row builder to be rankable |
| `src/components/companion/LeagueScoringBadge.jsx` | Use `getFlatScoringSettings()` before reading display multipliers |
| `src/components/companion/trade/ValuationInfoSheet.jsx` | Read new scoring settings fields; add `AdjustmentRow` entries; update KTC baseline list |

## Statistics Player Dashboard

| File | What to check |
| --- | --- |
| `src/components/statistics/player/PlayList.jsx` | Per-play points, the per-stat breakdown, and the filtered total all call `calcPoints(play.fs, scoring, position)` with the dashboard group (QB, RB, WR, TE, K, DL, LB, DB) as the position. `play.fs` is `buildPlayStatDelta` output from the server, so new per-play stat keys come from `playStatDelta.js` |
| `src/components/statistics/player/PlayList.jsx` — `STAT_LABELS` | Add a label for any new per-play stat key so the breakdown reads in plain language |
| `src/utils/teamSeason/teamDashboardModel.js` — `linePoints` | Team dashboard fantasy points: `calcPoints(lineToFantasyStats(line), scoring, position)` with the player's group (QB, RB, WR, TE, K). `lineToFantasyStats` maps BALLDONTLIE box fields to scoring keys; add a field there when a new scoring key has a box-score source |

## Compare Tab Components

| File | What to check |
|---|---|
| `src/components/compare/CompareFantasyPanel.jsx` | `calcPointsFromTotals`, `getAvgPPG`, `getRecentAvg`, weekly `calcPoints` — all pass `pos` |
| `src/components/compare/CompareTradePanel.jsx` | `calcPointsFromTotals` — passes `position` in all 3 call sites |

## KTC Value Adjustments

| File | What to check |
|---|---|
| `src/utils/ktcApi.js` — `computeKtcMultipliers` | Add multiplier logic for any new scoring field that materially affects positional value |

**Before closing any scoring-related change:** grep for `calcPoints(` and `calcPointsFromTotals(` across the repo and verify every call site either (a) passes position or (b) is in a context where position is genuinely unavailable.

## Derived Game-Log Stats vs Provider Rows

Two invariants introduced by the v8.5.1 Rankings/Statistics divergence fix:

- **Exclusive yardage tiers.** Sleeper weekly rows carry only the highest cleared yardage-tier bonus (a 457-yard game has `bonus_pass_yd_400: 1` and *no* `bonus_pass_yd_300` key). Any builder that derives Sleeper-format stats from ESPN game logs (`buildSleeperStatsFromGameLogStats` in `PlayerStatTable.jsx`, `buildFantasyStatsFromGameLogStats` in `src/utils/fantasyGameLogRows.js`) must reproduce this exclusive convention via `setRangeStat`, never independent `>=` thresholds per tier.
- **Provider rows are scoring truth.** When a Sleeper weekly row exists for a week, ESPN-derived data must never back-fill scoring stat keys into it — Sleeper omits zero/unearned keys, so a plain spread lets derived values fill every absent key. `mergeFantasyRowsWithDerivedStats` only merges the `DERIVED_ROW_META_KEYS` whitelist (row metadata plus `team_win`/`team_loss`/`team_tie`, which Sleeper rows never carry).

Regression coverage: `tests/unit/fantasyTierBonuses.test.mjs` asserts tier exclusivity and the invariant that summing weekly `calcPoints` equals `calcPointsFromTotals` on the season aggregate.
