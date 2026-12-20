# Where To Edit

Back: [[Home]]

Routing table: match the task to a section, open the listed files, and read the linked deep doc before changing anything it covers. This page routes — it does not explain. Implementation rules live in the deep docs.

## Task Index

| Task involves | Section |
| --- | --- |
| Lite text-only pages | `public/lite/` and `vite.config.js`. See [Lite](Lite.md). |
| Press feedback, cancellation and reduced motion | `src/utils/pressFeedback.js`, installed once in `src/main.jsx`. See `tests/e2e/press-feedback.spec.js`. |
| Tooltip timing | `src/utils/tooltipTiming.js` sets the group delay. `src/utils/titleTooltips.js` handles HTML titles. Use `data-tooltip-group` for a cluster and `data-tooltip-standalone` for a single hint. Custom cards own their triggers. See `tests/e2e/tooltip-timing.spec.js`. |
| Shell, tabs, sidebar, sub-navs, routing chrome | [Navigation And Layout](#navigation-and-layout) |
| Global search palette, query parsing, search index | [Global Search](#global-search) |
| Display density, type tokens, page frames | [Display Size, Typography, And Wide Layouts](#display-size-typography-and-wide-layouts) |
| Skeletons, loading placeholders, list reveal/stagger timing | [Loading Motion](#loading-motion) |
| Prediction picks, playoff seeding, and share cards | [Predictions And Share Cards](#predictions-and-share-cards) |
| Live layer in Matchups (replay bar, win chance chart, scoring plays, hover cards) | [Fantasy Live](#fantasy-live) |
| Rostered weekly injuries and player designations | [Fantasy Injuries](#fantasy-injuries) |
| Season-long fantasy pairings by week | [Fantasy Schedule](#fantasy-schedule) |
| Current-season fantasy playoff race, clinch marks, and live bracket (League Standings) | [[League Playoffs]] |
| NFL scoreboard, box scores, play-by-play visuals | [Statistics Scores And NFL Plays](#statistics-scores-and-nfl-plays) |
| NFL matchup drill-in from a team's schedule (unit vs unit, live tracker, Defenses hand-off) | [Statistics Schedule Matchup Drill-In](#statistics-schedule-matchup-drill-in) |
| Push notifications: alert types, watcher, delivery, settings modal, follow bell | [[Push Notifications]] |
| Provider gateway, quotas, caches, sidecar server | [Live Data Server, Budgets, And Scaling](#live-data-server-budgets-and-scaling) |
| Sleeper connection and league loading | [Fantasy Connection And League Data](#fantasy-connection-and-league-data) |
| League history, season standings, transactions | [League History, Standings, And Activity](#league-history-standings-and-activity) |
| Statistics Standings seeds, clinch marks, Playoff Picture tab | [[Playoff Picture]] |
| ESPN player search, profiles, stat tables | [ESPN Player Data And Profiles](#espn-player-data-and-profiles) |
| Player page tabs: Overview, position tabs, Every play | [Statistics Player Dashboard](#statistics-player-dashboard) |
| Team page: Season / Players (position leaders, stat tables) / Depth / League tabs | [Statistics Team Dashboard](#statistics-team-dashboard) |
| Fantasy point calculation or projections | [Scoring And Projections](#scoring-and-projections) |
| Compare tab panels | [Compare Tab](#compare-tab) |
| Trade values, proposals, picks, KTC, IDP | [Trade Value, Picks, And KTC](#trade-value-picks-and-ktc) |
| Player/asset selector rows anywhere in Companion or Trade | [Companion And Trade Selector Rows](#companion-and-trade-selector-rows) |
| Rookie scouting data and Scout tab | [Scout](#scout) |
| Draft Assistant, War Room, draft results | [Draft Assistant](#draft-assistant) |
| Share cards, export/import, shareable images | [Export / Import / Shareable Image](#export--import--shareable-image) |
| GridShift Trade rooms, proposals, expiring links, counters, acceptance, decline, Sleeper handoff, completion, reconciliation | [Trade Proposal Rooms](#trade-proposal-rooms) |
| Build, PWA, Docker, deployment | [Build, PWA, And Deployment](#build-pwa-and-deployment) |

## Global Search

Read first: [[Global Search]] (measurements, the load-bearing matching rules, and how to extend the vocabulary).

| File | Owns |
| --- | --- |
| `src/utils/globalSearch/vocabulary.js` | Canonical phrase table — teams, positions, divisions, stats, timeframes, intents, commands |
| `src/utils/globalSearch/parseIntent.js` | Query to slots |
| `src/utils/globalSearch/correct.js` | Bounded typo correction |
| `src/utils/globalSearch/tokenIndex.js` | Exact / prefix / trigram indexes |
| `src/utils/globalSearch/rank.js` | Slot filtering, scoring, grouping |
| `src/utils/globalSearch/persist.js` | IndexedDB record cache and device-local recents |
| `src/utils/globalSearch/recents.js` | Recent queries and opened results |
| `src/utils/globalSearch/suggestions.js` | Empty-palette groups: recent, your starters, this week's games |
| `src/utils/globalSearch/resolveRoute.js` | Result to route object |
| `src/utils/globalSearch/detail.js` | Expanded result facts and result actions |
| `src/utils/globalSearch/entities/*.js` | Per-source record adapters |
| `src/utils/globalSearch/answers/*.js` | Inline answer resolvers (read-only over existing engines) |
| `src/utils/globalSearch/answers/compare.js` | "X vs Y" compare card |
| `src/utils/globalSearch/answers/live.js` | Live scoreboard card and box-score highlights |
| `src/utils/globalSearch/answers/history.js` | Champions, head to head, trades, transactions from stored League History |
| `src/utils/globalSearch/live/liveSource.js` | The one search request: live gate, `/api/live` games, box score |
| `src/hooks/useGlobalSearch.js` | Open state, Cmd/Ctrl+K, index lifecycle, recents |
| `src/hooks/useLiveSearchAnswer.js` | Live answer request lifecycle for the palette |
| `src/hooks/useHistoricalSearchAnswer.js`, `src/api/historyApi.js` | SQLite-only historical search for retired players and past seasons |
| `src/components/search/*.jsx` | Palette, result row, expanded detail and actions, answer card, guide |
| `scripts/build-search-index.mjs` | Generates `public/search-index.v1.json` at `prebuild` |

`src/utils/parseSearchQuery.js` re-exports `SEARCH_PATTERNS` from the shared vocabulary; the player browser and global search must not drift apart.

## Navigation And Layout

| File | Owns |
| --- | --- |
| `src/App.jsx` | Two-panel shell, route mounting — start here |
| `src/components/Sidebar.jsx` | Desktop sidebar (lg+), version string |
| `src/components/NavBar.jsx` | Sticky top nav (mobile/tablet) |
| `src/components/BottomTabBar.jsx` | Bottom tab bar (mobile/tablet) |
| `src/components/SeasonSubNav.jsx` | Season view sub-nav |
| `src/components/CompanionSubNav.jsx` | Companion view sub-nav |
| `src/components/LeagueSubNav.jsx` | League view sub-nav |
| `src/components/HorizontalScrollCue.jsx` | Scroll affordance for horizontal rails |
| `src/components/PageShareSheet.jsx`, `src/utils/pageShare.js`, `vite.config.js` | Page-aware share metadata and retained future page-share support; prediction sharing is handled by the Share Card studio |
| `public/icons/` | PWA, Apple touch, favicon, and share-preview assets |
| `src/utils/appRoutes.js` | Canonical route table and aliases |
| `src/index.css` | Tokens and shared layout CSS |

## Display Size, Typography, And Wide Layouts

| File | Owns |
| --- | --- |
| `src/utils/displayPreferences.js` | Appearance defaults, legacy storage, spacing and contrast |
| `src/context/ThemeProvider.jsx`, `src/hooks/useAppearance.js` | Apply style and color mode. Load and save preferences. |
| `src/minimal.css`, `src/components/companion/useMinimalStats.js` | Minimal artwork and section controls |
| `src/context/ThemeContext.jsx` | Display preference state and setter |
| `src/components/DisplaySettingsModal.jsx` | Centered Compact/Comfortable/Large chooser |
| `src/components/Sidebar.jsx`, `src/components/ActionSheet.jsx` | Desktop, collapsed-rail, and mobile entry points |
| `src/index.css` | Semantic `--type-*` and density tokens; readable/data/workbench page-frame classes |

Rules: apply exactly one page-frame class to new route roots. Never detect display DPI, use CSS `zoom`, or add transform-based whole-app scaling.

## Loading Motion

Read first: [[Loading Motion]] (glossary of every knob — duration, stagger, show after, minimum hold, easing, entrance, texture, order, handoff — plus Fantasy rollout status and the known per-tab limits).

| File | Owns |
| --- | --- |
| `src/index.css` | `--gs-load-*` tokens, `.gs-skeleton` textures, `.gridshift-reveal*` entrances, `.gs-loadswap*` handoff |
| `src/utils/loadingMotion.js` | JS mirror of the profile, order/index/delay helpers |
| `src/hooks/useLoadingReveal.js` | The show-after / minimum-hold timing gate |
| `src/components/ui/LoadingSwap.jsx` | `LoadingSwap`, `RevealList`, `SkeletonRows` |
| `src/components/ui/Skeleton.jsx`, `src/components/ui/SectionSkeleton.jsx` | Placeholder shapes; the lazy-route Suspense fallback |
| `tests/unit/loadingMotion.test.mjs` | CSS/JS token parity — fails if the two drift |

Rules: retune in the tokens, never at a call site. A surface with sticky or fixed descendants inside the revealed subtree must use `entrance="fade"`, not the default `lift`. `loading` means "nothing to show yet", never "a request is in flight" — a populated list must never drop back to placeholders on a background refresh.

## Predictions And Share Cards

| File | Owns |
| --- | --- |
| `src/context/PredictionContext.jsx` | Prediction state — high blast radius; trace consumers and persisted-state effects before changing |
| `src/utils/predictionSnapshot.js` | Completion rules, season policy, immutable snapshot schema, import materialization |
| `src/utils/predictionCompletedResults.js` | Final game results baked in on Reset and locked in Advanced mode |
| `src/utils/predictionPlayoffSeeding.js` | Canonical seed ordering shared by picker, validator, randomizer, share cards |
| `src/utils/playoffBracket.js` | NFL lowest-remaining-seed reseeding |
| `src/utils/scheduleParser.js` | Schedule ingestion |
| `src/utils/validation.js` | Prediction validation |
| `src/components/TeamList.jsx`, `src/components/TeamDetail.jsx` | Pick UI |
| `src/components/predictions/PredictionsRedesign.jsx` | Records, inline playoff picture, and playoff bracket UI |
| `src/components/predictions/share/`, `src/components/ExportPreview.jsx` | Share-card formats, ordered studio controls, and screenshot/link export |

## Fantasy Live

The live layer inside Fantasy Matchups (the separate Live tab was retired; `/fantasy/live` redirects to Matchups). Read first: [[Fantasy Live]] (axis, replay, chart, plays, hover cards, carried-over data rules). Server-side behavior: [[Live Data Server Architecture]].

| File | Owns |
| --- | --- |
| `src/hooks/useMatchupLiveFeed.js` | Live pipeline: session, BDL polling, Sleeper reconciliation, projections, win probability, pace series |
| `src/utils/matchupSlateAxis.js` | Kickoff-window x-axis (`buildSlateAxis`) |
| `src/utils/matchupReplay.js` | Pure "as of" helpers: replay frame, game state at a moment, play filter, hover-card mode |
| `src/components/companion/CompanionMatchup.jsx` | Mounts the layer; replay/selection/filter state; masthead and rows following live or the replay moment |
| `src/components/companion/matchup/MatchupReplayBar.jsx` | Sticky replay bar |
| `src/components/companion/matchup/MatchupLiveChart.jsx` | Win chance / Lead chart, scrub, play selection |
| `src/components/companion/matchup/MatchupScoringPlays.jsx` | Scoring plays list and Both/Mine/Theirs/Big plays filters |
| `src/components/companion/matchup/MatchupPlayerHoverCard.jsx` | Desktop starter hover card (season / live / final) |
| `src/components/companion/TeamScoringDrilldown.jsx` / `.css` | Team scoring drilldown from a team scorecard (Projection board / Scoreboard / Beat or missed) |
| `src/components/companion/matchup/MatchupPointSourcesCard.jsx`, `src/utils/matchupPointSources.js` | Scorecard hover card: points by position (projected pregame, scored so far live, official vs projection final), summing to the masthead total |
| `src/utils/teamScoringDrilldownModel.js` | Team drilldown model: lineup spots, grouped projected/actual categories, totals matching the masthead |
| `src/utils/livePlaysFeed.js` | Starter roles over the shared actor matcher, feed events, play → 0..1 game progress (`getPlayProgress()`); play normalization, actor matching, ordering, clock maths, and stat deltas come from `playByPlay/` |
| `scripts/play-feed-audit.mjs` (`npm run audit:plays`) | Rebuilds completed weeks' stat lines from the play feed and diffs them against official stats; read [[Play Feed Audit]] before changing play parsing or pricing |
| `src/utils/liveReconciliation.js` | Plays reconciled against Sleeper: pending/confirmed status, residual adjustment, displayed totals, stat-update fallback |
| `src/utils/liveWinProbability.js` | `explainWinProbability()`, `resolveStarterProjection()` |
| `src/data/liveWinProbabilityModel.js` | Generated coefficient contract — never hand-edit |
| `src/utils/livePace.js` | Pace maths and `buildPaceSeries()` (chart points) |
| `src/utils/liveFeedFilters.js` | `getBigPlayThreshold()` |
| `src/api/liveApi.js` | Browser-to-sidecar live requests |
| `server/liveHandlers.js` | Server-only credential, allowlist/session checks, proxy caching |
| `src/dev/liveSandbox/*` | Dev-only replay league, shown in Matchups through `FantasyBaseOverride` |
| `src/index.css` | The `.matchup-live*` / `.matchup-replay*` / `.matchup-play*` / `.matchup-hover-card*` block |

Rules: the current NFL week and earlier weeks of that season (finished weeks load once, open at the final whistle, never poll); every Matchups drill-in stays as it is. The x-axis is kickoff windows sized by game count. BDL plays are the only feed source; Sleeper reconciles them and never writes a row of its own. The week comes from Sleeper `/state/nfl`. Starter projections change only in `resolveStarterProjection()`. Full rules: [[Fantasy Live]].

## Fantasy Injuries

| File | Owns |
| --- | --- |
| `src/components/companion/CompanionInjuries.jsx` | Current-week report, component-local filters, provider/fallback states, row disclosures |
| `src/utils/fantasyInjuries.js` | Roster/reserve/taxi assembly, concern merge, urgency order, owner/team filtering |
| `src/utils/providerPlayerIdentity.js` | Shared provider name/team normalization and Injuries position-family matching |
| `src/api/playerDesignationsApi.js` | Browser request to the fixed server designation route |
| `server/playerDesignationHandlers.js` | Query validation, actionable-row sanitization, unified all-32-teams 32-page snapshot filtered in memory |

Rules: Sleeper roster status and BALLDONTLIE weekly status remain separate evidence. Match designations only through unique name + canonical NFL team + compatible position-family identity. A missing or `null` designation is unknown, including on bye weeks. `starter` and `did_not_play` are postgame facts, never projections. The current season/week comes only from Sleeper `/state/nfl`.

## Fantasy Schedule

| File | Owns |
| --- | --- |
| `src/components/companion/CompanionSchedule.jsx` | Season/league modes, team picker, week rail, completed/remaining filters, loading and empty states |
| `src/utils/fantasySeasonSchedule.js` | Week bounds, roster season summaries, week grouping, per-roster rows, rematches, remaining-opponent average |
| `src/utils/fantasyMatchups.js` | Shared pairing grouping (`buildFantasyMatchupGroups`) the schedule model builds on |
| `src/utils/appRoutes.js` | `scheduleMode`, `scheduleWeek`, `scheduleRosterId` |
| `src/index.css` | `.companion-schedule-*` table, pair, and week-group styles |

Rules: the view fetches weeks 1 through the last regular-season week once per league/season and caches the result; playoff weeks are never fetched or seeded here. Its default current week comes from `useSleeperLeague().currentFantasyWeek`, which is backed by the shared live Sleeper `/state/nfl` snapshot with a selected-league fallback. A week the provider has not returned is pending, a week returned without this roster is unscheduled, and a single-sided group is a bye — the three are distinct and none of them renders as another. A matchup is only treated as played when it is behind the league's current week and a side has an official score from `getOfficialMatchupRowPoints()` (Sleeper `custom_points` replaces `points`), because unscored rows read 0. Past rows show the opponent's record and PPG entering that week, plus the result when scored; their Edge is the pregame PPG gap. Week 1 starts at 0–0 and has no prior PPG or Edge. If any earlier matchup is missing or unscored, historical values remain unavailable rather than partial. Other current and future rows use the latest roster summaries, and completed scores are labeled explicitly as points for/against.

## League Playoffs

Read first: [[League Playoffs]] (seeding, safe marks, phases, round fill, display rules).

| File | Owns |
| --- | --- |
| `src/utils/fantasyPlayoffFormat.js` | Sleeper playoff settings (team count, weeks per round, re-seed, lower bracket); also used by finished-season brackets |
| `src/utils/fantasyPlayoffPicture.js`, `src/utils/fantasyPlayoffSeeds.js` | Seeds, safe marks, projected bracket, phases, decided-round fill |
| `src/hooks/useFantasyPlayoffPicture.js` | Current-season load, cache, refresh |
| `src/components/companion/LeaguePlayoffPicture.jsx` | Banner, brackets, key, and open-week polling under League Standings |
| `src/components/companion/LeagueBracket.jsx` | Shared bracket (current and finished seasons) |

## Statistics Schedule Matchup Drill-In

| File | Owns |
| --- | --- |
| `src/components/StatisticsSchedule.jsx` | By Team and regular-season By Week row hit areas, route open/close (`statisticsScheduleGameId`), history hand-off before leaving for Defenses or Game Stats |
| `src/components/statistics/schedule/NflMatchupModal.jsx` | Pregame / live / final panel, ESPN summary polling, unit and tracker panels |
| `src/components/statistics/schedule/NflMatchupModal.css` | `.nfl-matchup-*` pieces on top of the shared `.matchup-preview-*` frame |
| `src/utils/nflMatchupModel.js` | Season summaries, glance rows, unit panels, edge rule, keys, ESPN summary normalizer, pace tracker |
| `src/utils/defenseRankings.js` | `MATCHUP_UNITS`, `buildUnitMatchupTable()` (offense produced / defense allowed per game, ranked) |
| `server/nflTeamStatsHandlers.js`, `src/api/statisticsScoresApi.js` | `/api/statistics/scores/team-stats` ESPN season team statistics, flattened and cached |
| `src/components/companion/CompanionDefense.jsx`, `src/App.jsx`, `src/utils/appRoutes.js` | Pinned matchup defenses (`pin`), Back to matchup (`fromGame`, `fromTeam`) |
| `tests/unit/nflMatchupDrillIn.test.mjs` | Routes, unit table, model, and sidecar coverage |

Rules: NFL-only — no fantasy points and no betting lines. The team whose schedule is open is always the left column; By Week opens with the away team on the left. Regular-season games open from both schedule modes. Live and completed matchups link to Statistics Scores, including when the ESPN summary has not yet changed the scheduled kickoff to an in-progress status. Unit rank #1 is the strongest unit on both sides of the ball (offense: most produced per game; defense: fewest allowed per game); an edge needs a rank gap of 8+. Unit ranks and the Defenses links need a connected league for the same season (they use the league's season player stats); without one the section says so. Live and final numbers come from ESPN's game summary, refreshed every 30 seconds while live; live pace scales the game to 60 minutes, and final compares against the defense's average entering the week with ranks shown before → after. The panel body waits for all three sources (game summary, team stats, unit ranks) and enters as one beat, capped at 2.5s; see [[Loading Motion]].

## Statistics Scores And NFL Plays

Read first: [[Statistics Scores]] before production data wiring.

### Statistics-owned

| File | Owns |
| --- | --- |
| `src/components/statistics/scores/StatisticsScores.jsx` | Route state, masthead, season selector (`2002–current`), week rail; stops polling on completed seasons and all-final weeks |
| `src/components/statistics/scores/ScoresSeasonBoard.jsx` | Hero week + peek layout, chronological kickoff groups |
| `src/components/statistics/scores/GameScorebug.jsx` | Scheduled/live/final/favorite/delayed/offline/unavailable states |
| `src/components/statistics/scores/LatestPlayStrip.jsx` | Compact live latest-play row (from the selected-week canonical live snapshot) |
| `src/components/statistics/scores/ScoresGameDrilldown.jsx` | Drilldown shell: hero, latest play, tabs, selection focus, Team Stats, Players, Play-by-Play |
| `src/components/statistics/scores/ScoresOverview.jsx`, `scoresDetailFormat.js` | Overview dashboard (scoring, win probability, drive, leaders) and shared drilldown formatting |
| `src/utils/statisticsTeamStatBreakdown.js` | Team Stats player breakdowns (who produced each team stat, penalties by player) |
| `src/utils/statisticsScoresPlayStats.js` | Scores Team Stats rows counted from the play-by-play (success rate, explosive plays, goal-to-go, drives, special teams, late-half points) |
| `src/utils/statisticsScoresSeasonContext.js`, `src/components/statistics/scores/ScoresPregame.jsx` | Scores pregame: matchup ranks, recent form, season leaders and player card, season Team Stats and game logs, and live Team Stats season averages and ranks, from the team season route |
| `src/utils/statisticsGameRecap.js` | Game Story fallback recap built from the play-by-play |
| `src/components/statistics/scores/GameRecapPanel.jsx` | Game Story recap presentation |
| `src/components/statistics/scores/PlayCard.jsx` | One play row: sentence, trajectory strip, per-player breakdown |
| `src/components/statistics/scores/StatisticsScores.css` | Feature-owned responsive styling |
| `src/api/statisticsScoresApi.js`, `src/api/historyApi.js` | Browser-to-sidecar Scores and `2002+` historical stats/search requests |
| `server/statisticsScoresHandlers.js`, `server/historyHandlers.js` | Provider selection, weekly persistence/sealing, drilldown aggregation, ESPN fallback, and `/api/statistics/history/*` |
| `src/utils/statisticsScoresProvider.js`, `src/utils/balldontlieNflScoreboard.js`, `src/utils/espnNflScoreboard.js` | Source eligibility, normalized scoreboard adapters |
| `src/utils/statisticsPlayerQuarterStats.js` | Conservative play-derived quarter splits for expandable BALLDONTLIE player rows and `attributePlays()` for Team Stats, over the shared `playByPlay/attributePlayActors.js` matcher; the provider's full-game player totals remain authoritative |
| `src/utils/statisticsPlayerSort.js` | Display-value parsing and stable ascending/descending sorting for Statistics Scores player groups |
| `src/data/statisticsScoresFixtures.js` | Normalized local fixture contract |

### Shared play parsing and field graphics (NOT Statistics-owned — also feeds Fantasy Live)

| File | Owns |
| --- | --- |
| `src/utils/nflPlays/fieldSpots.js` | Shared NFL gamebook spot grammar, signed end-zone coordinates, and canonical team abbreviations |
| `src/utils/nflPlays/playNarrative.js` | Play text → sentence + actor list; add play types as grammars, never loosen the `confident: false` fallback |
| `src/utils/nflPlays/playerNameIndex.js` | Name variants and ambiguity rules (`livePlaysFeed.buildStarterNameIndex` adapts it for Fantasy Live) |
| `src/utils/nflPlays/participants.js` | ESPN per-game participant and headshot resolution |
| `src/utils/nflPlays/fieldGeometry.js` | Field coordinates (`fieldX`), play classification, trajectories, kick helper, `isScoringPlay()`, `playColor()`, `getOffenseTeam()` (single owner of possession correction) |
| `src/utils/nflPlays/playPresentation.js`, `latestPlayPresentation.js` | Shared outcome tags, compact scorecard projection |
| `src/utils/nflPlays/playBeats.js` | Play as scrubbable timeline; `estimateAirYards()` positions the ball but must never appear as a number in beat text |
| `src/utils/nflPlays/playSequenceContext.js` | Bounded cross-play inference (e.g. omitted passer on scoring-summary turnovers) |
| `src/utils/playByPlay/normalizePlay.js` | Canonical BALLDONTLIE play shape shared by Statistics Scores and Fantasy Live, plus `resolveOffenseDefenseTeams()`; returns every raw row — filtering is the consumer's: [[Play-By-Play Normalization]] |
| `src/utils/playByPlay/attributePlayActors.js` | Named actor → roster record for both surfaces: which roster each role is checked against, the lookup, no cross-team fallback |
| `src/utils/playByPlay/playOrder.js` | `sortPlaysChronologically()`: game clock, wallclock, arrival — the only play order |
| `src/utils/playByPlay/gameClock.js` | Clock parsing, seconds elapsed, 0..1 progress (explicit strict / missing-clock / overtime arguments) |
| `src/utils/nflGameStatus.js` | Game lifecycle classifier; `isLiveGame` / `isFinalGame` and the Scores scorecard status wrap it |
| `src/utils/playByPlay/playStatDelta.js` | Per-play fantasy stat attribution, team-defense/IDP deltas, `estimatePlayPoints()`, `getPlayEventClassification()`, `PLAY_MATCH_STATS`; keys must match `scoringEngine.js` |
| `src/components/nflPlays/` | `fieldPrimitives.jsx`, `PlayTrajectoryStrip.jsx`, `DriveField.jsx`, `DrivePlayback.jsx`, `WinProbabilityChart.jsx`, `NflPlays.css` — all field visuals go through `fieldX` and the shared kick helper |
| `src/components/shared/PlayerAvatar.jsx` | Headshot → team mark → initials avatar (uses `live/liveVisuals.js` image sources) |
| `tests/fixtures/bdlNflPlays.json`, `tests/fixtures/espnGameParticipants.json` | Captured provider payloads — read these instead of re-deriving field shapes |

## Live Data Server, Budgets, And Scaling

Read first: [[Live Data Server Architecture]] before changing provider cadence, credentials, caches, request limits, live clocks, or fallback behavior.

| File | Owns |
| --- | --- |
| `server/index.js` | One process-wide provider gateway; mounts route groups, SQLite stores, and regular-season `seasonSyncWorker` |
| `server/balldontlieGateway.js` | Shared credential, capabilities, bounded cache (`2000` default), `5s` live scores cadence, pagination, quota accounting, backoff, freshness metadata |
| `server/httpCache.js` | Public `Cache-Control`, strong `ETag`, `304`, and pre-gzipped snapshot serving |
| `server/nflStatsStore.js` | Persistent SQLite stats store (`nfl-stats.sqlite`) for weekly games/team stats, `2002+` standings/player seasons, Sleeper weeks, snapshots, and backfill progress |
| `server/seasonSyncWorker.js` | Regular-season-only background warmer for finished game details, Sleeper weeks, and 32 gzipped team snapshots |
| `server/historyHandlers.js` | `/api/statistics/history/*` historical seasons, standings, retired player profiles, game logs, and SQLite-only search |
| `server/backfillHistoryCli.js`, `scripts/backfill-bdl-history.mjs` | Resumable overnight backfill CLI (`02:00–06:00 America/Chicago`, `npm run backfill:history`) |
| `server/publicRequestGuard.js` | Bounded public Scores request/concurrency protection |
| `server/liveHandlers.js` | Fantasy Live session/league boundary, gateway-backed route projection |
| `server/statisticsScoresHandlers.js` | Public Scores provider selection, week-by-week persistence, selected-week live lane, ESPN fallback |
| `server/playerDesignationHandlers.js` | Fixed weekly player-designations request, sanitization, unified all-32-teams cache and 24-hour stale fallback |
| `server/finishedGameDetails.js` | Shared finished-game detail store (`320` entries, `24h` RAM TTL on verified rows, detail concurrency semaphore `4`) |
| `server/liveGameSnapshots.js` | Canonical provider play snapshot (`8s` live play refresh + tiered `15m -> 2h -> 6h -> permanent` post-game rechecks) shared by Statistics and Fantasy Live |
| `server/pushWatcher.js`, `server/pushDispatcher.js`, `server/pushEvents.js` | Push watcher on the shared live data reader (`createLiveDataReader` in `server/liveHandlers.js`). See [[Push Notifications]] |
| `server/livePlaysArchive.js` | SQLite archive of finished games' play-by-play and box scores (see [[Live Data Server Architecture]]) |
| `src/api/liveApi.js`, `src/api/statisticsScoresApi.js`, `src/api/playerDesignationsApi.js`, `src/api/historyApi.js` | Browser-to-sidecar client contracts |
| `src/hooks/useMatchupLiveFeed.js`, `src/components/statistics/scores/StatisticsScores.jsx` | Browser refresh triggers, visibility/offline behavior — neither owns provider play truth |
| `src/utils/providerAnchoredGameClock.js`, `src/utils/liveClockTicker.js`, `src/hooks/useLiveGameClock.js`, `src/components/shared/LiveGameClock.jsx` | The one shared live game clock: resolver and stoppage classifier, the 1s ticker with per-game display memory, and the leaf every surface renders (Clock Contract in [[Live Data Server Architecture]]) |
| `src/utils/matchupLiveClockState.js` | Fantasy Matchups' clock games: folds the live feed's games and latest plays into the same `bdl:<id>` clock games Scores builds, without touching `liveGames` |
| `.env.example`, `docker-compose.yml`, `nginx.conf`, `vite.config.js` | Secrets, sidecar topology, proxy boundaries |
| `tests/unit/balldontlieGateway.test.mjs`, `playerDesignationHandlers.test.mjs`, `publicRequestGuard.test.mjs`, `liveConfigStatus.test.mjs`, `statisticsScoresHandlers.test.mjs`, `nflStatsStore.test.mjs`, `seasonCachingLayers.test.mjs`, `historyBackfillAndApi.test.mjs` | Boundary, snapshot, syncer, backfill, and no-key coverage |

Rules: any change here must audit both Statistics Scores and Fantasy Live. Count every provider cursor page and retry. Keep browser throttling separate from the account-wide provider budget. No multiple sidecar replicas until the shared-store/leader phase ships.

## Fantasy Connection And League Data

| File | Owns |
| --- | --- |
| `src/context/SleeperContext.jsx` | League/roster state, shared live NFL state, the coalesced current-week fantasy-stat refresh, and the season-aware `currentFantasyWeek` — widest blast radius in the app |
| `src/api/sleeperApi.js` | Sleeper API client; `getWeeksWithTeams` (weekly stats with game-time team/opponent) and `getAllPlayers` (shared in-flight, IndexedDB copy for a day) |
| `src/utils/sleeperWeekTeams.js` | Pure Fantasy season-package rules: Sleeper row mapping, week range from `/state/nfl`, which weeks to refetch, schedule team fallback, three-season memory cap |
| `src/utils/statsCache.js` | IndexedDB store for season packages (per-week final metadata) and the players DB |
| `src/components/companion/CompanionConnect.jsx` | Connect flow; `onContinueWithoutLeague` adds the "Continue Without a League" button (connect page and league picker, never the switcher modal) |
| `src/App.jsx` — `LeagueContextHeader`, `handleContinueWithoutLeague` | Top-right button: "Switch" with a league, "Connect League" without one (Predictions, Statistics, Scout subnavs on lg+); skipping ends any onboarding handoff and routes to Statistics |
| `src/components/Sidebar.jsx`, `src/components/BottomTabBar.jsx` (`hiddenTabs`), `src/components/NavBar.jsx` (`onConnectLeague`), `src/components/ActionSheet.jsx` (`hasLeague`) | Hidden league tabs; mobile Connect pill in the top bar and the "Connect League" menu row, shown only with no league |
| `src/data/onboardingTour.js` (`ONBOARDING_TOUR`, `ONBOARDING_PREVIEW_TOUR`), `src/hooks/useOnboardingTour.js`, `src/utils/onboardingTour.js` | First-run tour steps and phases (`welcome` → `tour` → `connect`); the league-less list covers every section |
| `src/components/tour/TourFantasyPreview.jsx`, `src/data/tourPreviewData.js`, `src/components/OnboardingConnectModal.jsx` | Sample-data Fantasy, League, Trade, and Draft screens shown only in the league-less tour, and its closing "Connect league / Continue without a league" prompt |

GridShift works without a league. Statistics, Predictions, and Scout need none. With no league, `leagueDependentHiddenTabs` in `App.jsx` hides Fantasy, League, Trade, and Draft from the sidebar and bottom bar (the `hiddenTabs` prop) and they return when a league is chosen; that includes the open one, so a deep link, first load, or disconnect on a league tab shows that tab's connect page with no section selected, and its "Continue Without a League" button leaves for Statistics. The first-run tour needs no league: with none connected, `tourPreviewActive` in `App.jsx` unhides those four tabs and renders `TourFantasyPreview` (static sample data, never league context) in place of the connect page; finishing the tour (`finishPreview`) returns to Fantasy and opens the connect prompt, and skipping it just closes. Any no-league entry point opens the same switcher modal, so connecting has one path. Keep new league-free features reachable without a league.

Sleeper is the supported fantasy connection. Current-week consumers should use `currentFantasyWeek` from this context rather than re-deriving from `last_scored_leg` or issuing their own `/state/nfl` request. Completed-week analytics may continue to use `last_scored_leg` when they explicitly need a settled-data boundary.

## League History, Standings, And Activity

Individual player matchup views, recorded pregame comparisons, and Heatmap-based peer visuals: read [[Player Matchup Drilldown]]. `PlayerMatchupBreakdown.jsx` owns the dialog; `playerDefensePerformance.js` and `fantasyHeatmapData.js` own shared analysis; `useMatchupProjectionBaselines.js` owns local pregame capture.

Fantasy Matchups: `CompanionMatchup.jsx` owns the player Tale of the Tape and the manager VS trigger. While games are live, a player row's projection and the header's `Projected final` are pace-adjusted with `PACE_PROJECTION_MODEL` in `liveWinProbability.js` (display-only 0.5 carryover; win probability stays on the neutral model). Rows use `getPaceAdjustedProjection()`; the header uses `paceExpectedA/B` from `buildMatchupWinProbability()`, which sums the same rounded per-player values (finished games count their actual points). Pregame and final rows keep the plain full-game projection. The VS trigger opens `MatchupPreviewModal.jsx`, the broadcast-style week preview; `matchupPreviewModel.js` normalizes starters, league rosters, the win-probability forecast and the rivalry into that panel's model, `matchupPreviewKeys.js` owns the Keys to the matchup detector engine, and `matchupPreviewKeyHistory.js` remembers which detectors fired for a pairing so keys rotate week to week. The preview's rivalry section renders the series, highlights, and latest meetings inline; `matchupRivalry.js` orients completed meetings and retains historical roster IDs. Its game-state labels come from each starter's `gameState` (`final`, `live`, `upcoming`, `bye`): only a started, unfinished game is live, so the chip, win-chance label, and movers title say live only when `model.liveNow`. Headline scores come from the `liveTotals` the caller passes (the matchup's displayed points); the win-probability model carries projections only. The per-side projected final, projection delta, and record/PF/PA line come from `headerExtras`, built from the same values as the primary `MatchupMasthead` so the two headers agree. The preview's "Who decided it" / movers section renders starters as shared `CompanionPlayerRow` cards (`PreviewPlayerCard`), and each mover carries `chip`, the projection delta on its own; "Where the rosters lead" stays the mirrored comparison rows, one per slot group (`SLOT_GROUPS` in `matchupPreviewModel.js`): offense, offensive FLEX, SUPER FLEX, then DL / LB / DB / IDP FLEX and the kicker and defense row. A group appears only when the league starts that slot, so non-IDP leagues are unchanged; `IDP_FLEX` and `SUPER_FLEX` never count toward offensive FLEX, and the last row is named K, DEF, or K + DEF after the slots the league starts. Rivalry meeting rows only open seasons in `linkedLeagueSeasonOptions`; otherwise the preview shows an inline notice instead of switching seasons. `App.jsx` shares historical season/week/roster navigation between this drilldown and League History. History loads only when the preview opens. The shared `gridshift-reveal` entrance in `src/index.css` staggers the drilldown panels (preview, team scoring drilldown, player drilldown, player compare); `gridshift-reveal--auto` is the index-free variant for dynamically built section lists.

| File | Owns |
| --- | --- |
| `src/utils/leagueHistory.js` | Season snapshot cache, participant identity, matchup/standings/bracket calculations, transaction normalization, record leaders, Draft Blueprint summaries |
| `src/hooks/useLeagueHistoryData.js` | Selected-season-plus-prior-lineage loading, focused error/retry state |
| `src/components/companion/CompanionStandings.jsx` | Current + historical tables, divisions, evidence-backed brackets (Toilet Bowl vs consolation) through the shared `LeagueBracket.jsx`; seeds come from `fantasyPlayoffSeeds.js`; current-season marks, locks, GB, and `LeaguePlayoffPicture.jsx` |
| `src/components/companion/CompanionHistory.jsx` | Lifetime leaderboard, champions, rivalries, records |
| `src/components/companion/CompanionActivity.jsx` | Transaction ledger, filters, drillable visuals, commissioner events hidden by default |
| `src/components/companion/LeagueHistoryIcon.jsx` | Shared archive glyph |
| `src/components/companion/LeagueHistoryState.jsx` | Shared centered loading/unavailable/error/empty treatment |
| `src/components/LeagueSubNav.jsx`, `src/utils/appRoutes.js`, `src/App.jsx` | League tab registration, `/league/*` routing, legacy `/companion/*` aliases, lazy mounting |

Historical Sleeper team totals must come from `getOfficialMatchupRowPoints()` in `src/utils/liveScoringFeed.js`; `custom_points` overrides `points`. League History, Schedule, Matchups, Live, and exports should reuse this source instead of recalculating a team total.

## ESPN Player Data And Profiles

Season stats, career stats, and game logs are stored server-side after one ESPN fetch. `playerApi.js` asks the sidecar's `/api/players/*` first and falls back to ESPN directly when the sidecar is unreachable, answers with a non-JSON page, or declines a request (400, for example seasons before `GRIDSHIFT_PLAYER_DATA_MIN_SEASON`). Only the sidecar's own JSON 404 means "ESPN has no data".

Snap percentages are an optional game-log enrichment from nflverse's PFR snap-count release (2012 onward), joined to ESPN athlete IDs through nflverse's player-ID table. Offensive, defensive, and special-teams shares are retained; the profile table selects the player's primary phase by position and leaves unmatched games blank. This separate request never blocks ESPN game-log rendering. In compact player game history, Snap% leads the standard columns and per-game rate stats stay under More Stats.

- **Lazy only.** The server contacts ESPN only when a user opens a player-season it has no fresh copy of. There is no seed, backfill, or scheduled job.
- **Completed seasons are final** and never refetched. The current season refreshes on a one-hour TTL, incrementally: only games not already stored are fetched. Career stats refresh on 24 hours. A completed season ESPN has no stats for is remembered for 30 days.
- **ESPN politeness** lives in `playerDataUpstream.js`: at most 2 concurrent requests server-wide (`GRIDSHIFT_PLAYER_DATA_UPSTREAM_CONCURRENCY`), a minimum gap between request starts, in-flight coalescing per key, and a circuit breaker that stops all ESPN calls after a 429/403 or a run of 5xx/timeouts and backs off exponentially. While it is open the sidecar serves stored data (marked `X-GridShift-Stale`) and the browser falls back to its own ESPN calls.
- **Career repair is defender-only.** ESPN's career endpoint reports 0 tackles for loss, so `espnPlayerFetch.js` rebuilds it from per-season stats. One athlete lookup decides whether the player is a defender and starts the lookups at their debut season; non-defenders skip it. If that lookup fails it runs in full. On the server those per-season lookups are background requests that queue behind the page's own.
- **Team data is shared.** Team abbreviation lookups and team schedules are the same for every player on a team, so the sidecar fetches them once (permanently for completed seasons, 5 minutes for the current one) and reuses them across players.
- **Game logs follow mid-season trades.** Each game's team comes from its own eventlog entry (the competitor ID in its stats `$ref`), and every team the player appeared for has its schedule read. Games without a team ID (inactive) go to the team he was on that week. A bye row appears only when his team before or after the gap had no game that week; a week his team played that ESPN does not list for him gets no row; postseason games come from the team he finished the regular season with. Covered by `tests/unit/playerGameLogTrade.test.mjs`.
- **Incomplete data is never stored.** If any per-game, schedule, or team lookup fails transiently, the response carries `X-GridShift-Incomplete` and is neither persisted server-side nor cached in the browser.
- **Disk** is bounded by `GRIDSHIFT_PLAYER_DATA_MAX_BYTES` (default 1 GB); least recently read rows are evicted and simply refetched on demand. `/api/health` reports `playerData` rows, bytes, and breaker state.
- **Browser cache** is IndexedDB (`playerDataCache.js`), not `localStorage`: completed-season entries never expire and survive app-version busts, live entries are wiped on a release, and an expired entry is served if the refresh fails (offline). Bump `PLAYER_DATA_SCHEMA_VERSION` (or the key version) when a payload shape changes; the server keys (`stats_v2_`, `gamelog_v12_`) must change together so old rows are not served.
- **Profile and roster metadata** uses the `localStorage` cache in `playerCache.js`. Version the `player_profile_*` and `roster_*` keys when normalized bio or roster fields change so cached entries acquire new fields.

| File | Owns |
| --- | --- |
| `src/utils/espnPlayerFetch.js` | Pure ESPN season stats, career stats (with the tackles-for-loss repair), and game-log waterfall shared by the browser and the sidecar; `fetchImpl` is injected and results report `incomplete` |
| `src/utils/playerApi.js` | Player fetching: sidecar first, direct ESPN fallback; rosters, profiles and bio measurements, depth charts, team defense, schedules |
| `src/utils/snapCounts.js` | nflverse snap-count CSV parsing, ESPN-to-PFR ID matching, and position-aware per-game percentage selection |
| `src/utils/playerDataCache.js` | IndexedDB payload cache for season stats, career stats, and game logs |
| `src/utils/playerCache.js` | `localStorage` cache for rosters, bios, and smaller ESPN responses; concurrent loads of one key share a request; TTL may depend on the cached data; release version bust |
| `server/playerDataHandlers.js` | `/api/players` routes, freshness rules, stale fallback, negative cache, incremental game-log refresh |
| `server/playerDataStore.js` | SQLite store (`player-data.sqlite` on the data volume): gzip bodies, size cap, least-recently-read eviction |
| `server/playerDataUpstream.js` | The only path to ESPN: concurrency limit, request spacing, circuit breaker |
| `server/playerDataConfig.js` | `GRIDSHIFT_PLAYER_DATA_*` settings |
| `src/utils/playerMetrics.js` | Derived metrics |
| `src/components/PlayerBrowser.jsx` | Stats landing (division grid + 2025 honors rail; search lives in global search), player/team route resolution |
| `src/components/PlayerProfile.jsx` | Profile view |
| `src/components/PlayerStatTable.jsx` | Stat tables |

## Statistics Player Dashboard

Read first: [[Player Dashboard]]. Play credit reuses Fantasy Live's attribution path; per-play points are listed in [[Scoring Call Sites]].

| File | Owns |
| --- | --- |
| `server/playerSeasonHandlers.js`, `server/nflStatsStore.js` | `/api/statistics/players/season` and `/pools`: SQLite Sleeper weekly persistence, team-by-week and Sleeper ID resolution, versioned snapshot caching, and `2022–current` public headers |
| `src/utils/playerSeason/leaguePools.js` | Sleeper weekly rows → season rank pools per group and team-week offense lines |
| `src/utils/playerSeason/playerSeasonGames.js` | One game's detail → the player's box line, team stats, win-probability series, and credited plays |
| `src/utils/playerSeason/dashboardModel.js` | Rank metrics and pool rules per group, aggregations, play kinds, opponent context and ranks |
| `server/finishedGameDetails.js` | One in-memory copy of each finished game's Scores detail (`320` entries, `24h` RAM TTL on verified rows, detail semaphore), shared by the player and team dashboards |
| `src/hooks/usePlayerSeasonDashboard.js`, `src/api/playerSeasonApi.js` | Loading both payloads; swapping in the rank group's pools; the browser cache and background revalidation |
| `src/utils/requestCache.js` | Bounded in-memory request cache with in-flight sharing and a synchronous `peek` (both dashboard hooks) |
| `src/components/statistics/player/PlayerDashboard.jsx` | Tabs per group, `2022–current` season picker, game and player navigation; Seasons hosts the existing profile content |
| `src/components/statistics/player/HistoricalPlayerProfile.jsx`, `src/api/historyApi.js` | `2002–current` historical/retired player profiles (`/statistics/player/bdl-<id>/<slug>`) and lazy per-season game logs |
| `src/components/statistics/player/OverviewTab.jsx` | Stat rail, game cards with win-probability lines, opponent scatter, rank strips |
| `src/components/statistics/player/OffenseTabs.jsx`, `DefenseTabs.jsx` | Passing, Rushing, Receiving, Kicking; Pass rush, Tackling, Coverage |
| `src/components/statistics/player/PlayList.jsx` | Play rows and Every play filters, multi-select, and per-play fantasy points |
| `src/components/statistics/player/FieldMap.jsx`, `DashboardParts.jsx`, `DashboardTip.jsx`, `dashboardUi.js` | Field map, shared chart parts, the tap/hover tooltip, non-component helpers |
| `src/index.css` (`.player-dash-*`) | Dashboard styles |

## Statistics Team Dashboard

Read first: [[Team Dashboard]]. It reuses the player dashboard's components and styles.

| File | Owns |
| --- | --- |
| `server/teamSeasonHandlers.js`, `server/nflStatsStore.js` | `/api/statistics/teams/season`: archive/SQLite weekly team stats, gzipped 32-team snapshots, standings, unit ranks (`2022–current`) |
| `src/utils/teamSeason/teamSeasonModel.js` | One game for a team (box lines, team stats, quarters, drives, scoring plays), standings, unit ranks |
| `src/utils/teamSeason/teamDashboardModel.js` | Season totals, fantasy scoring of box lines, depth-chart roles and starter/backup labels, leader specs, name linking |
| `src/utils/playerApi.js` — `fetchDepthChartUnits` | ESPN depth chart by unit and slot, in order |
| `src/hooks/useTeamSeasonDashboard.js`, `src/api/teamSeasonApi.js` | Loading the team season; the browser cache and background revalidation |
| `src/components/TeamPage.jsx` | Hero; mounts the dashboard (`2022–current` seasons) |
| `src/components/statistics/team/TeamHero.jsx` | Team hero: identity, season record and division pods, franchise honors, View Schedule, next game |
| `src/components/statistics/team/TeamDashboard.jsx` | Season picker, fantasy switch, tabs, name linking, game and player navigation |
| `src/components/statistics/team/TeamTop.jsx` | Position leader cards and the depth chart (formation and table) |
| `src/components/statistics/team/TeamTabs.jsx`, `TeamCharts.jsx` | Season, Players, League tabs; results tape, quarter bars and scoring filters, drive bars, trends, spark bars |
| `src/index.css` (`.team-dash-*`) | Team dashboard styles |

## Scoring And Projections

Read first: [[Scoring Call Sites]] — every `calcPoints()` / `calcPointsFromTotals()` call must pass `position`; audit the full checklist before closing any scoring change.

| File | Owns |
| --- | --- |
| `src/utils/scoringEngine.js` | Core scoring — start here; `importLeagueScoring()` for Sleeper imports |
| `src/utils/projectionEngine.js` | Projections |
| `src/utils/starterProjections.js` | Shared starter projection assembly and BDL/Sleeper/current/prior-season fallback order |
| `src/utils/fantasyProjections.js` | Server projection normalization, BDL stat crosswalk, and Sleeper identity matching |
| `src/utils/sleeperProjections.js` | Sleeper weekly projection normalization and connected-league scoring |
| `src/api/fantasyProjectionsApi.js` | Optional browser-to-sidecar BDL weekly projection request |
| `src/api/sleeperApi.js` | Sleeper weekly projection request |
| `src/utils/draftAssistant/projections.js` | Draft-context projections |
| `src/utils/ktcApi.js` | KTC value adjustments |

Consumers to audit after any scoring change: `CompanionRoster.jsx`, `CompanionLeague.jsx`, `CompanionRankings.jsx`, `CompanionMatchup.jsx`, `CompanionHeatmap.jsx`, `CompanionDefense.jsx`, `PlayerWeeklySheet.jsx`, `CompanionScoring.jsx`, `CompanionTrade.jsx` (all in `src/components/companion/`), plus `src/components/compare/CompareFantasyPanel.jsx` and `CompareTradePanel.jsx`.

## Compare Tab

| File | Owns |
| --- | --- |
| `src/components/compare/CompareTab.jsx` | Tab shell |
| `src/components/compare/ComparePickerSheet.jsx` | Player picker |
| `src/components/compare/CompareStatsPanel.jsx` | Stats comparison |
| `src/components/compare/CompareFantasyPanel.jsx` | Fantasy comparison |
| `src/components/compare/CompareTradePanel.jsx` | Trade comparison |
| `src/utils/espnSleeperMatch.js` | ESPN↔Sleeper player matching |

## Trade Value, Picks, And KTC

Read first: [[Trade Engine]] (must be updated in the same pass as any valuation/proposal/explanation change) and [[Trade Proposal Cards]] for card sizing rules.

| File | Owns |
| --- | --- |
| `src/components/companion/CompanionTrade.jsx` | Trade view shell |
| `src/components/companion/trade/TradeProposalBuilder.jsx` | Proposal construction UI |
| `src/components/companion/trade/TradeProposalPanel.jsx` | Proposal display |
| `src/components/companion/trade/UpgradeFinderPage.jsx` | Upgrade Finder |
| `src/components/companion/trade/ProposalPlayerCard.jsx` | Player/pick cards (fixed 5:7 ratio — see [[Trade Proposal Cards]]) |
| `src/components/companion/trade/ValuationInfoSheet.jsx` | Valuation explainer |
| `src/components/companion/trade/RosterBrowseModal.jsx` | Roster browsing |
| `src/components/companion/TradeRosterPicker.jsx` | Roster picker |
| `src/utils/tradeEngine.js` | Proposal generation and ranking |
| `src/utils/tradeValue.js` | Asset valuation |
| `src/utils/opportunityEngine.js`, `src/utils/opportunity/` | Opportunity analysis |
| `src/utils/ktcApi.js` | KTC values |
| `src/utils/idpEngine.js` | IDP valuation |

Rules: keep legacy provider guards intact where they prevent old persisted sessions from exposing unsupported Trade behavior. `productionAdjustedValue` must preserve null propagation and return `ktcVal` rather than converting missing values to zero.

## Companion And Trade Selector Rows

Read first: [[Companion Shared Rows]] — the design contract. Feature screens pass contextual data into these shared primitives; never rebuild row styling locally.

| File | Owns |
| --- | --- |
| `src/components/companion/CompanionPlayerRow.jsx` | Shared player row renderer and row slot API |
| `src/components/companion/CompanionAssetRow.jsx` | Shared player/pick/manager asset selector row |
| `src/components/companion/CompanionSelectorControls.jsx` | Shared rails, buttons, segmented controls, search fields |
| `src/components/companion/PlayerStatusBadge.jsx` | Availability/status badge |
| `src/hooks/useCompanionPlayerLocalContrast.js` | Local gradient contrast measurement |
| `src/utils/teamVisualTheme.js` | Canonical team theme/gradient/contrast source |
| `src/utils/companionAssetVisuals.js` | Player image, team logo, position badge, fallback visuals |
| `src/index.css` | `.companion-player-row`, selector, and asset-row CSS |

## Scout

Read first: [[Scout]] — APIs, CFBD importers, generated data contracts, real-data wiring checklist.

| File | Owns |
| --- | --- |
| `src/components/scout/ScoutTab.jsx` | Tab shell |
| `src/components/scout/ScoutPlayerCard.jsx` | Prospect card |
| `src/components/scout/ScoutPlayerSheet.jsx` | Prospect drilldown |
| `src/components/scout/ScoutStatisticsModal.jsx` | Prospect Statistics modal |
| `src/components/scout/scoutUtils.js` | Scout helpers |
| `src/data/rookies.js`, `src/data/draftPicks.js`, `src/data/draftResults.js` | Curated data |
| `src/data/rookieProduction.generated.js`, `src/data/rookieGameLogs.generated.js` | Generated data — regenerate via scripts, never hand-edit |
| `scripts/import-scout-production.mjs`, `scripts/import-scout-game-logs.mjs` | CFBD importers |

## Draft Assistant

Read first: [[Draft Assistant]].

| File | Owns |
| --- | --- |
| `src/components/draft/DraftAssistant.jsx` | Main view, incl. `DraftResultsView` (Blueprint default, first-round gradient, Pick List owns position/sort/team/rank controls) and `DraftResultRow` |
| `src/components/DraftSubNav.jsx` | Draft sub-nav |
| `src/utils/appRoutes.js` | Route registration |
| `src/utils/draftAssistant/index.js` | `getDraftResultsSeason(...)` (season *after* the draft — distinct from War Room's prior-season `getDraftStatsSeason(...)`), `buildDraftPositionRanks(...)` (actual selection order, never market rank), `buildRankSignal`'s `seasonFinishRank`/`seasonFinishLabel` (real season-end finish, not overridden by ADP), `computeDraftOutcomes(...)` (Boom/Strong/Even/Weak/Bust) |
| `src/utils/draftAssistant/projections.js` | Projection normalization |
| `src/utils/draftAssistant/rosterNeed.js` | Roster need |
| `src/utils/draftAssistant/availability.js` | Availability |
| `src/utils/draftAssistant/search.js` | Draft player search matching |
| `src/utils/draftAssistant/recommendations.js` | Recommendation heuristics |
| `src/utils/leagueHistory.js` | `buildDraftBlueprintSummaries(...)` — per-team position counts, named rounds 1–3, IDP-only defensive position exposure |
| `src/api/sleeperApi.js`, `src/api/leagueLogsApi.js` | Data sources |

## Export / Import / Shareable Image

Read first: [[Prediction Share Cards]] — product, privacy, state, recipient, and future-grading contracts.

| File | Owns |
| --- | --- |
| `src/components/ExportPreview.jsx` | Share-card studio, link/QR generation, copy, PNG download |
| `src/components/predictions/share/` | Six fixed-format card renderers, curated titles, export geometry; Team Record is screenshot-only |
| `src/components/PageShareSheet.jsx`, `src/utils/pageShare.js`, `vite.config.js` | Retained future page-share sheet, route-aware social metadata, and static preview entry files |
| `src/utils/predictionShareCodec.js` | Compressed, checksummed URL-fragment transport |
| `src/utils/predictionShareModel.js` | Pick-week context, snapshot-to-card projection |
| `src/components/ShareableImage.jsx` | Legacy shareable image |
| `src/utils/exportImport.js`, `src/utils/exportStats.js`, `src/utils/layoutUtils.js` | Export/import helpers |
| `src/components/companion/GameWeekExportModal.jsx`, `src/hooks/useGameWeekExport.js` | Fantasy Actions Stats Export controls and optional upcoming schedule fetch |
| `src/utils/gameWeekExport.js` | Stats export bundle, including optional future pairings and bye weeks |

The Stats Export upcoming fantasy schedule option is unchecked by default. When selected, it includes every league matchup and bye from the current fantasy week through the regular-season end in either JSON export mode; coverage distinguishes scheduled, pending, partial, and unavailable weeks.

## Trade Proposal Rooms

Read first: [[Trade Engine]] and [[Trade Proposal Cards]]. Proposal-room access is server-authoritative and must remain scoped to the exact Sleeper league and season. The visible surface is Proposals; `/trade/inbox` and `/api/trade-proposals/inbox` remain compatibility identifiers.

| File | Owns |
| --- | --- |
| `src/components/companion/CompanionTrade.jsx` | Creates snapshots from the local Agent/Intelligence/Upgrade proposal and opens send/counter sharing |
| `src/components/companion/TradeInbox.jsx` | Active incoming/outgoing proposal list, unread notifications, contextual response actions, accepted-state handoff guide for the accepting manager, completion action, decline states, and Sleeper reconciliation prompt |
| `src/components/companion/TradeShareLanding.jsx` | Rich link handoff and participant-only claim gate |
| `src/components/companion/trade/TradeShareSheet.jsx`, `TradeShareCard.jsx`, `tradeShare.css`, `tradeInbox.css` | Expiry selection, opaque-link QR generation, readable export/screenshot card, and responsive room styling |
| `src/hooks/useTradeProposals.js` | League/user-scoped participant session, in-app polling, proposal mutations, and local session-token storage |
| `src/api/tradeProposalApi.js` | Browser wrapper for proposal sessions, sharing, proposal-list actions, counters, acceptance, completion, and reconciliation |
| `src/utils/tradeProposal.js` | Portable snapshot normalization, expiry labels, asset fingerprints, and counter perspective helpers |
| `server/tradeProposalHandlers.js` | API/share routes, acceptance/completion authorization, and server-side Sleeper validation; never trust client league/roster/asset claims without rechecking |
| `server/tradeProposalStore.js` | Proposal/revision/event SQLite persistence, acceptance actor, expiry cleanup, and retention tombstones |
| `server/sleeperTradeApi.js` | Read-only Sleeper calls for league boundary and completed-transaction inspection |
| `server/tradeProposalConfig.js`, `server/tradeProposalCrypto.js` | Secret, data directory, retention, bounded payload, HMAC, and opaque-token contracts |
| `src/utils/appRoutes.js`, `src/App.jsx`, `src/components/TradeSubNav.jsx` | Proposals/share routes, unread badge, and route-level claim/counter/handoff navigation; legacy Inbox route remains supported |
| `nginx.conf`, `vite.config.js`, `docker-compose.yml`, `server/index.js` | Production/local proxying, persistent sidecar configuration, and route mounting |

Do not reuse the prediction fragment codec for server Trade rooms. Proposal revisions, revocation, expiry, participant authorization, and Sleeper reconciliation require a server-held payload and opaque capability URL.

## Build, PWA, And Deployment

| File | Owns |
| --- | --- |
| `package.json` | Version (drives PWA cache busting), scripts |
| `vite.config.js` | Build + PWA plugin + dev proxy + route-aware preview metadata |
| `nginx.conf` | Production serving |
| `src/main.jsx` | App entry |
| `src/hooks/usePWAInstall.js` | Install prompt |
| `public/push-sw.js` | Push handlers added to the generated service worker through `workbox.importScripts`. See [[Push Notifications]] |
| `docker-compose.yml`, `Dockerfile`, `Dockerfile.prebuilt`, `Dockerfile.server` | Container topology |
| `cloudflare/down-page-worker/` | Cloudflare Worker that shows the "GridShift is down" page when the tunnel or app is unreachable; deployed separately with Wrangler. See `docs/Self-Hosting.md` > Down page |
| `.github/workflows/release-deploy.yml`, `scripts/deploy-ssh-command.sh` | Deploy on release publish: GitHub Actions SSHes to the VPS, and the forced command runs `deploy-gridshift --ref <tag>`. See `docs/Self-Hosting.md` > Automatic deploys |
| `.github/workflows/release-discord.yml`, `.github/scripts/post-release-to-discord.mjs` | Posts published release notes to the Discord Patch Notes channel |
