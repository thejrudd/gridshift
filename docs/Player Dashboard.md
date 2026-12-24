# Player Dashboard

The Statistics player page opens on a play-by-play dashboard. Tabs depend on the player's position group; **Seasons** is the season-by-season page that existed before (Game Stats, Fantasy Values, Visual, season rows, career).

| Group | Tabs |
| --- | --- |
| QB | Overview · Passing · Rushing · Every play · Seasons |
| RB | Overview · Rushing · Receiving · Every play · Seasons |
| WR, TE | Overview · Receiving · Every play · Seasons |
| K | Overview · Kicking · Every play · Seasons |
| DL | Overview · Pass rush · Tackling · Every play · Seasons |
| LB | Overview · Tackling · Pass rush · Every play · Seasons |
| DB | Overview · Coverage · Tackling · Every play · Seasons |

Positions without a group (OL, P, LS, team defense) show the Seasons page alone. The last-opened tab is remembered for the browser session; a tab the next player's group lacks falls back to Overview. A caller that opens a player for a specific view sets that tab first with `rememberPlayerDashboardTab` (`src/utils/playerSeason/dashboardTabMemory.js`); the Fantasy Heatmap opens players on Seasons.

## Data

Two server routes under `/api/statistics/players` (`server/playerSeasonHandlers.js`), proxied in Vite and nginx:

- **`GET /season?season&team&name&position&sleeperId`** — the player's finished regular-season games. Each game comes from the Statistics Scores game detail (BALLDONTLIE game, player and team stat lines, plays), so it shares the gateway, its rate limits, and the canonical play snapshots. Sleeper's weeks and the season's game list are fetched in parallel (backed by `nfl-stats.sqlite` week persistence). A finished game's full detail is held once per game in `server/finishedGameDetails.js` (shared with the team dashboard, 320 games, least recently used evicted, concurrent reads share one fetch, process-wide detail concurrency capped at 4); verified archived records stay in RAM for 24h while recent games recheck box scores every 6 hours for 7 days and plays follow tiered post-game backoff (`15m -> 2h -> 6h -> permanent at 48h`). Built `player-season` payloads are persisted as version-keyed gzipped snapshots in `nfl-stats.sqlite`.
- **`GET /pools?season&group`** — league rank pools and team-week offense lines, built from Sleeper's public weekly stats (`api.sleeper.com/stats/nfl/{season}/{week}`), which carry team, opponent, position, snaps, and offensive, kicking, and IDP lines. Finished weeks are persisted in `nfl-stats.sqlite` and cached in RAM; the current week refreshes every 15 minutes, and group pool snapshots are persisted in `nfl-stats.sqlite`.

The season payload carries `complete: false` when Sleeper's weeks failed, a finished game's plays or box scores had not landed (`isSettledFinalDetail` in `server/finishedGameDetails.js`), or there is no game list at all (no provider key, or the provider unreachable). Both routes send `public` `Cache-Control` (`max-age=86400, s-maxage=2592000, stale-while-revalidate=86400` when completed & complete; `s-maxage=300` idle / `s-maxage=60` live; `s-maxage=30` incomplete) and strong `ETag` validators (`304 Not Modified`); errors stay `no-store`, and nginx passes these headers through cleanly.

In the browser, `usePlayerSeasonDashboard` keeps player-seasons (keyed by the full request) and pools (keyed by season and group, so every player in a group shares them) in one module-level `createRequestCache` (`src/utils/requestCache.js`, 50 entries, least recently used evicted, in-flight requests shared). A cached dashboard renders `ready` on its first render, so it skips the loading state entirely; a current or incomplete season then revalidates in the background once its copy is a minute old, and a failed refresh keeps the cached copy on screen. A complete, completed season is never refetched while the tab is open. Requests are not aborted when the player changes, so a cold build still fills the cache for the next visit. The IndexedDB `cachedPlayerData` helper is not used here: it has no synchronous read, so a hit would still render the loading state first.

Without a BALLDONTLIE key the season's game list is empty unless already stored in `nfl-stats.sqlite`, so the detail store and archive are not called upstream and the payload falls back to Sleeper-only.

Play-by-play covers all seasons from `2022` through the current season (3-season cap removed, synced via `?season=`). Retired and historical players without ESPN/Sleeper IDs resolve via `/statistics/player/bdl-<id>/<slug>` in `HistoricalPlayerProfile.jsx`, backed by `/api/statistics/history/player/:id` (`2002–current` career totals and lazy per-season game logs).

### Identity

- **Which team, which week.** When the player has a Sleeper row for a week, that row's team decides which game is his — this covers past seasons on another team and mid-season trades. Without Sleeper rows, the requested team is used.
- **Sleeper ID.** The browser sends the profile's matched Sleeper ID. When the profile could not match one, the server finds the player by name on the requested team, then by name in the same position group, and returns `sleeperId`.
- **Rank group.** Ranks use Sleeper's position group (`rankGroup`), which can differ from ESPN's — an edge rusher ESPN lists as LB ranks among DL. The page layout still follows ESPN's position.
- **BALLDONTLIE row.** The player's box line is matched by name and team, ignoring generational suffixes ("James Cook" vs "James Cook III").

### Play credit

Plays are credited through Fantasy Live's path — `normalizePlay` → `matchPlayToStarters` → `buildPlayStatDelta` (`src/utils/livePlaysFeed.js`, `src/utils/playByPlay/playStatDelta.js`) — so a play credits the same player, role, and stat delta on both surfaces. The browser scores each play's delta with the connected league's settings (see [[Scoring Call Sites]]).

Dashboard-only additions in `src/utils/playerSeason/playerSeasonGames.js`:

- **Pass defensed on an incomplete pass.** `parseDefensiveActors` reads the gamebook parenthetical after an incomplete pass as a tackle; the gamebook means the defender who broke it up. The builder remaps that credit to a pass defensed (credit and stat delta). Remove this once the shared parser is fixed.
- **QB hits in brackets.** Gamebook "[G.Rousseau]" marks a QB hit. It counts toward pressures for display only and never feeds a fantasy delta.
- **Pressure** is a sack or a QB hit. A split sack counts as half.
- Box-score totals (tackles, solo, TFL, sacks) come from the game's stat line; per-play credit can trail them because assisted tackles are not always named.

**Play mix.** A quarterback's Passing tab ends with his team's play mix against the NFL. See [[Play Types]]. It is hidden when that data is unavailable.

## Ranks and opponents

`src/utils/playerSeason/dashboardModel.js` owns the rank metrics per group, the pool rules, and opponent context.

- **Qualified pools** follow the NFL's per-team-game leaderboard rules where one exists (QB 14 attempts, RB 6.25 carries, WR/TE 1.875 catches, K 0.75 field goal tries); defenders need 3+ games and half their team's defensive snaps.
- **All starters** is anyone with one starter-workload game (QB 14+ attempts, RB 10+ touches, WR 4+ targets, TE 3+ targets, any kick attempt, defenders 30+ snaps). The player is always included so his page can show where he sits.
- Ties share a rank.
- **Opponent context** for a game uses the opponent's other games: what a defense allowed to the player's position, or, for defenders, what the opposing offense usually does. Opponent ranks put the easiest matchup for the player first.

## UI rules

- **Flat layout and header levels** (shared with [[Team Dashboard]]): sections stand apart through headers, a full-width rule above each top-level section, and spacing, not boxes; `.player-dash-surface`, table wraps, play lists, and field drawings have no frame; the stat rail and game cards are open columns split by hairline rules, and play lists sit between two full-width rules. The `SectionHead` that opens a block directly under the tab body, the panel, or a top-level grid is a 24px section header; later headings in the same block are 18px subheads. Controls, badges, and compact empty states keep their own frames.
- **Mobile width** (shared with [[Team Dashboard]]): the page scrolls vertically only. Below 1024px the content area has no side padding, so the hairline grids (`.player-dash-rail`, `.player-dash-games`, `.team-dash-trends`) bleed left only, and the page root (`.statistics-detail-page` on `PlayerProfile` / `TeamPage`) clips sideways overflow. Tables, the results tape, and rails keep their own sideways scroll.
- Components live in `src/components/statistics/player/`; non-component helpers (tooltip attributes, the width hook, zone and gap keys) live in `dashboardUi.js` so component files only export components.
- **Tooltips** (`DashboardTip.jsx`): plain text through `data-tip-title` / `data-tip`. Mouse hover follows the pointer; keyboard focus shows it; a touch tap pins it on elements that only carry details, and tapping again, tapping elsewhere, scrolling, or Escape closes it. Elements that act keep acting on tap.
- **Win-probability lines**: hover reads the line; on touch the first tap reads and a second tap at the same spot opens the game.
- **Rank strips** (`RankStrips` / `RankStrip` in `DashboardParts.jsx`): hover names a dot's player and clicking opens him. On touch the dots are too dense to hit one by one, so a tap names the player nearest the finger (read from `pointerdown`, since the browser's touch adjustment can move the click onto a neighboring dot) and highlights his dot; a second tap on the same player opens him. The player's own dot names him but never opens. The strip sets `touch-action: manipulation` so the confirming tap cannot zoom the page.
- **Cross-filters** (Passing: passing chart zone, dropback result, down, and target-tree receiver; Receiving: target map zone and passer). Each chart counts the plays that pass every *other* chart's selection, so its own pick stays outlined among its options; the play list below takes all of them. Chips in the first chart's header name each active filter and clear it; selecting the same item again clears it too. Share-tree rows keep their season order and dim at zero rather than reordering. Bars, segments, and zone shading glide (420ms, standard easing) and figures count to their new value (`Tween` in `DashboardParts.jsx`, which writes its span directly and settles on a timer when frames are paused); reduced motion turns both off. Splits tables and the other tabs do not cross-filter.
- **Every play filters** work like radio buttons; Ctrl/⌘-click adds or removes a choice, and on touch screens a Select several switch does the same.
- **Charts draw at their on-screen width** (`useMeasuredWidth`), so labels keep their size on phones and tablets; the field maps spread the five gaps evenly and split gap labels onto two lines below 480px.
- "This player" is the team's mode-aware primary color, lifted for dark mode by `getLegibleTeamColor` (`src/utils/teamVisualTheme.js`), with a readable foreground for text on it.
- Games open in Statistics Scores (`onViewGameStats` with the BALLDONTLIE game ID and a `section`): game cards open Team, plays and win-probability lines open Play-by-Play. In `npm run dev`, Scores starts on its local fixture source, which cannot open live games; pick BALLDONTLIE in its developer source picker to follow these links.
- Rank-strip dots for other players open their Statistics page with a back link to this player.

## Validation

- `tests/unit/playerSeasonDashboard.test.mjs` — pools, ranks, opponent context, play credit (including the pass-defensed remap and suffixed names), and the pools route.
