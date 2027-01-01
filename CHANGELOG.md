# GridShift — Changelog

All notable changes, oldest first. Add new entries at the bottom.

---

## v2.3 — Team Search & Conference Filter
*2026-02-27*

- **Team Search** — Search teams by name or abbreviation directly from the predictions view.
- **Conference Filter** — Filter predictions by AFC/NFC from an inline filter bar below the header.
- **v2.3.1** — Fixed iOS auto-zoom on search inputs by enforcing `font-size: 16px` on all inputs.

---

## v3.0 — Broadcast Editorial Visual Overhaul
*2026-03-07*

- **Sidebar + bottom tab bar navigation** — Fixed 240px sidebar on desktop; sticky top nav + bottom tab bar on mobile/tablet.
- **Unified design token system** — CSS custom properties for color, spacing, and typography across all views.
- **Broadcast Editorial aesthetic** — Barlow Condensed display type, signature amber accent (`#F5B700`).
- **Redesigned prediction cards, standings, and playoff bracket.**
- **Polished mobile experience** with touch-optimized interactions.

---

## v3.1 — Favorite Team Theming
*2026-03-07*

- **Favorite Team Theming** — Pick your favorite NFL team to theme the app. The team's primary color overrides the signature amber accent across tab underlines, sidebar nav indicator, progress bar, bottom tab bar, and conference filter toggles. Selection persists in localStorage. Accessible via "My Team" in the sidebar footer (desktop) and the mobile action sheet.

---

## v4.0 — Sleeper Fantasy League Integration
*2026-03-14*

- **Sleeper Integration** — Connect via Sleeper username, select a league, sync scoring settings.
- **Companion Tab** — Fantasy tools: Connect, Roster, Matchup, Waiver, and Scoring views.
- **Fantasy Matchup** — Side-by-side starter comparison with full scoring breakdowns.
- **Positional Rankings** — Week and season rank per player in the matchup view.
- **Projections** — Min/max/projected ranges factoring opponent strength, home/away, weather, and snap trend.
- **Custom Scoring Engine** — PPR / Half-PPR / Standard with per-stat multipliers; imports from Sleeper league.

---

## v4.1 — Matchup Enhancements
*2026-03-14*

- **Matchup Difficulty Badge** — Easy / Avg / Hard badge per player based on defensive points allowed to that position vs league average (requires 3+ games of data).
- **Redesigned Matchup Player Card** — Cleaner three-line layout: name + team, scored / projected range, vs OPP + location + badge.
- **Enhanced Player Drilldown** — Rankings (week rank, season rank, avg PPG) and Game Context sections above the stat breakdown.
- **Snap % Projection Factor** — Recent snap usage (last 4 games) vs season average as a fourth projection multiplier.
- **Companion Guide** — Full guide content for the Companion tab.

---

## v4.2 — Defense Matrix
*2026-03-15*

- **Defense Matrix** — New Companion tab showing all 32 teams' fantasy points allowed (Offense Allowed) or scored (Defense Scored) per position per week in a scrollable heatmapped table.
- **Heatmap** — Multi-stop red→orange→yellow→green color spectrum; three scope options (Overall, By Week, By Team).
- **Drilldown** — Tap any cell to see per-player stat breakdown with signed point contributions for that matchup.
- **Position & Stat Filters** — Offense mode: All/QB/RB/WR/TE/K + Fantasy Pts/Rec Yds/Rush Yds; Defense mode: All/DL/LB/DB.
- **Column Sorting** — Click any column header to sort; Team column has A–Z, Conference, and Division sub-sorts.
- **QB Opp Fix** — Fetches per-QB Sleeper stats to resolve `opp` field for QBs who changed teams in the offseason.
- **Beta Badge** — Companion tab marked Beta in sidebar and bottom tab bar.

---

## v4.3 — Defense Matrix Enhancements + Matchup Improvements
*2026-03-15*

- **Team Colors & Logos** — Each team row in the Defense grid is tinted with its official primary color and shows its ESPN logo.
- **Opponent Labels** — Each cell shows the opponent abbreviation below the value.
- **Game Score mode** — New "Game Score" stat filter in Allowed view shows actual NFL scores per game.
- **Scored view stat filters** — Defense Scored view now has 8 stat filters: Fantasy Pts, Sacks, INT, Forced Fumbles, TFL, Passes Defended, QB Hits, Defensive TDs.
- **Team Color Heatmap Toggle** — Optional toggle (when a favorite team is set) to use team colors instead of the default heatmap palette.
- **Conference/Division labels** — Team cells show a conference or division sub-label when sorting by those modes.
- **Drilldown redesign** — Compact one-line player rows; header shows "Week N — Away @ Home" with team logos; player names link to their Statistics profile page.
- **5-Level Matchup Difficulty** — Replaced 3-level ±10% threshold with a percentile-based ranking across all 32 teams: Difficult / Challenging / Average / Favorable / Easy.
- **Score Range Coloring** — Post-game final score color-coded by where it lands relative to the projected range.
- **Roster Slot Labels** — Center badge now shows the actual roster slot (FLEX, SF, IDP, DST, etc.) from the league's `roster_positions`.
- **Home/Away Fix** — Matchup screen now correctly shows home vs away for all players.
- **Season Picker** — Derives available seasons from `league.season` + `league.previous_league_id`; hidden for single-season leagues.
- **Statistics Deep-Link Fix** — Clicking a player name in the Defense drilldown now correctly routes to their ESPN stats page.
- **Average calculation fix** — Average now divides by games played (not weeks with data).

---

## v4.3.1 — Polish & Bug Fixes
*2026-03-15*

- **Defense drilldown scroll lock** — Background page no longer scrolls while the drilldown panel is open.
- **Season progress bar visibility** — "Season X/32" progress bar in the sidebar is now hidden when not on the Predictions tab.
- **PWA cache bust** — `package.json` version bump forces service worker refresh so users receive the latest build automatically.

---

## v4.3.2 — Projection Footnotes
*2026-03-15*

- **Matchup factor footnotes** — Added plain-English explanations for the Matchup and Snap use projection factors in the drilldown math panel, alongside the existing Floor/Ceiling footnote.

---

## v4.3.3 — Defense Tab Layout
*2026-03-15*

- **Full-bleed table layout** — Defense grid now runs edge-to-edge on all screen sizes using negative margin technique (`-mx-4 sm:-mx-6 lg:-mx-8`), taking full advantage of available width.
- **Unified labeled filter bar** — View, Position, Stat, Color, and Team Colors controls are now labeled and arranged in a single horizontal row on wide screens, wrapping naturally on mobile.
- **Wide-screen table expansion** — Added `width: 100%` alongside `minWidth: max-content` so the table fills available space on wide screens instead of leaving dead space.

---

## v4.3.4 — Defense Grid Bug Fixes
*2026-03-16*

- **Frozen header row** — Header row now sticks to the top of the table viewport as you scroll down. Root cause: `overflow-x: auto` implicitly forces `overflow-y: auto` per CSS spec; without a defined height, sticky `top: 0` never triggered. Fixed by adding `maxHeight` + `overflowY: auto` to the container.
- **Opaque sticky first column** — Team column background is now a solid blended color (`blendColor()`) instead of semi-transparent `rgba`, so scrolled heatmap cells no longer bleed through.
- **Independent scroll on mobile** — Table now scrolls independently from the page on all screen sizes.
- **BYE week labels** — Bye weeks are now labeled "BYE" in the grid instead of showing blank cells. Applies to both Allowed and Scored views.

---

## v4.3.5 — Bye Week Fixes + Roster Drilldown OPP Column
*2026-03-16*

- **Defense Scored — bye week filter** — `defenseScoredTable` now filters entries through `scheduleMap`, removing phantom bye-week stats that Sleeper occasionally records for weeks a team didn't play.
- **Matchup — BYE WEEK badge** — When a starter's team has no game scheduled for the current week, their matchup card now shows a "BYE WEEK" badge instead of a blank opponent line.
- **Roster drilldown — OPP column** — Player weekly sheet now includes an opponent column showing the opponent abbreviation (e.g. `KC`, `BUF`) for each played week, sourced from the stat entry or ESPN schedule.
- **Roster drilldown — BYE rows** — Bye weeks now appear as a dedicated "BYE" row in the weekly sheet instead of being silently omitted. DNP rows (game played, no stats logged) are also preserved.

---

## v4.3.6 — Defense Grid Visual Fixes
*2026-03-16*

- **WAS/LAR team colors** — Washington and LA Rams rows now show correct team colors. STADIUMS uses `WAS`/`LAR` while TEAM_COLORS uses `wsh`/`la`; added `TEAM_COLOR_KEY` alias map to bridge the mismatch.
- **Opaque header row** — Header row background changed from `--color-fill-secondary` (~5% opacity) to `--color-bg` (fully opaque), so the header stays readable when scrolling.
- **Opaque sticky column borders** — Borders on the frozen Team column and corner cell now use `--color-separator-opaque` (solid color) instead of the semi-transparent `--color-separator`, eliminating the bleedthrough gap visible between rows when scrolling horizontally.
- **Responsive table height** — Added `--defense-grid-max-height` CSS variable with breakpoints: `100dvh - 260px` on mobile, `100dvh - 160px` on desktop (lg+), giving the grid significantly more vertical space on larger screens.

---

## v4.3.7 — Defense Grid Rendering Fixes
*2026-03-16*

- **Sticky column/header borders** — Fixed the frozen Team column and header row visually bleeding scrolled content through their borders. Root cause: `borderCollapse: 'collapse'` shares borders between sticky and non-sticky cells; browsers render shared borders on the wrong compositing layer during scroll. Fixed by switching to `borderCollapse: 'separate'` + `borderSpacing: 0` and replacing sticky cell borders with `box-shadow`, which always renders in the element's own stacking context above scrolled content.
- **Team color opacity in light mode** — Row team color tints in the Defense grid were too washed out in light mode. Increased blend alpha from 0.75 → 0.90 for a richer, more readable tint.
- **Team name contrast** — Defense grid team name text now uses WCAG-luminance-aware contrast color (`#111` or `#fff`) based on the blended background, ensuring readability against any team color in both light and dark mode.

---

## v4.4 — Defense Grid Team Attribution Fix
*2026-03-17*

**Problem:** The Defense Matrix grid and drilldown incorrectly attributed stats for any player who was traded or signed after the season ended. Sleeper's bulk stats endpoint (`/stats/nfl/regular/{season}/{week}`) returns raw stats only — no team, opponent, or game metadata. The only available signal was `player.team` from Sleeper's players DB, which always reflects the player's *current* roster, not the team they played for during the season. For example, Justin Fields (traded to KC after the 2025 season) had all his NYJ stats attributed to KC's opponents, corrupting the defensive rankings for multiple teams.

**Solution — three-layer ESPN cross-reference:**

- **Pass 1: ESPN eventlog enhancement** — ESPN's per-athlete eventlog endpoint returns a `statistics.$ref` URL per game that embeds the ESPN competitor ID (franchise ID). This ID is baked into the game record at game time and never changes on a trade. The `fetchSeasonSchedule` call now also captures ESPN event IDs and competitor IDs from the scoreboard, enabling a cross-reference: for each offensive player (QB/RB/WR/TE/K) with an `espn_id`, one eventlog fetch resolves every game to a confirmed `{ team, opp }` pair, merged into the weekly stat entry as `wEntry.team`, `wEntry.opp`, and `wEntry._teamSource = 'espn'`.
- **Pass 2: ESPN roster name-match for null-espn_id players** — Nearly two-thirds of offensive players in Sleeper's DB have `espn_id: null`, excluding them from Pass 1. A second pass fetches each team's ESPN roster, matches players by normalized name (stripping periods, suffixes like Jr/II/III), resolves the missing ESPN athlete ID, then runs the same eventlog pipeline. This resolved ~511 of 531 affected players.
- **Inferred season team fallback** — For partially-resolved players (some weeks enhanced, others not), `buildDefenseTable` and the drilldown filter now infer the player's historical season team from their other ESPN-enhanced weeks rather than falling back to `player.team`.
- **est. badge** — The drilldown displays an **est.** badge with a tooltip on any player whose team attribution is using the `player.team` fallback, so users can identify potentially misattributed entries at a glance.
- **WAS/JAX abbreviation aliases** — Added `WAS: 'wsh'` and `JAX: 'jax'` to `TEAM_ESPN_ID` to bridge Sleeper ↔ ESPN team abbreviation mismatches that caused roster lookups to fail for Washington (20 players) and Jacksonville.

---

## v4.4.1 — Defense Grid Polish
*2026-03-17*

- **Defense Scored drilldown attribution fix** — Applied the same inferred-season-team fallback from v4.4 to the Scored (defensive player) drilldown. Previously, IDP players (DL/LB/DB) in the Scored drilldown used `player.team` directly instead of ESPN-confirmed game-time team data, causing the same misattribution bug for traded defensive players. The fix uses `wEntry.team` (ESPN-confirmed) first, falls back to other enhanced weeks in the same season, then `player.team`. The **est.** badge now also appears in the Scored drilldown for unverified entries.
- **Player name navigation** — Player names in the Defense grid drilldown are now clickable for all players, including those whose `espn_id` is null in Sleeper's DB. Pass 2 resolved ESPN IDs are now stored in a `espnIdOverrides` context map and used as a fallback for navigation.
- **Contextual back navigation** — When navigating from the Defense grid drilldown to a player's Statistics page, the back button now reads **"← Defense"** and returns to the Defense grid. In all other cases the button continues to read **"← Statistics"** and returns to the statistics browser.
- **Home/away in drilldown header** — The drilldown matchup header now uses `@` notation (standard NFL: AWAY @ HOME) instead of `vs` when home/away data is available from the scheduleMap. Falls back to `vs` when home/away is unknown.
- **Roadmap file renamed** — `to-do list.md` renamed to `TO_DO.md`; restructured to chronological version order with backlog at the bottom.

---

## v4.5 — Heatmap Refresh
*2026-03-17*

- **Renamed "Defense" tab to "Heatmap"** — Companion sub-navigation label updated across the app, including the back-navigation label from the Statistics page.
- **Phase filter** — The "View: Allowed / Scored" toggle is now "Phase: Offense / Defense" for clearer terminology.
- **Filter bar reordered** — New order: Stat → Phase → Position → Color → Location.
- **Home/Away location filter** — New Location filter (All / Home / Away) on the Heatmap. Filters both the cell values and the AVG column denominator to only include games matching the selection. Filtered-out weeks show a dimmed dash and are not drillable.
- **Companion sub-nav overflow fix** — Tabs (Roster, Rankings, Matchup, etc.) now scroll horizontally within the nav strip on mobile instead of overflowing the page and causing erroneous horizontal scrolling.
- **Scoring badge removed from Roster** — The league scoring summary badge has been removed from the Roster screen. Scoring details are available in the dedicated Scoring tab.

---

## v4.5.1 — Heatmap Mobile Fixes
*2026-03-17*

- **Sub-nav vertical scroll fix** — Companion sub-navigation tab strip no longer scrolls vertically in addition to horizontally on mobile.
- **Heatmap bottom inset fix** — Heatmap grid on mobile PWA now scrolls fully to the bottom row. The bottom tab bar / safe-area inset was obscuring the last rows, requiring whole-page scrolling that broke navigation.

---

## v4.6 — Heatmap Continued
*2026-03-19*

- **Spread stat mode** — New "Spread" option in the Stat filter. Cells show each team's spread for that week (e.g. `-3.0`, `+7.5`), colored green (covered) or red (didn't cover). Requires the bundled `odds.js` data (generated from nflverse historical odds).
- **Score stat mode drilldown** — Tapping a cell in Score mode opens a full box score for that game (final score, passing/rushing/receiving leaders for both teams) instead of the standard player drilldown.
- **Spread mode drilldown** — Tapping a cell in Spread mode opens the same box score layout. The game header shows each team's spread and O/U line directly under the matchup; covered results are green, didn't cover is red; Over/Under result is shown without color.
- **Color filter hidden in Spread mode** — The Color filter is hidden when Spread is selected (it has no meaning for cover/no-cover coloring), except the team colors toggle remains visible when a favorite team is set.
- **"Covers" column header** — The AVG column header changes to "Covers" when viewing Spread mode, reflecting the win-loss cover record shown.
- **Renamed filters** — "Vegas Odds" → "Spread", "Game Score" → "Score".
- **Player data cache auto-clear on version bump** — The `nfl_pc_*` localStorage cache is now automatically cleared when the app version changes, preventing stale player data (wrong team attribution, missing ESPN IDs) from persisting across deploys.
- **Phase filter hidden for offense-only modes** — The Phase (Offense/Defense) filter is no longer shown when Rec Yds, Rush Yds, Score, or Spread is selected — those modes are offense-only.
- **Home/Away filter respected in week sort** — Filtered cells now correctly show a faded dash (instead of live color/value) when the week sort is active and the game doesn't match the location filter.
- **Desktop heatmap height fix** — Grid now fills available vertical space on desktop. The tab bar height (49px) was incorrectly subtracted even though the tab bar is hidden at lg+.
- **Heatmap → Statistics year range fix** — Player links from the heatmap now open the correct full career year range. `playerMeta.experience` was absent, causing the year list to default to current year only.
- **Heatmap initial render fix** — Heatmap now renders immediately after Load Stats without needing to visit another Companion tab first. `loadPlayers()` is now called on mount.

---

## v4.6.1 — Score Mode Cell Fix
*2026-03-19*

- **Score mode inline display** — Heatmap cells in Score mode now show the final score as `X-X` (team score · opponent score) with both team abbreviations in small text underneath (e.g. `28-14` / `KC · DEN`), replacing the previous stacked single-number layout.

---

## v4.6.2 — Matchup Projection Overhaul
*2026-03-20*

- **Recent-weighted projection base** — Projection now blends recent form (60% last 4 games) with season average (40%), so hot or cold streaks propagate into the projected value within weeks instead of waiting for the full season average to move.
- **oppFactor accuracy fix** — `getLeagueAvgPPG` now aggregates fantasy points by team-game (matching the scale of `ptsAllowedPerGame`). Previously it returned a per-player-game average (~10 pts) while `ptsAllowedPerGame` was a team-game aggregate (~30 pts), causing `oppFactor` to always be inflated and pinned to the 1.45× cap regardless of actual defense quality.
- **Projection range fix** — Floor/ceiling are now expressed as fractions of `seasonAvg` applied to the projected value, guaranteeing the projection always falls within its own min–max range. Previously, percentile bounds anchored to `seasonAvg` could produce a ceiling below the `blendedBase`-driven projected value.
- **IQR floor/ceiling** — Floor/ceiling now use the true 25th/75th percentile (IQR) of historical game scores instead of averaging the lower/upper quartile halves, producing a tighter and more representative range.
- **Home/Away factor threshold** — Lowered from ≥3 games to ≥1 game, so the location factor activates from the first game played.
- **Home/Away row hidden when neutral** — The Home/Away breakdown row is no longer shown when the location factor is effectively 1.00× (no meaningful split data).
- **Matchup drilldown Stats link** — Player name header in the matchup drilldown now includes a **Stats →** button that navigates directly to the player's Statistics page.
- **Heatmap filter bar tooltip** — Vegas Odds info text replaced with an ℹ icon tooltip inline in the filter bar row; no longer pushes the heatmap grid down when switching stat modes.
- **AVG column hidden in Spread mode** — The AVG column is hidden when viewing Spread/O/U mode since it has no meaningful signal (was showing 0.0).
- **Heatmap tile width consistency** — Score mode cells are now the same width as all other stat modes (40px).
- **Heatmap filter bar wrapping fix** — Filter bar no longer wraps to a second line when switching stat modes.
- **Player stats year range fix** — Statistics page accordion no longer lists years a player had no recorded activity. Years with no data are now silently probed and hidden before the user expands them.
- **Heatmap offense mode data fix** — Fantasy Points / Rec Yds / Rush Yds in offense mode now shows each team's own offensive output (points allowed by that defense) instead of the opposing offense's stats.
- **Heatmap player link year range fix** — Player links from the heatmap now open the correct full career year range on the Statistics page.

---

## v4.6.3 — Browser Back Navigation + Bug Fixes
*2026-03-21*

- **Browser back button** — The browser back button now navigates within the app. Tab changes, sub-navigation, and Statistics team/player drill-downs are each tracked as browser history entries. Pressing back walks through navigation in reverse instead of exiting the app.
- **Statistics external navigation fix** — The Statistics page now renders identically whether accessed via manual browse or an external link (Heatmap player link, Matchup Stats → link). External navigation now passes the player's position at all call sites, and `PlayerBrowser` enriches the player object from the cached ESPN roster to fill in jersey number, full position name, and status — making the hero card and stat columns complete.
- **Heatmap offense color scheme fix** — High points allowed (easy matchup) now correctly shows green and low points (tough matchup) shows red in Offense phase. The gradient was previously inverted.

---

## v4.7 — Waiver Wire Enhancements
*2026-03-21*

- **Player links** — Player names in the Waiver list now link to the player's Statistics page, with a contextual "← Waiver" back button matching the pattern used in the Heatmap and Matchup drilldown
- **Projected points column** — A new Proj column shows each player's projected fantasy points for the upcoming week using `projectPlayer()`, factoring in opponent strength, home/away, and recent form
- **Sortable columns** — All three data columns (Proj, Season, 4-Wk Avg) are now clickable column headers that sort the list; the active sort column is highlighted and shows a ↓ indicator
- **Trending indicator** — Players whose recent 4-week average is ≥ 25% above their season average (and at least 2 pts higher) show a green ↑ HOT badge next to their name
- **Upcoming opponent** — Each player row now shows their next opponent abbreviation in small text below their position/team line

---

## v4.7.1 — Waiver Performance Patch
*2026-03-21*

- **Defense table pre-computation** — `buildDefenseTable()` now runs once when stats load instead of `getOpponentStrength()` being called per player. Defense strength lookups are now O(1) table reads instead of a full weekly-stats scan per player.
- **League average pre-computation** — `getLeagueAvgPPG()` is pre-computed once per position (5 total) and passed into `projectPlayer()` instead of recomputing it for every waiver player. `getLeagueAvgPPG` is now exported from `projectionEngine.js`; `projectPlayer` accepts optional `leagueAvg` and `skipOpponentLookup` params to allow callers to bypass the internal scan entirely.
- **Projection/filter memo split** — Projection enrichment is now a separate memo from filtering and sorting. Changing position filter, sort column, or search term no longer triggers projection recomputation — only underlying data changes do.
- **Debounced search** — The search input is debounced at 200ms, preventing per-keystroke re-renders of the player list.
- **`myRoster()` memoized** — The `myRoster()` context function is now called inside a `useMemo` in the waiver component instead of on every render.

---

## v4.8 — League Browser
*2026-03-21*

- **League tab** — New "League" sub-tab added to the Companion section, positioned between Waiver and Heatmap.
- **Opponent roster view** — Browse any league member's full roster via a scrollable owner selector that defaults to your own team. Each roster shows the same depth as the Roster tab: players grouped by position with season pts, avg PPG, positional rank, and a tappable weekly breakdown sheet.
- **Draft capital grid** — League-wide horizontally scrollable grid showing every team's currently owned draft picks organized by year and round (capped at 5 rounds). Own picks show as filled amber dots; acquired picks show the originating team's abbreviation as a blue badge; traded-away picks show as an empty dim circle. Teams are sorted by total picks held so pick-rich teams surface to the top. Year columns are grouped with round sub-headers (R1, R2…).
- **Picks data** — Fetches `/league/{leagueId}/traded_picks` from the Sleeper API on demand. Constructs the full pick ownership matrix: each team implicitly owns all their own picks; traded picks are resolved to their current owner. Handles edge cases including picks traded back to the original team.

---

## v4.8.1 — Draft Picks Round Cap Fix
*2026-03-21*

- **Raised round limit** — Draft capital grid now shows all rounds from the league's `draft_rounds` setting instead of truncating at 5. Raises the internal cap to 36 to accommodate dynasty startup drafts (25+ rounds) and deep redraft leagues.

---

## v4.9 — Player Comparison
*2026-03-21*

- **Companion Compare tab** — New "Compare" sub-tab in the Companion view. Search any two players from your Sleeper player pool (rostered or free agents) and compare them side-by-side: season pts, avg PPG, last 4-week form, positional rank, projected points, floor/ceiling range, and season stat totals. The winner of each stat is highlighted in amber. Supports all skill positions (QB/RB/WR/TE/K).
- **Statistics Compare mode** — "Compare" toggle button in the Statistics player browser launches a side-by-side mode. Search any two ESPN-rostered players and view their current-season and career stats head-to-head with per-stat delta highlighting. Compare mode is position-aware — stat rows shown depend on the position group of the selected players.

---

## v5.0 — Unified Compare Tab
*2026-03-22*

- **New top-level Compare tab** — Replaces the separate compare experiences in Statistics and Companion with a single unified 4th top-level tab ("Compare"), accessible from the sidebar (desktop) and bottom tab bar (mobile). Removed the "Compare" sub-tab from Companion and the "Compare" toggle from Statistics.
- **Single picker, all 32 rosters** — Player search uses the shared ESPN roster search with full smart-search: player names, team nicknames/cities/abbreviations, position full names and plurals, conference, division, and natural language ("RBs in Detroit", "QBs playing for the Bears"). Tappable search guide chips shown when the picker is empty.
- **Stats panel** — Year navigation (2018–current + Career totals) with on-demand fetching and per-year caching. Shows GP, GS, Snap%, and full position-specific stats. Inline loading spinners per slot. Win highlighting in amber.
- **Fantasy panel** — Visible when a Sleeper league is connected. Shows season pts, avg PPG, last 4 weeks, positional rank, and projection range (floor/projected/ceiling). Automatically matches ESPN players to Sleeper IDs via `espn_id` field with name+position fallback.
- **Trade panel** — Stub placeholder for the Trade Agent (coming later in v5.0).
- **Shared utilities** — Extracted `parseSearchQuery`, `SEARCH_PATTERNS`, `matchesFilter` to `src/utils/parseSearchQuery.js`. Added `src/utils/espnSleeperMatch.js` for ESPN→Sleeper player ID matching.

---

## v5.1 — Compare Upgrades
*2026-03-22*

- **Team-colored player slot backgrounds** — Each filled player slot in the Compare tab now renders a team-colored hero gradient (matching the Statistics player profile style), complete with a city map watermark at low opacity and a vertically centered team logo watermark on the right edge. Text and button colors adapt to light/dark based on background luminance.
- **Cross-position stat coverage** — Compare mode now calls `getStatRows()` for each player's position independently and merges the resulting sections. A RB vs QB comparison shows both Rushing and Passing stat sections, with `—` where a player has no data for the opposing position's stats.

---

## v5.0.1 — Compare Mode Fixes
*2026-03-22*

- **Stats panel — full position coverage** — Replaced hand-coded `COMPARE_STATS` table with `getStatRows()` from `playerMetrics.js`, the same source used by the Statistics tab. All positions now show the full section-grouped stat set with an Advanced toggle.
- **Stats panel — rank badges** — Per-stat ESPN rank badges now display under each value using `buildRankMap()`.
- **Stats panel — TD/INT ratio** — QB advanced stats TD/INT ratio now renders correctly per player. Previously always showed `—` because derived rows had `key: null`; fixed by adding a `computeForMap` callback that computes the ratio from each player's individual stat map.
- **Stats panel — year selector** — Year pills are now filtered to years from each player's rookie season onwards (derived from `experience` field), hiding irrelevant historical years.
- **Search modal** — Player picker converted from a bottom sheet to a centered fixed-size modal. The search box stays stationary as results load in. Background scroll is locked while the modal is open.
- **Statistics → Compare** — Player profile hero cards in the Statistics tab now include a Compare button. Tapping it navigates to the Compare tab and pre-populates that player in slot A.
- **Fantasy panel — season total header** — Each player's season fantasy total is now displayed prominently at the top of the Fantasy panel as a large number, above the stat table.
- **Fantasy panel — scoring rate labels** — Each stat row in the breakdown now shows the scoring multiplier (e.g. "+4 pts", "0.04 pts") as a sub-label under the stat name in the center column.
- **Fantasy panel — season high/low** — Added Season High and Season Low rows showing the player's actual best and worst single-game point totals for the season.
- **Fantasy panel — snap % and games played** — Added Games and Snap % rows to the Season section, computed from Sleeper season stats (`gp`, `off_snp`, `tm_off_snp`).
- **Player status** — Injury and roster status now displayed as colored badges in the Statistics player profile hero, the Compare tab player slots (ESPN status), and the Fantasy panel player header (Sleeper `injury_status`).
- **Alpha badge** — Compare tab now shows an α badge in the sidebar nav and bottom tab bar.
- **Guide** — Added Compare mode content to the Guide modal with 7 steps covering search, stats, year navigation, fantasy, rankings, ESPN→Sleeper matching, and the Trade panel stub.

---

## v5.5 — Trade Agent
*2026-03-22*

- **Trade tab** — New "Trade" sub-tab in the Companion section. Build full multi-player, multi-pick trade proposals with live KTC-powered valuations.
- **Two-column trade builder** — Your side and their side displayed side-by-side (stacked on mobile). Add players and draft picks to either side; each asset shows its individual KTC value and the projected new side total after adding it.
- **Owner carousel** — Select a trade partner from the league's owner list. The partner's roster automatically populates the "Their Side" picker. "Search All Players" remains available at all times to add players from any roster.
- **Live KTC values** — Trade values fetched from KeepTradeCut via the existing proxy. Format (Dynasty/Redraft) and league type (1QB/Superflex) are auto-detected from your Sleeper league settings — no manual toggles.
- **Draft pick valuation** — Draft picks are valued using KTC's RDP (dynasty pick) entries. Pick quality (Early/Mid/Late) is determined from current standings. Dynasty data is always fetched alongside redraft data so picks have values regardless of league type.
- **League-adjusted values** — KTC baseline values are tuned to your league's specific scoring settings. Adjustments cover: reception scoring (PPR/HPPR), passing TD points, TE premium, interception penalty, fumble penalty, big-play yardage bonuses (300/400 pass, 100/200 rush, 100/200 receiving), first-down bonuses, and positional scarcity from starter slot counts. Multipliers are clamped to ±40% to prevent distortion. Recalculate automatically from live Sleeper settings.
- **Trade verdict** — Value gap bar and verdict label (Fair / Favors You / Favors Them) update live as assets are added or removed.
- **Suggest Package** — Auto-suggests 1–3 asset combinations from the deficit side's available roster to close the value gap.
- **Valuation info modal** — "How values are calculated" modal explains KTC methodology, baseline assumptions, and all league-specific adjustments applied to your league with a position multiplier table.
- **Entry points** — "Trade" button on your own Roster player rows pre-populates that player on your side. "Trade" button on opponent players in the League tab pre-populates the player on their side and auto-sets the trade partner. "Build Full Trade" button in the Compare tab's Trade panel navigates to the Trade tab with both compared players pre-loaded.

---

## v5.5.1 — Trade Agent Polish
*2026-03-22*

- **TE premium bug fix** — `bonus_rec_te` was silently dropped by `importLeagueScoring` because it isn't a raw stat key. Fixed by extending the import filter to accept any key in `DEFAULT_SCORING`. `calcPoints` and `calcPointsFromTotals` now accept an optional `position` parameter and apply the TE reception bonus when `position === 'TE'`. The Trade picker's season pts display and KTC multiplier for TE position now correctly reflect the league's TE premium.
- **Filter pill theming** — Selected state of pill filter buttons (Compare tab panel selector, Trade action buttons) now uses `var(--color-signature)` instead of `var(--color-accent)`, so they follow the optional team color theme.
- **Search All Players** — Moved from a small inline button to a full-width prominent button below the roster carousel in Trade Agent view. Always visible when KTC data is loaded.
- **"Trade Agent" label** — Section header renamed from "Trade Partner" to "Trade Agent".
- **"Refine Trade" button** — "Suggest Package" renamed to "Refine Trade" throughout the Trade Agent UI.

---

## v5.5.2 — Trade Picker Player Cards
*2026-03-22*

- **Team-colored player rows** — Each player row in the Trade picker is tinted with the player's team primary color (light/dark mode aware via `TEAM_COLORS`). A 3px left border uses the full team color as an accent; the background is a subtle `~13%` opacity tint so text remains legible against `var(--color-label)`.
- **Team logo watermark** — Each row renders the team logo at 10% opacity as a watermark behind the player info, via ESPN's logo CDN.
- **Positional rank** — Shows `#N POS` (e.g., `#3 WR`) next to position/team using `computePositionalRanks` across all rostered players. Rank label inherits the team accent color.
- **Avg PPG** — Displays the player's season average points-per-game (`season pts ÷ gp`) as `X.X avg` on the subtitle line.
- **Sleeper → TEAM_COLORS key normalization** — Added `SLEEPER_TEAM_MAP` to handle abbreviation differences (LAR → la, WAS → wsh, JAC → jax, LVR → lv) so Rams, Commanders, Jaguars, and Raiders rows render correctly.

---

## v5.5.3 — Trade Builder Team Theming
*2026-03-22*

- **Team colors in trade builder** — Player cards in the main Trade Agent view (both sides of the trade and the partner roster preview) now use the same team color theming introduced in v5.5.2: a 3px left border in the team primary color, a subtle tint background (~13% opacity), and a team logo watermark at 10% opacity. Light/dark mode aware via `TEAM_COLORS`.

---

## v5.5.4 — Trade Theming Refinements
*2026-03-22*

- **Their Side unthemed** — Team color theming (tint bg, left border, logo watermark) now only applies to "Your Side" player cards. "Their Side" cards use the flat neutral fill background.
- **ValueBar simplified** — The value comparison bar now uses `var(--color-accent)` (blue) for your share and `var(--color-label-quaternary)` (dim) for their share, consistently, regardless of who is leading. Removed the signature/team color from the bar.

---

## v5.5.5 — Trade Agent Stats & Logo Fix
*2026-03-22*

- **Positional rank + avg PPG in Trade Agent** — Player cards in the main Trade Agent builder now show positional rank (e.g. `#3 RB`) and average fantasy PPG for the season, matching the detail level of the picker modal.
- **Logo overlap fix** — Team logo watermark in the trade picker modal is now scoped inside the player text area, preventing it from overlapping the KTC value column when browsing opponent rosters.

---

## v5.5.6 — Compare Mode Theming & Navigation
*2026-03-22*

- **Stats / Fantasy / Trade tab bar** — Replaced the pill-style panel selector in the Compare tab with a proper horizontal tab bar using the `season-tabs` / `season-tab` pattern, consistent with the Companion sub-navigation. Active tab has the signature underline indicator.
- **Team color theming in Compare player slots** — Filled player slots now use the same treatment as Trade Agent cards: team primary color 3px left border, subtle ~13% opacity tint background, and a team logo watermark scoped inside the text area. Light/dark mode aware. Replaces the previous gradient + city map hero style.
- **Team color theming in Compare picker** — Player rows in the search modal now show team color tint background, left border, and logo watermark — matching `TradeRosterPicker`. Headshot size unified to 36px.

---

## v5.5.7 — Compare Trade & Roster Bug Fixes
*2026-03-22*

- **Compare year pill theming** — Active year pill in the Compare Stats panel now uses `var(--color-signature)` (amber/team color) instead of the fixed blue accent, consistent with the rest of the app's active states.
- **Trade Agent carousel scrollbar** — Hidden the browser scrollbar on the owner carousel in the Trade Agent (desktop). Scroll remains functional but the track is no longer visible.
- **Companion Roster column alignment** — Season and Avg/G column headers are now correctly aligned above their respective data columns. The Trade button's reserved width is now accounted for in the header row spacer.
- **Compare → Trade format auto-detection** — Removed the Dynasty/Redraft and 1QB/Superflex manual toggles from the Compare Trade panel. Format and league type are now auto-detected from Sleeper league settings, matching the Trade Agent behavior.
- **Trade analysis copy** — Changed "additional assets" to "additional asset value" in the Compare Trade analysis text for clarity.
- **Build Full Trade button theming** — Button now uses `var(--color-signature)` (amber/team color) instead of the fixed blue accent.
- **Compare Trade hero cards** — Player cards in Compare → Trade now use the full Trade Agent card style: team color 3px left border, tint background, headshot avatar, and team logo watermark. Light/dark mode aware.
- **Build Full Trade roster guard** — Button is now disabled and greyed out unless exactly one of the two compared players is on your own roster. The player on your roster is always routed to the "Your Side" of the trade. If neither or both players are on your roster, the button is non-clickable.
- **Roster → Trade entry point** — Clicking Trade on a player in Companion Roster now immediately shows the player card in the Trade Agent even before KTC data finishes loading. Player name and avatar appear instantly; the KTC value populates once the data resolves.

---

## v5.5.8 — Compare & Trade Agent Polish
*2026-03-23*

- **Compare tabs at top** — Stats/Fantasy/Trade tab bar is now always rendered at the very top of the Compare view, above the player slot headers, matching the position of tabs in Statistics and Companion. Tabs are always visible regardless of whether players are selected.
- **Compare Trade — no duplicate player headers** — Player name and avatar removed from the Compare Trade value cards; the player slots above already show this information. Cards now show only the KTC value, value bar, and "not in KTC data" notice.
- **Build Full Trade — disabled explanation** — When the Build Full Trade button is greyed out, a hint line now explains why: "One player must be on your roster to build a trade."
- **Roster → Trade entry point fixed** — Clicking Trade on a player in Companion Roster now correctly pre-populates that player on Your Side when you subsequently select a trade partner. Previously, selecting a partner cleared the entire trade (including pre-populated players from entry points); now only Their Side and picks are reset on partner change.
- **Their Side team color theming** — Opponent player cards on Their Side in the Trade Agent now display the same team color treatment as Your Side: team primary color 3px left border, subtle tint background, and team logo watermark. Light/dark mode aware.

---

## v5.5.9 — Compare Hero Card Unification & Light Mode Border Fix
*2026-03-23*

- **Compare Trade unified hero card** — The KTC asset value is now embedded directly inside the player slot hero card in the Trade tab. The value number and value bar appear below the player name/position as an inline extension of the card, so the team logo watermark, player identity, and trade value all live in one unified card. The separate value card section below has been removed.
- **Light mode team color border contrast** — Team color left borders on player cards (Compare player slots, Trade Agent cards) are now darkened by 45% when the team's primary color has high luminance in light mode (e.g. Steelers gold `#FFB612`). The border is now clearly visible against the light cream background without affecting the subtle tint background or dark mode appearance.

---

## v5.6.0 — Compare Polish & Trade Analysis
*2026-03-23*

- **Compare hero card logo overlap fixed** — The KTC value bar and divider line in the Trade tab player hero card no longer render behind the team logo watermark. Right padding (`pr-10`) pushes the bar and border to clear the logo area.
- **Beta badge contrast fixed** — The "Beta" label on the Companion tab (sidebar and bottom tab bar) now uses `var(--color-signature-fg)` instead of hardcoded `#000`. When a dark team color overrides `--color-signature`, the badge text remains legible.
- **Compare → Statistics link** — Player names in the Compare view hero card are now clickable links (underlined, accent-colored) that navigate directly to that player's Statistics page with a "← Compare" back button.
- **Compare → Fantasy hero card** — The season total hero now also shows the player's average PPG and fantasy positional rank (e.g. `WR7`) in addition to season points.
- **Trade Analysis — fairness tier** — A color-coded verdict label ("Fair Trade", "Minor Edge", "Moderate Overpay", "Significant Overpay") is now shown at the top of the Trade Analysis section based on the gap percentage.
- **Trade Analysis — pick equivalence** — When there is a value gap, the analysis now includes a note showing the closest KTC draft pick entry by value (e.g. "Gap is roughly equivalent to a 2026 Mid 2nd (2,100)"), giving a concrete reference point for what the deficit is worth.

---

## v5.6.1 — Trade Analysis KTC Enrichment
*2026-03-23*

- **Trade Analysis — age & dynasty window** — Each player's age (from KTC) is now shown in a compact two-column row at the bottom of the Trade Analysis section, with a dynasty window label: Emerging (< 23), Prime (23–26), Late prime (27–29), Veteran (30+).
- **Trade Analysis — 7-day value trend** — KTC's `overall7DayTrend` for each player is shown as a color-coded "7d Trend" row (▲ green for rising, ▼ red for falling). Only displayed when at least one player has a trend of ±5 or greater; flat weeks are suppressed.
- **Compare Trade hero card cleanup** — Removed the divider line and value bar from the player hero card KTC extension. Now shows a clean "Trade Value X,XXX" label in-line with the player info.

---

## v5.6.2 — Global Signature Color Contrast Fix
*2026-03-23*

- **Signature background text contrast — global fix** — All pill filters, tab buttons, carousel selections, and section headers that use `var(--color-signature)` as a background were using hardcoded `#0C0F14` (near-black) for the text color. When a dark team color overrides `--color-signature` (e.g. Ravens purple, Bears navy), this produced dark-on-dark unreadable text. All instances now use `var(--color-signature-fg)`, which is computed dynamically (white for dark signature colors, dark for light ones). Fixed in: `CompanionLeague`, `CompanionTrade` (owner carousel + YOUR SIDE header), `CompanionDefense`, `CompanionWaiver`, `CompanionRankings`, `CompanionConnect`, `ScoringSettings`, `App.jsx`.

---

## v5.6.3 — Trade Analysis Deep Insights
*2026-03-23*

- **Position-adjusted dynasty windows** — Age phase labels (Emerging, Prime, Late Prime, Veteran) are now calibrated per position. QBs peak later and age more gracefully than RBs (QB prime: 25–35, RB prime: 22–26, WR prime: 23–29, TE prime: 24–30).
- **Trade Analysis — Buy/Hold/Sell signal** — Each player now shows a color-coded signal badge (green Buy / amber Hold / red Sell) derived from their career phase and 7-day market trend.
- **Trade Analysis — Prime Years Left** — In dynasty mode, each player shows how many prime seasons they likely have remaining based on their age and position. Color-coded: green (4+), amber (2–3), red (0–1).
- **Trade Analysis — Player Outlook blurbs** — A concise narrative sentence per player now synthesizes their age, position, prime window, and prime years remaining into an actionable insight (e.g. "Mahomes has ~5 prime years left as a QB — a core dynasty asset.").
- **Trade Analysis layout** — The analysis section now uses a labeled "Player Outlook" sub-header, and the two-column rows for Age, Signal, Prime Left, and 7d Trend are consistently formatted.

---

## v5.6.4 — Trade Agent Polish
*2026-03-23*

- **"Your Side" / "Their Side" header contrast fixed** — The header label text in Trade Agent used hardcoded `#0C0F14` when that side was the leader (highlighted with `var(--color-signature)` background). Now uses `var(--color-signature-fg)` so dark team color overrides remain readable.
- **Refine Trade — % difference shown** — Each suggested package now shows the point delta as a percentage of the total gap (e.g. "+500 (+8%)"), making it easier to judge how close a suggestion comes to balancing the trade.
- **Value comparison bar redesigned** — The favorability bar section is now a card with both side totals prominently labeled, the gap value and % displayed center-stage, a taller bar, and the verdict label below. Values are immediately scannable without reading the side cards.
- **Draft picks beyond round 3 now valued** — `MAX_ROUNDS` cap removed from `buildRosterPicks`; the round count is now driven entirely by `league.settings.draft_rounds` and traded pick data. Picks in rounds 4+ that KTC doesn't publish values for are now estimated by scaling a mid-3rd round pick by a decay factor (Round 4 ≈ 25%, Round 5 ≈ 12%, Round 6+ ≈ 5% of mid-3rd value), so they appear in the trade builder with a reasonable non-zero value rather than "—".

---

## v5.6.5 — Trade Refinement: Remove & Swap Suggestions
*2026-03-23*

- **Refinement Options now suggest removals and swaps, not just additions** — "Refine Trade" previously only added assets to the weaker side (trade creep). It now evaluates four strategies:
  - **Add** (existing): add assets from the deficit side's roster to close the gap
  - **Remove**: drop an asset from the surplus side whose value is closest to the gap
  - **Swap (surplus side)**: replace an expensive asset on the stronger side with a cheaper one from that same roster
  - **Swap (deficit side)**: upgrade a lower-value asset on the weaker side to a higher-value one from that same roster
- **Refinement Options renamed** — Section header changed from "Suggested Additions (Your/Their Side)" to "Refinement Options", with per-option colored action badges (ADD / REMOVE / SWAP) and the target side labeled in the description line.
- **Remaining gap shown per suggestion** — Each option now shows the gap that would remain after applying it (e.g. "~500 remaining (8% of gap)") rather than the raw delta, making it easy to compare how close each option gets to even.

---

## v5.6.6 — Redraft Pick Valuation Overhaul
*2026-03-23*

- **Draft picks now valued correctly for redraft leagues** — KTC's RDP (dynasty pick) values are designed for dynasty leagues and wildly misprice picks in a redraft context: they front-load nearly all value into rounds 1–3 and make later rounds near-worthless. For redraft leagues, pick values are now computed from KTC's actual redraft player rankings: all non-pick KTC players are sorted by their redraft value and bucketed into draft rounds (league size players per round). The value for each round is the median player value in that bucket, discounted 15% for pick uncertainty. This model scales correctly to any number of rounds (e.g. 17-round bestball drafts), and ensures that a 5th-round pick is valued like a 5th-round player — not like a throwaway.
- **Pick valuation is league-size aware** — A 3rd-round pick in a 10-team league corresponds to picks 21–30 overall, while in a 14-team league it's picks 29–42. The bucketing accounts for this automatically.
- **Dynasty leagues unchanged** — KTC RDP entries continue to be used directly for dynasty-format leagues, where they are the correct model.
---

## v5.6.7 — Trade Analysis: Fantasy Performance Stats
*2026-03-23*

- **Buy/Hold/Sell signals removed from Trade Analysis** — These signals were derived from KTC 7-day market trends and dynasty career phase logic. They are not applicable to redraft leagues, and misleading when used outside a dynasty context. The Signal row has been removed from the Player Outlook section.
- **Season PPG added to Trade Analysis** — Player Outlook now shows each player's points-per-game for the current season, calculated using the league's actual scoring settings. Requires Sleeper stats to be loaded.
- **Recent Form added to Trade Analysis** — Shows the player's average fantasy points over their last 1–4 active (non-zero) weeks, with a green/red color indicator for hot/cold streaks relative to season average. Labeled with the number of weeks used (e.g. "18.4 L4").

---

## v5.6.8 — Player Outlook Enhancements
*2026-03-23*

- **Team row added to Player Outlook** — Always shows each player's NFL team (from Sleeper roster data) without requiring stats to be loaded.
- **Season Rank row added to Player Outlook** — Shows each player's positional rank for the season (e.g. "WR4") once stats are loaded, using the same ranking computation as the Trade Agent.
- **Stats auto-load when Compare Trade panel is open** — Previously, Season PPG and Recent Form only appeared if the user had already visited the Companion tab. The Trade panel now triggers `loadSeasonStats` and `loadPlayers` automatically when a Sleeper league is connected and stats aren't loaded yet. A "loading stats…" label appears next to "Player Outlook" while loading.

---

## v5.6.9 — Player Outlook: Top-10 Finishes + Defense Split
*2026-03-23*

- **Top-10 Wks row** — Shows how many weeks each player finished in the top 10 at their position (e.g. "8/16"). Color-coded: green ≥50%, amber ≥30%, red <30%. Requires Sleeper stats.
- **D Split row** — Shows each player's average fantasy score against tough defenses (bottom-third pts allowed) vs. soft defenses (top-third pts allowed), displayed as "14.2 · 22.8". Red = tough, green = soft. A wide gap indicates a matchup-dependent player; similar values indicate consistency. Uses the same defense table as the heatmap defense view. Requires Sleeper stats + schedule map.
- Both metrics are scored using your league's actual scoring settings, not KTC data.

---

## v5.7.0 — Trade Analysis: Per-Stat Position Rankings
*2026-03-23*

- **Stat Rankings section in Player Outlook** — Shows a row for each stat category where either player ranks in the top 15 at their position. Both players' ranks are shown side by side even if one doesn't crack the top 10 (shown as `—` if no meaningful output in that category). Sorted by the stronger rank between the two players. Color-coded: green = top 5, amber = top 10, default = 11–15.
- **Position-specific stat categories**: QB (Pass TDs, Pass Yds, Rush TDs, Rush Yds), RB (Rush TDs, Rush Yds, Rec TDs, Rec Yds, Receptions), WR/TE (Rec TDs, Rec Yds, Receptions). All ranked within the player's own position group.
- **Works across positions** — When comparing a QB to a RB (e.g., evaluating a trade), each player is ranked within their own position group. Overlapping categories (e.g., Rush TDs) show both players' ranks from their respective pools.
- **Team row removed** from Player Outlook — redundant with the player hero card.
- **Top-10 Wks row removed** — replaced by the per-stat ranking breakdown.
- All rankings are based on Sleeper season stats scored with your league's settings.

---

## v5.7.1 — Player Outlook Clarity: Fantasy vs Raw vs Defense
*2026-03-23*

- **Player Outlook reorganized into labeled sections**:
  - **Fantasy Performance** — Szn Rank, Szn PPG, Recent L4. All use your league's scoring settings.
  - **Raw Stat Leaders** — Per-stat positional rankings (Pass TDs, Rush Yds, etc.). In-game stats only, not fantasy-scored.
  - **vs [Position] D** — Defense analysis with fpts by tier (see below).
  - Career metadata (Age, Prime Left) and KTC market data (7d Trend) remain at top/bottom.
- **Defense analysis redesigned**:
  - Position-specific sub-header: "vs Pass D" for QB, "vs Rush D" for RB, "vs WR D" for WR, "vs TE D" for TE.
  - Three tiers shown as separate rows: **Tough D** (red), **Mid D** (neutral), **Soft D** (green). Values are fantasy points from your scoring settings.
  - Defenses ranked by pts allowed to the player's own position group (QB fpts for Pass D, RB fpts for Rush D, etc.).
  - **TE combination view**: TE players also show a "vs WR D · passing game context" section — defenses ranked by WR pts allowed, TE player's fpts measured against those same defenses. Shows whether a TE's production tracks with passing game quality regardless of specific TE coverage.

---

## v5.7.2 — Player Outlook Tooltip & Label Polish
*2026-03-23*

- **Defense tier labels renamed** — "Tough D", "Mid D", and "Soft D" rows are now labeled "Tough Defense", "Mid Defense", and "Soft Defense" for clarity.
- **InfoTooltip added to Player Outlook sub-sections** — An ℹ icon appears next to each sub-section header explaining what data is shown and how it's computed:
  - **Fantasy Performance** — explains pts use league scoring settings; defines Szn Rank, Szn PPG, and Recent.
  - **Raw Stat Leaders** — clarifies in-game production only, not fantasy-scored; explains what "top 15" means.
  - **vs [Position] D** — explains defense tier split (thirds by pts allowed), what fpts values represent, and the specific position being ranked.
  - **vs WR D · passing game context** (TE only) — explains the WR defense proxy and what the TE's fpts values represent.
- **OutlookRow center column widened** — Increased from 68px to 96px to accommodate the longer "Tough Defense" / "Mid Defense" / "Soft Defense" labels without wrapping.

---

## v5.8.6 — Per-Tab Companion Guide
*2026-03-24*

- **Guide is now tab-aware in Companion** — The Guide action opens a guide specific to whichever Companion sub-tab is active (Roster, Rankings, Matchup, Waiver, League, Heatmap, Trade, Scoring). Each guide is concise: 2–4 steps covering what the tab does and how to use it. The previous single monolithic Companion guide has been replaced.
- **Trade Agent instructional text updated** — "Build your trade" card copy revised to: "Select a trade partner above, or begin adding players or picks to either side. Or tap Search All Players to search for any rostered player, including your own."

---

## v5.8.7 — Trade Agent: Partner Selection & Multi-Add
*2026-03-24*

- **Team chip now selects partner only** — Tapping a team chip updates the active trade partner and clears their side without auto-opening a roster modal. Re-tapping the same chip is a no-op.
- **View Roster & Picks modal** — New "View Roster & Picks" button (appears when a partner is selected) opens a full multi-add modal showing all of that partner's players (sorted by trade value) and owned draft picks. Each row has a `+` button; items can be added one-by-one without closing the modal. Already-added items show a checkmark and dim.
- **Search All Rostered Players: open by default** — The all-rosters picker now shows all players immediately on open (sorted by value, grouped by position) instead of displaying a search guide. No typing required to browse.
- **Position filter chips in search picker** — ALL / QB / RB / WR / TE / K / DL chips narrow the all-rosters player list independent of the text search.
- **Partial team name matching** — Typing a city or partial team name (e.g. "New", "Kansas", "Tampa") now matches rostered players on those teams, not just exact abbreviations.
- **Browse/search buttons moved below trade builder** — "View Roster & Picks" and "Search All Rostered Players" now appear below the Your Side / Their Side columns rather than above them.
- **Rankings: rank numbers stable during search** — Searching in Companion → Rankings no longer renumbers players; each player retains their true overall rank regardless of search filter.
- **Trade Agent: Their Side +Player locks to partner roster** — When a trade partner is selected, tapping "+Player" on Their Side opens a picker locked to that partner's roster instead of global search.
- **Trade Agent: adding to Their Side no longer wipes Your Side** — Selecting a partner for the first time via global search now only resets Their Side; Your Side players are preserved.
- **League → Trade button for own roster** — Players on your own roster in Companion → League now show a "Trade" button that navigates to Trade Agent with that player pre-loaded on Your Side.

---

## v5.8.5 — Trade Agent: Natural Language Search & Inline Builder
*2026-03-24*

- **Natural language player search** — Trade Agent's "Search All Players" picker now uses the same `parseSearchQuery` engine as Compare. Supports name, team nickname/city/abbreviation, position (full name, plural, abbreviation), conference, division, and combined queries ("WRs in Detroit", "QBs in the AFC North"). Shows a SearchGuide with example chips when the field is empty, identical to the Compare experience.
- **Trade builder always visible** — The Your Side / Their Side columns are shown immediately on load instead of behind a "select a trade partner" gate. No blank launch screen.
- **Instructions instead of favorability bar** — Before any player or pick is added, a "Build your trade" card explains how to use the builder. The Favorability bar and all analysis sections appear only after the first item is added to either side. KTC loading and error states are surfaced inline in the same card.
- **Their Side pick button disabled without partner** — The "+ Pick" button on Their Side is dimmed and non-interactive until a trade partner is selected, since pick ownership requires a specific roster.
- **Picker UI polish** — Picker modal header now matches Compare's style: bold title, × close button, magnifying glass icon in the search field, and click-outside-to-dismiss.

---

## v5.8.4 — Trade Agent: Own-Roster Search
*2026-03-23*

- **Search All Players includes your own roster** — The global "Search All Players" button now searches every rostered player in the league, including your own team. Own players are labeled "Your Roster" in accent color to distinguish them from opponents. Selecting your own player from global search routes the addition to Your Side automatically (no partner change, no reset). Selecting an opponent still sets the trade partner as before.
- **Correct empty-state copy** — Instructional text under the launch icon now reads "Choose a league member above, or tap Search All Players to find any opposing player."
- **Duplicate exclusion in global search** — Players already on either side of the trade are excluded from global search results (previously only the "Their Side" list was excluded).

---

## v5.8.3 — Full Sleeper API Scoring Coverage
*2026-03-23*

- **Complete Companion → Scoring coverage** — Every scoring option available in the Sleeper API now has a corresponding row visible when the "All" toggle is selected. Nine new sections added: Tiered Reception Bonuses (`rec_0_4` through `rec_30_39`), Position First Down Bonuses (`bonus_fd_qb/rb/wr/te`), Special Teams Player stats (`kr_yd`, `pr_yd`, `st_tkl_solo`, etc.), Game Threshold Bonuses (`bonus_pass_cmp_25`, `bonus_rush_att_20`), Combined Yardage Bonuses (`bonus_rush_rec_yd_100/200`), 2+ Sack and 10+ Tackle game bonuses, Kicker per-yard scoring (`fgm_yds`, `fgm_yds_over_30`), and three Team DST sections (Turnovers & Scoring, Points Allowed tiers ×7, Yards Allowed tiers ×9 + miscellaneous team stats). Defense big-play bonuses (`bonus_def_fum_td_50p/int_td_50p`) and the 3+ Pass Deflection bonus (`idp_pass_def_3p`) also added to existing IDP/Big-Play sections.

---

## v5.8.2 — Scoring Import Fix & Active-Only Toggle
*2026-03-23*

- **Big-play bonus values now import correctly from Sleeper** — Sleeper's `scoring_settings` endpoint omits the `bonus_` prefix for big-play fields (e.g. `pass_td_40p: 1` instead of `bonus_pass_td_40p: 1`). `importLeagueScoring` was storing the value under the short key but `calcPoints` looks up the `bonus_*` key, so all 9 big-play bonuses silently stayed at 0. Fixed by adding the 9 short-form keys to `SCORING_SETTINGS_ALIASES` so they resolve to the correct internal `bonus_*` keys on import.
- **Companion → Scoring active-only toggle** — A segmented control ("Active" / "All") now appears next to the Sync button. Both options are always visible so the current selection is unambiguous. Default is "Active" — only scoring categories with non-zero values are shown. Switching to "All" reveals every supported scoring field including zeros.
- **Pick 6 Thrown now scored** — `pass_int_td` added to `DEFAULT_SCORING`, `STAT_TO_SCORING_KEY`, and `SCORING_SETTINGS_ALIASES` (maps Sleeper's `int_ret_td` key). Added to Companion → Scoring Passing section and to `ValuationInfoSheet` adjustment rows. KTC multiplier: a -5 pt/pick-6 penalty reduces QB values by ~7.5% vs baseline (rare event, ~0.3 pick-6s per game for an average QB).

---

## v5.8.1 — Big-Play Bonus Scoring
*2026-03-23*

- **9 big-play bonus fields now supported** — All Sleeper `bonus_*` fields for explosive plays are now scored, imported from Sleeper, displayed in Companion → Scoring, and factored into KTC value multipliers:
  - `bonus_pass_td_40p` / `bonus_pass_td_50p` — bonus pts per 40+/50+ yard passing TD (boosts QB)
  - `bonus_pass_cmp_40p` — bonus pts per 40+ yard completion (boosts QB)
  - `bonus_rush_td_40p` / `bonus_rush_td_50p` — bonus pts per 40+/50+ yard rushing TD (boosts RB)
  - `bonus_rec_td_40p` / `bonus_rec_td_50p` — bonus pts per 40+/50+ yard receiving TD (boosts WR/TE)
  - `bonus_rec_40p` — bonus pts per 40+ yard reception (boosts WR/TE)
  - `bonus_rush_40p` — bonus pts per 40+ yard run (boosts RB)
- **`STAT_TO_SCORING_KEY` extended** — Sleeper's weekly stat keys (`pass_td_40p`, `rec_40p`, etc.) now map to the correct scoring settings, so these events are counted from raw game data.
- **Companion → Scoring** — New "Big-Play Bonuses" section lists all nine fields with position context notes.
- **KTC multipliers updated** — `computeKtcMultipliers` factors each big-play setting into positional adjustments. Elite QBs, explosive WRs/TEs, and speed RBs are proportionally boosted when these settings are active.
- **ValuationInfoSheet** — Three new adjustment rows ("Big passing play bonus", "Big rushing play bonus", "Big receiving play bonus") appear when any of these settings are non-zero. KTC baseline now notes "Big-play TD/completion bonuses: None."
- **Matchup point values now show two decimal places** — Player scores in the head-to-head row were displaying to one decimal (e.g. `14.3 pts`) instead of two (`14.32 pts`).
- **IDP Hit on QB and Pass Defended now score correctly** — Sleeper's weekly stats use `idp_qb_hit` and `idp_pass_def` as stat keys, but `STAT_TO_SCORING_KEY` only mapped `idp_qbhit` and `idp_pd`. Both alternate keys are now aliased so these stats are picked up when calculating fantasy points from raw weekly data.
- **Position context propagated to all remaining scoring call sites** — 7 additional `calcPoints` calls were missing position, causing position-specific bonuses (`bonus_rec_te`, `bonus_rec_rb`, `bonus_rec_wr`, `bonus_rush_att`, big-play bonuses) to be silently skipped in the following paths:
  - `projectPlayer` in `projectionEngine.js` — `gamePts`, `recentPts`, and home/away split calculations all passed `pos` to `calcPoints`; projections for TEs/RBs/WRs in leagues with position bonuses were underestimating
  - `getDefenseStrength` — both the primary (opp-field) and secondary (schedule-derived) accumulation passes now pass `player.position`; defense strength ratings and matchup difficulty were understating pts allowed to premium-position players
  - `getLeagueAvgPPG` — league average PPG baseline now position-aware; affected `oppFactor` normalization in all projections
  - `CompanionDefense.jsx` — Defense Scored table computation and drilldown `getDefVal` callback both updated to pass `player.position`; IDP fantasy totals were undercounted for any position bonus setting

---

## v5.8.0 — Scoring True-Up
*2026-03-23*

- **`bonus_rush_att` now scored** — Per-carry bonus (e.g. 0.1 pts/carry for high-volume rushers) added to `DEFAULT_SCORING`, applied in `calcPoints` for RBs, surfaced in Companion → Scoring, and factored into KTC value multipliers (+1.5% per 0.1 bonus unit for RBs).
- **Position context threaded through all scoring call sites** — `bonus_rec_te`, `bonus_rec_rb`, `bonus_rec_wr`, and `bonus_rush_att` require knowing a player's position to apply correctly. Previously these bonuses were silently skipped everywhere except Companion → Trade. Fixed in:
  - `calcSeasonPoints`, `getRecentForm`, `getRecentAvg` in `scoringEngine.js` — all now accept optional `position` param
  - `getAvgPPG` in `projectionEngine.js` — accepts `position`; season PPG for TEs, RBs, and WRs now includes position-specific bonuses
  - `computePositionalRanks` — season scores use player's own position when ranking, so TE rankings properly include TE premium
  - `buildDefenseTable` — default value function now passes player position to `calcPoints`, fixing defense pts-allowed accuracy for TE/RB/WR-heavy weeks
  - **Companion → Roster, League, Rankings, Waiver, Matchup**: all per-player PPG and season pts calculations now pass position
  - **Compare → Fantasy panel**: Season Pts, Avg PPG, Last 4, Season High/Low all position-aware
  - **PlayerWeeklySheet**: per-week pts now includes position bonuses
  - **CompanionDefense drilldown**: pts breakdown and `getScoreBreakdown` now show position-specific bonus line items (e.g. "TE Rec Bonus", "Carry Bonus")
- **`ValuationInfoSheet`**: Carry bonus adjustment row added; baseline assumptions updated to list "Position reception bonuses" and "Per-carry bonus."

---

## v5.7.5 — Reception Bonus Import Fix
*2026-03-23*

- **Scoring settings now re-derived on startup** — `scoringSettings` was initialized from stale localStorage on every app load instead of re-importing from the persisted league data. `bonus_rec_te`, `bonus_rec_rb`, `bonus_rec_wr`, and any other fields added after the user's last league selection were silently missing. Now, if a league is saved, scoring settings are freshly derived from `league.scoring_settings` on every startup — no re-connection required.
- **TE/RB/WR reception bonuses visible in Companion → Scoring** — "TE Reception Bonus", "RB Reception Bonus", and "WR Reception Bonus" rows added to the Receiving section so per-position bonuses are visible alongside the base reception rate.

---

## v5.7.4 — Per-Position Reception Bonus Scoring
*2026-03-23*

- **`bonus_rec_rb` and `bonus_rec_wr` now scored** — Leagues that award extra per-reception points to RBs or WRs (independent of the base PPR rate) now have those bonuses applied when computing fantasy points. Previously only `bonus_rec_te` (the TE premium) was handled; RB and WR equivalents were silently dropped when importing from Sleeper.
- **KTC value multipliers updated** — `computeKtcMultipliers` now factors in `bonus_rec_rb` (+10% per bonus unit) and `bonus_rec_wr` (+12% per bonus unit) so league-adjusted trade values reflect per-position reception bonuses.
- **ValuationInfoSheet updated** — RB/WR reception bonus rows now appear in the "Your League's Adjustments" section when those settings are non-zero, alongside the existing TE premium row. The KTC baseline note now references TE/RB/WR reception bonuses collectively.

---

## v5.7.3 — Fantasy Stat Leaders
*2026-03-23*

- **Fantasy Stat Leaders section added to Player Outlook** — New section between Fantasy Performance and Raw Stat Leaders. Shows each player's positional rank for each stat category ranked by fantasy points earned, not counting stats. Only stat categories that have a non-zero scoring multiplier in your league are shown (e.g. receptions are excluded in standard scoring, included in PPR). Top-10 only. Color-coded: green = top 3, amber = top 7, default = 8–10.
- **TE premium aware** — For TEs, the receptions rank accounts for both the base reception points and the TE premium (`bonus_rec_te`), giving an accurate fantasy-weighted ranking.
- **Distinct from Raw Stat Leaders** — Fantasy Stat Leaders reflects scoring value (how many pts did this player generate from each stat); Raw Stat Leaders reflects production volume (how many yards, TDs, receptions). A player can rank lower in raw stats but higher in fantasy pts if their league values that stat heavily.

---

## v5.8.8 — Trade Agent Defensive Values & Wiki Seed
*2026-03-26*

- **IDP / D/ST fallback values in Trade Agent** — Defensive players with no KTC listing now get production-based fallback trade values anchored to the same value-per-PPG scale as skill positions. `aggregateSeasonStats()` now backfills `gp` from weekly entry count when Sleeper omits it for defensive rows, preventing active IDP/DST assets from collapsing to zero.
- **Trade pickers aligned for defensive players** — The selected-roster `+ Player` modal now uses the same defensive fallback value path as `View Roster & Picks`, exposes LB / DB / D/ST filter chips in global search, groups defensive sub-positions under DL / LB / DB / DEF, adds inline multi-add with persistent checkmarks in roster pickers, and suppresses misleading additive side totals when selecting a player would switch partners.
- **Trade picker UX polish** — Search inputs in the player picker now disable browser autocomplete/autofill behavior, sticky position headers in roster pickers render with an opaque background while scrolling, and already-added assets are visibly dimmed and locked from re-selection.
- **Valuation modal defensive scoring cleanup** — "How Values Are Calculated" now shows a shorter defensive valuation explanation and only renders IDP or D/ST scoring rows when that scoring type is actually enabled and active for the league.
- **Heatmap load-time optimization** — Companion → Heatmap now builds offense tables through a cached local path, shows a lightweight "Preparing heatmap…" loading state during stat enhancement, and avoids unnecessary table work while background enhancement is still running.
- **Repo docs starter** — Added an Obsidian-friendly `docs/` folder with linked notes for architecture, feature areas, edit entry points, and project conventions to seed a future in-repo wiki.

---

## v6.0 — Trade Suite
*2026-03-28*

- **Trade promoted to a top-level section** — Trade now lives outside Companion as its own app area, with sub-tabs for Agent, Intelligence, Upgrades, and Compare. Compare was moved under Trade, and the guide/navigation flows were updated to match.
- **Agent page simplified around the manual builder** — The former Trade Agent view now focuses on the core builder while proposal-heavy UI moved into its own Intelligence tab, reducing visual clutter in the main trade workflow.
- **Trade Intelligence split into two proposal modes** — Added `Fix Needs` for starter/depth upgrades and `Use Surplus` for moving roster strength into picks, need-fit players, or mixed return packages.
- **Partner-aware proposal engine expanded** — Trade Intelligence can now build packages up to three assets on either side, including player-plus-pick bundles, compensation picks coming back, and broader surplus-driven offers instead of only simple one-for-one ideas.
- **Proposal reasoning overhauled** — Suggestions now carry structured reason types and clearer copy for starter upgrades, thin depth, no playable fallback, surplus, schedule pressure, bye pressure, and pick compensation. Position labels in explanations remain uppercase, and low-value partner benefits now use depth language instead of misleading `0.0 PPG` upgrade phrasing.
- **Pick logic explained in the UI** — When draft picks are included, the reasoning text now explains why the pick is part of the package for both sides instead of treating picks as silent throw-ins.
- **Trade Intelligence cards redesigned as trading cards** — Proposal assets now render as portrait-style cards with team-color gradients, player headshots, featured KTC values, Give/Get badges, and responsive stat layouts that scale from compact mobile summaries to fuller desktop breakdowns.
- **Multi-asset proposal layout cleaned up** — Each player in a package now renders as its own card, picks are shown as distinct supporting chips instead of duplicated card content, and desktop rows pack more efficiently with wrap-aware layouts, orphan-row centering, and dense backfilling.
- **Trade entry points were rewired across the app** — Roster, League, Compare, and Trade proposal apply actions now route into the correct Trade sub-view, and Trade CTAs can send position-specific requests into Waiver with the relevant filter preselected.
- **Trade labeling and release badges updated** — The top-level Trade section is now marked Beta, Agent and Intelligence are tagged Beta, Upgrades is tagged Alpha, and Compare no longer carries a beta badge.

---

## v6.0.1 — Trade Card Desktop Readability
*2026-03-29*

- **Desktop proposal cards enlarged** — Trade proposal player and draft cards now use larger desktop width caps so the card face reads more comfortably on wider displays without falling back to blurry fractional scaling.
- **Desktop stat panels made more readable** — The `Game Stats`, `Fantasy`, and draft-card `Proj. Pick` sections now use larger desktop typography and spacing, improving legibility inside the lower info boxes.
- **Height syncing changed to content-safe min-height** — Proposal-card equalization now uses a synced minimum height instead of a fixed height, so larger cards can still grow tall enough for stat content without clipping while both sides of a package remain aligned.
- **Project memory updated for future card changes** — Added an explicit repo note that any proposal-card size adjustment must also be checked for desktop text fit, vertical expansion, and equal-height behavior.

---

## v6.0.3 — Upgrades Card Polish
*2026-03-29*

- **Upgrades Step 2 selected cards now stay uniform** — The selected-player rail in Trade → Upgrades now uses its own shared height sync, so multiple outgoing cards stay aligned instead of ending up at different heights.
- **Desktop selected-card proportions improved** — Upgrades selected cards now size more responsively on desktop and use a slightly wider desktop image proportion so they feel closer to real trading cards without changing the mobile layout.
- **Card copy and micro-interactions cleaned up** — Player-card stat headers now read `Stats`, and the Step 2 remove affordance now swaps the team-logo badge into an `X` in the exact same corner position instead of overlaying a second control.

---

## v6.0.4 — Trade Flow Cleanup + Mixed Asset Cards
*2026-03-29*

- **Stale Trade entry points removed** — Trade → Intelligence no longer exposes `View Roster and Picks`, so that page can no longer mutate Agent selections through an outdated control path.
- **Agent pickers now support multi-add** — Your Side player selection and both pick pickers in Trade → Agent now stay open for multi-select flows instead of closing after a single add.
- **Upgrades search state now invalidates correctly** — Trade → Upgrades clears stale loaded results when the selected target, outgoing pool, or pick/posture settings change, including after removing a selected player.
- **Empty outgoing pools now stay pick-led** — Trade → Intelligence / Upgrades no longer fabricate outgoing player packages when no outgoing players are selected, keeping search results aligned with the UI copy.
- **Mixed player-plus-pick proposals now render full draft cards** — Trade → Intelligence now renders draft picks as full cards in mixed packages instead of collapsing them into pill callouts, including mobile layouts.
- **Proposal card proportions tuned further** — Desktop card slots now widen more as equal-height syncing makes a package taller, improving the trading-card silhouette while preserving the shared-height behavior.

---

## v6.1 — Heatmap & League Polish
*2026-04-01*

- **Mouse-tracking border glow on proposal cards** — Interactive trade proposal player cards now show a team-colored border glow that follows the mouse cursor, intensifying at the nearest edge. Implemented via a new `useCardGlow` hook (`src/hooks/useCardGlow.jsx`) using CSS `mask-composite: exclude` on a radial-gradient overlay.
- **Automatic glow color contrast** — When a team's glow color is too similar to the card background (e.g. Browns orange-on-orange), the hook detects Euclidean RGB distance and swaps to a contrasting neutral (white in dark mode, dark navy in light mode).
- **Light mode directional outer shadow** — Light mode adds a directional `box-shadow` that shifts toward the mouse position, providing a soft colored glow outside the card border since the masked border alone is too subtle against the light page background.
- **Glow uses team primary color** — The glow color is derived from the team's vivid primary color rather than the palette's `accentColor`, which was contrast-adjusted for text and resolved to near-white for most teams in light mode.
- **Heatmap — uniform tile sizing** — Switched the Defense grid table to `table-layout: fixed` with a `<colgroup>` pinning the team column, so all stat columns share the remaining width equally. Tiles are now the same size regardless of which stat mode or location filter is selected.
- **Heatmap — viewport-scaling tiles** — Table width is `100%` with a `minWidth` floor, so tiles scale up to fill available horizontal space on wider screens instead of leaving dead space.
- **Heatmap — AVG column moved to the end** — The AVG/Covers column now always renders as the last column. When hidden (Spread mode), a placeholder column of equal width keeps all week tiles the same size and prevents the grid from shifting.
- **Heatmap — reduced cell padding** — Horizontal padding on metric cells reduced to `2px` per side; `HEATMAP_CELL_HEIGHT` constant (`40px`) enforces consistent row height.
- **Heatmap — stable team column width** — Team column width is computed once from `ALL_TEAMS` (empty `[]` deps) via canvas text measurement, measuring the main name line, conference/division sub-label, and the sort chips row. Sort chip labels shortened to `Conf` / `Div` so all three chips fit on one row within the measured width.
- **League → Draft Picks — dynamic team column width** — The owner name column in the Draft Capital grid is now sized by measuring the longest display name via canvas, eliminating truncation at `max-width: 76px`.
- **League → Draft Picks — dark mode traded-away ring contrast** — The empty circle indicator for traded-away picks now uses `--color-label-tertiary` (35% opacity) with no extra opacity reduction, making it clearly visible as a light ring against dark backgrounds. Previously used `--color-label-quaternary` at `opacity: 0.35` (~7% visible).
- **Statistics player header — interactive vs. static affordances** — Compare and Build Trade buttons are now visually distinct from the Career Snapshot stat pods. Buttons use `rounded-full` pill shape with a trailing chevron, visible border, and `active:scale-95` press animation. Stat pods use `rounded-md` with lower-weight backgrounds, making them read as static data display rather than tappable targets.
- **Companion → Rankings — team logo and Rostered badge alignment** — On desktop, the team logo and ROSTERED badge now sit flush after the player name and are horizontally aligned across every row. Uses canvas text measurement to compute the widest player name, sets the name column to `minmax(0, <measured>px)`, places the logo/badge in a separate `auto` column, and adds a `1fr` spacer column before the stat columns to absorb remaining row width.
- **Companion → League — team logo alignment** — Applied the same measured-name-column + `auto` logo column + `1fr` spacer pattern to the League roster view. Logos now align consistently across all rows on desktop.
- **Companion → Roster — team logo alignment** — Applied the same pattern to the Roster view. The nested inner grid for name + logo has been replaced with top-level grid columns, ensuring logos align uniformly across all position groups on desktop.
- **League → Draft Picks — grid spacing fixes** — Cell width tightened from 52px to 48px (on-grid), year header vertical padding increased to `8px`, sticky round sub-header `top` offset corrected to `32px`, pick cell padding adjusted to `4px 0`, abbreviation text size increased from `7px` to `8px`, and fallback avatar font size from `9px` to `10px`.
- **Companion list views visually normalized** - League adopted the newer Roster card treatment, Roster / League / Waiver / Rankings now share the same stronger team-tint path in dark mode, the League owner strip hides its horizontal scrollbar, and the Season / Avg-G style metric columns were re-centered to line up with their values.
- **Matchup restyled into the Broadcast Editorial system** - Matchup now uses a stronger score header, squared editorial side panels, mirrored team-tinted player cards, larger avatars, restored hover glow, improved metadata contrast, and a clearer bench toggle with result-state treatment.
- **Matchup team score breakdowns now reconcile to the displayed total** - The team-header modal now aggregates through the actual scoring-engine mappings and position-specific bonus paths instead of a smaller stat-label subset, preventing missing scoring rows from silently lowering the modal total.
- **Heatmap team-column and week-window logic refined** - The sticky Team column now sizes to its visible content shape, the number of displayed weeks follows the league's actual fantasy season, and stat columns stay width-stable across filters including Spread.
- **Heatmap stat and layout correctness fixes** - Pass Def / QB Hit cells and drilldowns now respect Sleeper alias keys, Conference / Division team sorting no longer changes row height, and the sticky Team logo / abbreviation alignment was corrected.

---

## v6.1.1 â€” Heatmap INT Color Fix
*2026-04-01*

- **Heatmap `INT` tiles now color correctly** - Defensive interception cells could show live values with no heat fill when every populated cell shared the same value. Uniform non-zero ranges now still receive a color treatment instead of falling back to the plain row background.
- **Heatmap AVG column now shows hundredths** - The AVG column now renders to two decimal places so low-volume stat modes expose small differences numerically and line up better with the heat range.

---

## v6.1.2 â€” Companion Mobile Layout Stabilization
*2026-04-01*

- **Companion list rows stabilized on mobile** - Roster, Rankings, League, and Waiver were tightened for phone-width layouts so decorative team logos no longer steal space from player names, column spacing scales down more appropriately on smaller iPhone-sized screens, and the rows stop colliding with surrounding metadata.
- **Waiver layout corrections** - Waiver's shared grid was repaired after a column-sizing regression, the HOT/logo cluster now aligns with the right edge of the player-name block instead of the stat columns, free-agent row height was normalized, and the `Season` metric header/cell alignment was corrected.
- **Matchup mobile hierarchy simplified** - Matchup row content was reduced to a cleaner mobile information stack, winner/loser background glyphs were removed on small screens, and the side headers now share a dynamic team-name font size so both panels shrink together before single-word overflow on narrower phones.
- **Heatmap mobile containment fixed** - Heatmap no longer drags the whole page off-screen on mobile; the page stays anchored to the viewport while horizontal movement remains inside the intended scrollable strips and grid.

---

## v6.1.5 - Companion Mobile + Matchup Polish
*2026-04-02*

- **Real-device iPhone breakpoints corrected across Companion** - Roster, Rankings, League, Waiver, and Matchup now switch to their compact-phone layouts at `480px`, which matches real iPhone viewport behavior more reliably than the earlier simulator-friendly threshold.
- **Roster / Rankings / League / Waiver compact layouts hardened** - Phone-width list rows now use tighter spacing, smaller avatars, icon-only mobile actions where appropriate, desktop-only logos stay off compact screens, and text metadata is compressed more aggressively so player names keep more of the available width.
- **Waiver trend and density cleanup** - Waiver now supports both `HOT` and mirrored `COLD` trend states, hides the `Season` column on compact phones, removes the redundant sort-status sentence, keeps names single-line, and preserves the corrected desktop metric/header alignment.
- **Matchup header and row system refined** - Matchup now separates desktop and mobile density more deliberately, restores richer row context on desktop, keeps compact-phone rows tighter, equalizes the week and bench controls, improves side-panel hover affordance, and keeps the team result panels aligned more cleanly with the player rows below.
- **Matchup slot-to-Trade Compare handoff added** - Tapping a slot label now seeds both players from that row directly into `Trade -> Compare`, with compact-phone sizing and layout adjusted so the slot control stays visible and tappable on real devices.
- **Matchup week picker now respects the league fantasy season** - The Select Week modal now caps selectable weeks to the connected league's `last_scored_leg`, visually marks playoff weeks with a clearer Broadcast Editorial treatment, and keeps every week button on the same footprint.

---

## v6.1.6 - Sidebar Shell Fix
*2026-04-02*

- **Desktop sidebar fixed back in place** - The shell sidebar now uses a true fixed desktop rail instead of scrolling with the document. The main content panel is offset to the same `240px` width so navigation remains stationary while page content scrolls independently.

---

## v6.2.0 - Routing Foundation + Companion/Trade Optimization
*2026-04-08*

- **Canonical routing foundation shipped** - Predictions, Statistics, Companion, and Trade now use real URL-backed navigation with refresh-safe routes, browser back/forward support, and app-level path normalization instead of the earlier history-state-only flow.
- **Statistics deep links expanded** - Statistics team and player pages are now first-class destinations, and Predictions team detail also routes through a canonical path instead of transient modal state.
- **Companion URLs now preserve major state** - Rankings position chips, Matchup week/player, Waiver position, League subview/roster selection, and Heatmap filter combinations now round-trip through the URL so refreshes and direct links retain context.
- **PWA/server route validation added** - Added a dedicated routing validation script and documented the nginx/Workbox SPA fallback contract so direct loads and installed-PWA navigations are verified after production builds.
- **Trade and Companion responsiveness improved** - Shipped the first large optimization pass across code splitting, shared analytics caches, narrowed Sleeper subscriptions, deferred heavy calculations, list/picker optimizations, and lighter Trade/Matchup result rendering.
- **Sleeper connect flow modernized** - Companion now looks up Sleeper username first, discovers the account's actual available seasons, and then lets the user pick from only the valid years and leagues returned by the API.
- **Statistics and scoring polish delivered** - Fixed kicker normalization and team-view kicker grouping, updated yardage scoring displays to Sleeper-style reciprocal formatting, and aligned additional scoring displays with the new format.
- **Shell and modal behavior tightened** - Desktop sidebar behavior was corrected, modal body scroll lock was standardized, and the project memory/docs were updated to preserve the shared modal pattern and routing validation flow.


---

## v6.2.5 - Trade Flow Polish + Statistics Handoffs
*2026-04-13*

- **Trade responsiveness continued** - Kept Compare and the main Trade workbench warm across sub-view switches, deferred more first-open work, prewarmed Upgrade searches, and reduced repeated valuation / enrichment churn so Compare, Agent, Intelligence, and Upgrade move more cleanly.
- **Upgrade search behavior stabilized** - Upgrade Finder now preserves the last submitted result set until a new search is run, surfaces clearer stale-results feedback when controls change, and reuses normalized search requests and cached result keys more consistently.
- **Companion drilldowns tightened** - Rankings, League, Roster, and Matchup now hand off more consistently into Statistics, Matchup week state behaves more canonically, and route-owned Companion state is less likely to drift from the URL.
- **Compare UX improved across devices** - Compare player cards were rebalanced for desktop and mobile, Statistics-to-Compare entry now feels faster, selected compare players persist when round-tripping through Statistics, and the hook-order crash in Compare was fixed.
- **Player detail and modal polish** - Statistics player actions were repaired for mobile Trade entry, Matchup player-sheet headers now expand more safely, and modal search fields no longer auto-focus on open.
- **Project docs updated** - Added a dedicated QA checklist, pointed AGENTS/optimization guidance at that file only when validation is needed, and carried the release metadata forward to v6.2.5.

---

## v6.2.6 - Trade Explanation Polish + Modal Lock Cleanup
*2026-04-20*

- **Trade Upgrade explanations made user-friendly** - Upgrade proposal context cards now name the player used for every PPG comparison, use roster-size before/after wording instead of internal depth terms, and describe multi-player packages in plain fantasy-football language.
- **Trade Upgrade partner-benefit logic tightened** - Upgrade proposals now track same-position package impact more accurately, including the primary benefit player, total same-position players added, and the target roster size after the trade.
- **Trade Intelligence pick-led filtering refined** - `Fix Needs` now better preserves pick-only outgoing proposals, while the unsupported `0 players` outgoing option is disabled in `Use Surplus` to avoid dead-end filters.
- **Modal body scroll lock normalized** - Remaining modal and sheet components now use the shared body scroll-lock hook so background content stays fixed while overlays are open.
- **Trade engine docs added** - Added `docs/Trade Engine.md` and AGENTS guidance requiring future Trade valuation, proposal, ranking, Upgrade, and explanation changes to update that reference.

---

## v6.3 - Companion Performance + IDP Waivers
*2026-04-23*

- **Waiver first-load performance improved** - Waiver now filters to eligible active/free-agent players, caches rankable free-agent lists and visible-row decoration, avoids repeated full-player scans, and shows a loading state instead of flashing an empty `No Players Found` message while data is still preparing.
- **Waiver and Rankings position filters unified** - Added shared league-position helpers so Waiver and Rankings only show positions that exist in the connected league's roster settings, including IDP, team defense, team special teams, and special teams player filters when present.
- **Companion player row theming shared** - Rankings, Waiver, and Matchup now use a shared team-row theme helper so player background colors and hover treatment stay consistent across Companion views.
- **Matchup first-load and week-switch performance improved** - Matchup now caches Sleeper matchup responses and expensive advanced-stat tables, avoids duplicate weather requests, gates the page behind one smoother loading state, and preserves stable team header sizing during week changes.
- **Weather requests hardened** - Open-Meteo requests now choose the appropriate forecast/archive endpoint for the requested date and cache failed/duplicate game-weather batches more safely.
- **Trade proposal draft picks refined** - Trade Intelligence and Upgrades draft-pick cards now sort chronologically, use clearer year-aware pick labels, and avoid projecting or over-labeling future picks beyond the actionable upcoming draft window.
- **Trade interaction polish continued** - Proposal card fade transitions were removed for near-instant partner/result swaps, pick-card sizing rules were documented, and Trade opportunity/proposal logic gained additional caching and pick-display cleanup.
- **League switching upgraded** - The old remove-league `X` was replaced with a persistent `Switch` control, while linked Sleeper league seasons can now be hot-swapped directly from the Companion/Trade header without returning to the league-selection flow.
- **Roadmap realigned for Draft Coach** - v6.3 cleanup is now shipped, Draft Coach is the next planned release, and the Statistics/Fantasy drilldown unification work is tracked under v7.2.

---

## v7.0 - Draft Coach Alpha
*2026-04-23*

- **Scout shipped as a top-level Alpha section** - Added a dedicated Scout tab on desktop and mobile navigation, removed Beta badges from Companion and Trade, and introduced shared Alpha badge tokens for the nav system.
- **2026 rookie board bundled in-app** - Replaced the old Scout mock data with a static 2026 rookie dataset that covers the full class, including all 319 official combine invitees and a broad 2026 prospect board for pre-draft browsing.
- **Pre-draft / post-draft Scout model added** - Scout players now support nullable draft results, real draft-status handling, all-position filters, clean null-safe sorting, and prospect detail/compare views that work for fantasy and non-fantasy positions.
- **Combine visuals restored with real data** - Added static combine measurements and testing, automatic percentile bars/grades by position group, explicit combine-status states (`Tested`, `Measured Only`, `Invitee`, `Pro Day Only`, `No Combine`), and coverage/audit scripts for maintaining the class.
- **Live draft sync (ESPN API)** - Scout Picks and Results now update in real time during the draft window, polling the official ESPN draft endpoint every 30-60 seconds. On-the-clock banner shows the current pick with countdown timer, best available prospects, team gradient background, and trade-correct team info populated from ESPN's live `teamId`. Fixed espn.com's flat-endpoint player-stats parsing to correctly identify NFL-draft teams via `teamId` numeric mapping rather than college-team fallback.
- **Team logo refactoring** - College and NFL team logos now render inline next to names: college logo sits beside school name under player name in Prospect Profile, NFL logo next to team name in Draft section and Results rows. Removed the standalone 2-column logo card strip in favor of compact, contextual placement. Updated `nflLogoUrl()` to accept full team names as fallback for logo resolution.
- **CFBD game-log importer hardened** - Fixed `scripts/import-scout-game-logs.mjs` to work with CFBD's current `/games/players` API endpoint (now requires at least one of week/team/conference scope). Script derives distinct week list from `/games` response and iterates week-by-week to pull comprehensive game-by-game player stats across years and categories without CORS issues.
- **Scout docs and data tooling added** - Documented the Scout architecture and post-draft update flow, added ESPN photo ID and combine audit helpers, updated CFBD importer docs and usage, and moved shipped Draft Coach work out of `TO_DO.md`.

## v7.0.1 - Statistics Browser Recovery
*2026-04-23*

- **Statistics browser visuals restored** - The team browser on the `v7.0.1` line now again uses the richer conference framing, team-color cards, split city/nickname presentation, and responsive card typography that had been stripped during the `v7.0` branch separation.
- **Team metadata restored for all 32 clubs** - `public/nfl-data-2026.json` again includes `city` and `nickname`, so Statistics team cards can render the intended editorial treatment instead of falling back to a flat full-team-name label.
- **Statistics dark-mode handoff repaired** - `App.jsx` now passes `darkMode` back into `PlayerBrowser`, restoring the intended contrast behavior for the Statistics browser cards.
- **Jets/Giants contrast adjusted without extra chrome** - The outlier team cards now rely on gradient direction and text-color tuning rather than adding separate logo badges, keeping the card system visually consistent.

---

## v7.0.2 - Scout Merge + Statistics Card Finish
*2026-04-24*

- **Scout and Statistics lines merged** - Merged the `v7.0` Scout branch and the `v7.0.1` Statistics browser recovery work onto `main`, carrying forward both the Draft Coach Alpha surfaces and the restored Statistics browser presentation.
- **Scout polish continued post-merge** - Tightened Scout filter behavior, spotlight stability, desktop profile positioning, selective CFBD game-log imports, and draft-night banner/status handling.
- **Statistics light-mode team cards corrected** - Fixed the remaining light-mode card edge cases so the Rams gradient direction and Jets text contrast now render correctly in the Statistics browser.

---

## v7.0.3 - Live Draft Night Polish
*2026-04-24*

- **Scout → Picks no longer marks every upcoming team "On the Clock"** - ESPN's flat draft endpoint marks every undrafted slot with status `ON_THE_CLOCK`, so the Picks view was showing the badge on every future pick. Pick normalization now resolves the one authoritative slot from `payload.current.pickId` and only that pick gets the on-the-clock note.
- **Live banner shows "Pick In" between selections** - When a draft session is live but the OTC clock isn't actively counting (between picks, just after a selection submits), the pill now reads `Pick In` instead of `Paused` so the banner reflects the actual live state. `Paused` remains the label between scheduled draft sessions.
- **Adaptive live banner polling** - The live draft banner now polls the ESPN endpoint at 5 s when the OTC clock has 30 s or less remaining, 15 s while the clock is comfortably running or between picks during a live session, and 60 s when the draft is not live. This catches the moment a pick lands without hammering the API the rest of the time.
- **Draft Results sort toggle** - Added a Top Picks / Most Recent toggle to Scout → Results so users can see the most recent pick at the top during a live draft, then flip back to ascending order to scan the board top-down.
- **Scout becomes the primary landing section** - The default landing tab is now Scout, and the desktop sidebar and mobile bottom tab bar are reordered to Scout, Companion, Statistics, Trade, Predictions. Existing deep links (`/predictions`, `/companion/...`, etc.) continue to resolve directly to their target sections.

---

## v7.0.4 - Live Results Sync With Banner
*2026-04-24*

- **Draft Results refresh in lockstep with the live banner** - The Scout → Results list now updates whenever the live draft banner fetches a new payload, instead of running on its own slower 30 s loop. The banner already polls adaptively at 5 s / 15 s / 60 s, so Results inherits the same cadence and the two surfaces stop drifting out of sync during a live draft.
- **Single fetch shared between banner and Results** - When both surfaces target the same ESPN endpoint (the default), the banner reuses the fetched payload to drive the Results merge through a new `applyLivePayload` callback on the Scout draft results hook, eliminating the duplicate request the Results poller used to make.
- **Picks view stays current during live drafts** - Because the banner-driven refresh now updates `draftResults` even when the standalone Results poller is paused, the Scout → Picks view also reflects newly landed picks in real time without waiting for a tab switch.

---

## v7.0.5 - Post-Draft Polish
*2026-04-25*

- **Scout - College team colors on prospect rows** - New "Team Colors" toggle in the Scout filter bar tints each prospect row with the player's college primary-to-secondary gradient, matching the NFL pick-row treatment used in Results and Statistics. Foreground text inverts per side for legibility and the toggle state persists to localStorage. Added `src/data/collegeColors.js` with full palette coverage for all schools in the 2026 class.
- **Scout - Additional combine sort options** - Sort board by Vertical Jump, Broad Jump, 3-Cone Drill, 20-Yard Shuttle, and Bench Press in addition to 40-Yard Dash. Jump/rep sorts descend (higher is better); time sorts ascend (faster is better).
- **Scout - Picks view defaults to Remaining** - The Picks filter bar now defaults to "Remaining" (undrafted slots only) instead of "All", so the board opens focused on what's still on the clock. The "All" and round-specific filters remain available.
- **Scout - Improved OTC countdown format** - The live draft banner countdown now displays as `Xd Xh Xm Xs`, omitting any leading units that are zero, instead of the fixed `MM:SS` format.
- **Scout - Inline college logo and position badge on roster rows** - Prospect rows now show the college logo inline next to the school name and render the position as a colored pill badge, keeping identity information on one line.
- **Scout - Navigation reordered** - Scout moved to 4th position (after Trade) in the desktop sidebar and mobile bottom tab bar. Companion is now the default first-load tab outside the 2026 NFL Draft window; Scout remains the landing tab while the draft is live.
- **Scout - ESPN College IDs expanded** - Added `espnCollegeId` entries to dozens more prospects in `rookies.js` to improve photo and stat resolution.
- **Statistics - Championship badges on team cards** - Team browser cards now show Super Bowl, conference championship, and division title badges for the 2025-season champions.
- **Statistics - Rookie season placeholder** - Players with `experience === 0` now show a "Rookie Season" badge, a green indicator, and a placeholder stats section instead of empty or failed stat tables.
- **Statistics - Team card nickname descender fix** - Team card nickname text no longer clips descenders (e.g. Vikings lowercase "k") because `leading-none` was replaced with an explicit `lineHeight: 1.1` that gives Barlow Condensed room for its descenders.
- **Guide updated** - Scout guide copy revised to reflect the current position filter behavior; stale "Top Prospects as a Snapshot" step removed.

---

## v7.0.6 - Scoring Override & Frozen Navigation
*2026-04-27*

- **Companion → Scoring override** — "Preview Another League's Scoring" section lets you browse all linked season leagues and apply any season's scoring rules as a temporary overlay. Rankings, Waiver, Matchup, and Heatmap all recalculate live using the override scoring when active.
- **Scoring override banner** — When an override is active, a sticky amber banner appears across all Companion views. Hold the "Hold" button in the banner to momentarily compare results against your own scoring; tap the X to clear the override.
- **Matchup totals with override** — When a scoring override is active, the Matchup view recalculates each starter's displayed total from raw weekly stats instead of using Sleeper's pre-computed matchup points, so the comparison reflects the alternate scoring in real time.
- **Frozen navigation headers** — NavBar, all sub-navigation tab bars (Predictions, Companion, Trade, Scout), and the Scoring Override Banner are now pinned at the top of the page. Content scrolls in a constrained inner area so headers never leave the viewport.
- **Scout tab bar lifted** — "Prospects / Picks / Results" tab bar extracted from ScoutTab and moved to App-level, matching the frozen-header architecture of every other sub-navigation bar.
- **Scout prospect profile smooth sticky** — Desktop prospect profile panel converted from JS-driven `position: fixed` + scroll-event tracking (which caused a visible one-frame bounce) to native CSS `position: sticky`, eliminating the lag entirely.
- **IDP yardage stat labels fixed** — Companion → Matchup player drilldown now shows human-readable labels for IDP yardage stats (`idp_int_ret_yd`, `idp_sack_yd`, `idp_fr_yd`) instead of raw Sleeper stat keys.
- **Trade modal consistency** — TradePickPicker and TradeRosterPicker modals converted to the shared Modal component for consistent backdrop, scroll lock, and centering.

---

## v7.0.7 - Post-Draft nflverse Enrichment
*2026-05-01*

- **Verified draft results layer** - Added `scripts/scout-nflverse-update.mjs` to import the public nflverse `draft_picks.csv`, normalize Scout prospect matches, and write verified post-draft slot data into `src/data/draftResults.js`.
- **Draft results data refreshed** - Rebuilt `draftResults.js` from the post-draft source so Scout can merge round, pick, overall, NFL team, player, position, and college data over the curated rookie board at runtime.
- **Scout docs updated** - Documented the nflverse post-draft enrichment workflow and clarified that `rookies.js` remains the curated prospect identity source while verified draft-team data belongs in `draftResults.js`.
- **College production import safety** - Strengthened the CFBD season-production importer with broader name matching, alias handling, actionable missing-production reports, and a guard that blocks accidental generated-stat loss unless `--allow-stat-loss` is explicitly passed.
- **Scout statistics modal cleanup** - Split season production, game summaries, and week-by-week logs into clearer sections, with career college totals shown from available generated production and incomplete game-log coverage labeled plainly.
- **Scout list and panel polish** - Removed the cramped production column from prospect rows, tightened Scout scrollbars, adjusted mobile league subnav spacing, and kept prospect rows focused on identity, draft status, tier, and actions.
- **Statistics team cards resize more safely** - Team browser cards now use responsive text sizing and smaller compact layouts so long city/nickname combinations avoid clipping on narrow cards.
- **Matchup drilldown scoring alignment** - Companion → Matchup player drilldowns now derive totals through the shared `calcPoints()` engine, include position-specific bonus rows and fallback scoring adjustments, and stay aligned with displayed matchup row totals.

---

## v7.1.0 - Trade Agent & Upgrades UX Redesign
*2026-05-02*

- **Trade Agent redesigned** - Reworked the core trade-building surface with clearer side-by-side plates, roster shelves, pick access, partner selection, drag-and-drop actions, and stronger value context.
- **Trade Upgrades rebuilt** - Added a more cohesive upgrade workflow with target selection, outgoing-package suggestions, bargaining-table results, and smoother apply-to-Agent handoff.
- **Trade cards and modals polished** - Improved shared modal centering, proposal-card sizing, player/team contrast, compact guide copy, and responsive treatment across Trade surfaces.
- **Trade engine tuned** - Adjusted pick-inclusive proposal selection, package-depth checks, upgrade valuation, and explanation wording so suggestions better reflect roster context.

---

## v7.2.0 - Statistics / Fantasy Drilldown Unification
*2026-05-02*

- **Statistics becomes the canonical player destination** - Companion player drilldowns now hand off to the Statistics player page with preserved back context and fantasy mode enabled where league scoring is the relevant lens.
- **Mode-aware player profiles** - Statistics player pages now include a Game Stats / Fantasy Values toggle that updates season summaries and weekly breakdowns live from the connected league scoring settings.
- **Weekly stat tables redesigned** - Player game logs now support sortable stat columns, responsive column fitting, expanded stat layouts, fantasy contribution rows, and high/low column highlighting with tie support.
- **Mobile Companion preview sheet** - Companion roster, rankings, league, waiver, and defense views now use a compact mobile preview sheet before opening the full Statistics player page.
- **Shared drilldown metadata** - Sleeper-to-ESPN player metadata mapping and Statistics mode constants now live in a shared helper so Companion routes use one consistent player handoff path.
- **Design guidance retained** - Added design-system rules for horizontal overflow indicators so dense stat surfaces expose hidden columns without blocking touch or drag interaction.

---

## v7.3 - Trade Module Decomposition
*2026-05-04*

- **Trade module decomposition** - Split the monolithic Trade workspace into focused Agent, Intelligence, Upgrade, valuation, roster browse, proposal card, and shared UI modules so future Trade work is easier to reason about and edit safely.
- **Opportunity engine decomposition** - Broke the large opportunity engine into roster analysis, proposal building, upgrade packaging, opportunity card, position, and shared helper modules while preserving Trade Intelligence and Upgrade Finder behavior.
- **Shared Companion/Trade rows** - Added canonical player/asset selector rows, status badges, selector controls, team-gradient contrast helpers, and asset visuals used across Companion rows, Trade pickers, roster browse, proposal cards, and upgrade surfaces.
- **Trade Agent usability polish** - Refined desktop and mobile roster shelves, removed redundant partner roster browse access when the shelf covers that workflow, made mobile shelf toggles/chips easier to tap, and kept Color Commentary hidden until both sides of a trade have assets.
- **Trade proposal and upgrade polish** - Improved proposal application so full packages carry into Agent, stabilized value trend rows and commentary selection, kept draft pick valuation on the shared Trade Agent path, and fitted Upgrade result cards inside narrower side-by-side layouts.
- **Companion row fixes** - Improved local contrast for team-gradient row labels and status badges, preserved avatar fallback layout when images fail, aligned rostered labels/logos, and kept Roster player identity text from truncating too aggressively.
- **Statistics mobile fixes** - Added left/right overflow indicators for expanded game logs, tightened mobile Result column spacing, froze BYE rows with the identity columns, and made the mobile stats snapshot sheet adapt to shorter viewports.
- **Mobile header scroll polish** - Removed the NavBar scroll-state separator that appeared above the top tab bar and adjusted mobile safe-area offsets so PWA content no longer hides underneath frozen navigation rows.

---

## v7.3.1 - Companion Mobile & Projection Polish
*2026-05-05*

- **Companion mobile scroll cues** - Added shared horizontal scroll cue behavior so Companion tab rails and dense row areas signal hidden content without letting labels show underneath the edge affordance.
- **Heatmap mobile filters tightened** - Reworked the Heatmap mobile filter stack so Phase, Position, and Result chips align consistently while consuming less vertical space above the grid.
- **Projection formula reliability** - Improved matchup projection data handling and formula UI plumbing so projection breakdowns remain more responsive and readable during player drilldowns.
- **Responsive overlay polish** - Strengthened ActionSheet sizing, Companion row spacing, and Trade proposal panel overflow handling for smaller mobile viewports.

---

## v7.3.2 - Companion Statistics Season Fix
*2026-05-08*

- **Companion player drilldowns fixed** - Statistics player pages opened from Companion now expand the selected Sleeper league year instead of always opening the app's default NFL stats season.
- **Fantasy Values season alignment** - Fantasy Values now only render against the matching league season and scoring settings, so 2025 league views keep their 2025 scoring values while 2026 league views correctly show an empty 2026 season until stats exist.
- **Historical game logs restored** - Statistics keeps using ESPN game logs for weekly rows and refreshes stale empty game-log cache entries so Team, Opponent, Result, Game Stats, and Fantasy Values stay intact after changing Companion league years.
- **Statistics routes made canonical** - Companion player drilldowns now use the same route-resolved ESPN player profile path as direct Statistics links, preventing Sleeper free-agent metadata from blocking weekly game logs.
- **Statistics search broadened** - Player search now merges current ESPN rosters with the Sleeper player database so free agents and recent retirees with ESPN player ids can be found and opened.
- **Preseason Companion states clarified** - Matchup, Rankings, and Waiver now hide empty controls when league schedules or player stats have not published yet and explain that those views will populate once season data exists.

---

## v7.4 - Statistics Visual & Defense Rankings
*2026-05-11*

- **Statistics Visual mode** - Added a Visual tab to player profiles with weekly trend charts, stat-specific fantasy contribution views, opponent-defense context bars, season switching, mobile detail sheets, and hover cards that render above the chart.
- **Historical visual data hardened** - Statistics Visual now loads historical weekly stats and schedules without self-cancelling requests, keeps controls visible for empty seasons, preserves opponent logos/defense averages across seasons, supports negative fantasy events, and recalculates line positions when chart axes change.
- **Companion Defense tab** - Split the old Heatmap into its own route and added a new Defense tab that ranks defenses by stats or fantasy points allowed to QB/RB/WR/TE, with team search, sortable Total/Per Game columns, and per-team weekly contribution details.
- **Heatmap D/ST cleanup** - Heatmap defense mode now supports D/ST-only leagues, hides irrelevant all-position chips and no-value stat filters, and expands D/ST fantasy point drilldowns into line-by-line scoring.
- **Companion Rankings filters** - Rankings now supports fantasy-team filtering, overall vs positional rank scopes, mobile sort controls, and stable ranks that are computed before search or roster filtering.
- **Trade and Statistics handoff polish** - Statistics Build Trade now carries the target player's roster into Trade Agent when available, selected Trade Agent assets use cleaner player/pick metadata, and player stat section labels use readable accents in dark team themes.

---

## v7.5 - Predictor Redesign & Schedule
*2026-05-15*

- **Predictor redesign** - Rebuilt Predictions around record-first picks, an Advanced Mode team drilldown, editorial standings, a manual playoff bracket, team-gradient rows, and separate team/game progress tracking.
- **2026 schedule data** - Added a generated 2026 regular-season schedule feed with ESPN event ids, kickoff metadata, broadcasters, venue details, ordered team opponents, and documentation for maintaining `public/season-schedule.json`.
- **Statistics Schedule** - Added a Statistics Schedule subview with week and team modes, international/PrimeTime/holiday filters, team/player schedule handoffs, broadcast display, bye-week rows, and a game-stat route for ESPN box-score summaries when games are final.
- **Prediction validation fixes** - Tightened Choose Record constraints so impossible overall/division combinations are blocked, division wins stay balanced within each division, and undefeated/winless records propagate forced picks to opponents.
- **Prediction display fixes** - Prevented Live Seeds and Playoffs from filling before records are entered, kept Advanced Mode headers live while staged game picks change, aligned bye rows, preserved team gradients at rest, and improved responsive row/stepper sizing.
- **Statistics Visual fixes** - Hid future seasons until stats exist, enabled Visual without requiring a connected fantasy league, and opened Visual against the latest stat-bearing expanded season instead of the newest displayed placeholder year.
- **Companion polish** - Kept Rankings scroll position fixed while holding the scoring-preview comparison control, and updated Companion Defense rankings so the visible rank reflects toughest-to-easiest strength while summary copy follows the active sort/filter state.

## v7.5.1 - Mobile Schedule & Support Links
*2026-05-15*

- **Statistics schedule mobile fix** - Contained the mobile week rail's horizontal scrolling so the full Statistics Schedule screen no longer drifts left/right, and added the shared scroll cue arrow to the week selector.
- **Support links restored** - Exposed the Ko-fi support action from the mobile options sheet and stopped excluding Ko-fi/donate asset paths from version control.

---

## v7.6 - Statistics Standings
*2026-05-17*

- **Statistics Standings tab** - Added a dedicated Statistics subview for division and conference standings, with team-gradient rows and record, win percentage, division, conference, and point-differential columns.
- **Schedule-result standings model** - Added a tested standings utility that derives records from final schedule scores while keeping all teams visible at 0-0 before results are available.
- **Statistics navigation polish** - Ordered the Statistics sub-navigation as Stats, Schedule, then Standings on mobile and desktop.
- **Scout Beta promotion** - Updated Scout's desktop and mobile navigation badge, README feature list, and Scout docs from Alpha to Beta.

## v7.6.1 - Companion Drilldown Fix
*2026-06-03*

- **Companion player drilldowns fixed** - Roster, League, Rankings, Waiver, and mobile player previews now resolve Sleeper players without a direct ESPN ID by matching the current ESPN team roster before opening Statistics.
- **Rookie and sparse-player support** - Players such as new rookies or incomplete Sleeper records can still open their Statistics profile when ESPN roster metadata is available.
- **Shared resolver coverage** - Companion-to-Statistics handoffs now use one fallback resolver so roster-adjacent surfaces no longer silently do nothing for missing-ID players.

## v7.6.2 - Mobile Fantasy PPG
*2026-06-07*

- **Statistics Fantasy Values PPG** - Mobile Statistics now shows fantasy points per game beside the season fantasy total instead of showing only the total.
- **Companion Rankings PPG** - Companion Rankings mobile rows now keep the season total visible while adding fantasy PPG underneath it when the separate Avg PPG column is hidden.
- **Inactive-game average protection** - Fantasy PPG calculations now respect explicit inactive rows with `gp: 0` while still counting active 0.0-point games, and season aggregation avoids turning inactive rows into played games.
- **Defensive career TFL repair** - Statistics player profiles now repair defensive career tackles-for-loss totals from season-level ESPN stats when ESPN's career aggregate reports zero.

---

## v8.0 - Draft Assistant
*2026-06-12*

- **Top-level Draft section** - Added Draft as its own app section with War Room, Board, Results, and staged Gauntlet / Tiers/Runs routes, including legacy route normalization for older Draft Order links.
- **Draft Beta badge** - Marked the top-level Draft section as Beta in desktop and mobile navigation.
- **War Room intelligence** - Built a Sleeper-backed Draft model with LeagueLogs market context, completed-season PPG / workload / trend signals, scoring fit, team environment, roster need, personal board rank, and user-tunable model weights.
- **War Room analytics** - Player row taps now open a Draft analytics surface with snapshot signal bars, configurable Rating/Market/PPG/Workload/Need scatter axes, session-only compare pins, and a Statistics handoff.
- **War Room value panel polish** - Reworked the player drilldown into a higher-contrast slide-up analysis surface with team-tinted hero actions, Add/Pin/Statistics controls, rookie-aware N/A metrics, and mobile/tablet-safe value snapshot layouts.
- **Positional map upgrades** - Filtered the scatter plot toward active fantasy-relevant peers, added dynamic trend lines for every axis pairing, improved axis labels and selected-value markers, locked wheel zoom to the chart, and fixed pin/selection interactions.
- **Mobile War Room cleanup** - Flattened Big Board spacing, restored player photos on compact cards, fixed mobile filter/search alignment, kept sort headers outside collapsed filters, and prevented scheduled draft attribution text from being covered on tablet layouts.
- **Personal Draft Board** - Added locally saved per-position and Overall board ordering by league, season, and draft ID, with eligible-lane drag/drop, accessible move controls, saved-board drafted status, and a roster tray populated from current roster players plus live draft picks.
- **Draft Board polish** - Tightened responsive Draft spacing, added mobile filter drawers, kept Overall ranking controls available, made roster tray collapse on phones, translated flex slot labels into readable position groups, and prevented ineligible lane drops.
- **Draft Results** - Consolidated pick order and completed picks into Results, applying traded-pick ownership before the draft and switching to drafted player rows with position, team, tier, Sleeper rank, and GridShift Rating after picks arrive.
- **Live draft timing** - Added scheduled draft headers, browser-local live pick countdowns, pause/live status handling, on-clock and next-team context, and a compact active-draft notice on non-Draft tabs for relevant connected users.
- **Sleeper sync hardening** - Split fast draft metadata checks from heavier pick and traded-pick refreshes, bypassed stale browser caching for live draft endpoints, resolved mock draft picks from `slot_to_roster_id`, and kept War Room pre-draft only while Board and Results stay available during live drafts.
- **Shell polish** - Added the collapsible desktop sidebar rail so users can reclaim horizontal space while keeping icon navigation available.
- **Draft docs and tests** - Updated Draft docs and guide copy, added board/status/analytics helper modules, and expanded unit coverage for Draft routes, board movement, live refresh policy, scheduled countdowns, LeagueLogs labels, analytics comparisons, and Sleeper live draft cache-busting.

---

## v8.0.1 - Sleeper-Only Sign-In
*2026-06-16*

- **Sleeper-only sign-in** - Removed the ESPN provider option from the initial sign-in screen so users are directed to the supported Sleeper connection flow.
- **Switch League cleanup** - Kept the Switch League screen from exposing ESPN sign-in while preserving existing ESPN league-picker behavior for already-connected ESPN sessions.
- **Draft Results mobile polish** - Reworked completed-pick rows around pick number, player identity, NFL team, position, and drafting fantasy team so prior-year cards no longer overflow or clip on tablet and phone layouts.
- **Companion Defense averages** - Defense rankings now format per-game stat averages with adaptive decimal precision instead of rounding every stat to a whole number.
- **Companion Defense details** - Refreshed Defense drilldowns with mobile slide-up sheets, matchup logos, clearer weekly opponent labels, player avatars, one-line summary stats, an aggregate All position filter, and aligned mobile/tablet sort headers.
- **ESPN work deferred** - Moved known ESPN league integration issues into Deferred bug tracking because ESPN features are not being implemented in this release line.
- **PWA cache bust** - Bumped the app version so installed clients fetch the updated sign-in flow.

---

## v8.1.0 - Draft & Defense Insights

- **Draft outcome insights** - Draft Results now evaluates historical picks against the season that followed the draft, with aligned insight columns, positional outcome grades, outcome-strength sorting, and an explanation control for the grading scale.
- **Companion Defense** - Defense rankings now provide clearer filters, sortable stat and fantasy-point views, mobile drilldowns, matchup context, and team-level scoring details.
- **More stable player projections** - Small-sample projections now blend toward a positional baseline, reducing early-sample volatility while preserving each league's scoring rules.
- **Companion Live remains Coming Soon** - Live scoring infrastructure is present for development but is excluded from the v8.1 What's New tour and remains unavailable until its release gate is met.

---

## v8.1.1 - Mobile Statistics Drilldown Fix

- **Mobile Companion player drilldowns** - Reuse the player metadata already resolved by the mobile preview when opening Full Statistics, preventing the route from timing out during a redundant second lookup.

---

## v8.2.0 - Trade History & Draft Clarity

- **Trade History** - Added a read-only Trade History view for finalized Sleeper trades from the selected season and every earlier linked league season, with permanent completed-season caching, manager filters, search, expandable transactions, player drilldowns, and player, pick, and waiver-budget asset details.
- **Season-safe transaction context** - Kept future league seasons out of historical views, distinguished preseason transactions from regular-season weeks, and aligned Trade History loading, empty, sticky-filter, and responsive states with the shared Companion experience.
- **Draft Picks and Results** - Renamed the Draft Results tab to Picks while the selected draft is pre-draft, automatically restores Results after the draft begins, and added a tour-only placeholder board that explains the completed-results experience without altering league data.
- **Upgrade tour reliability** - Added supersession-aware feature collection, context-sensitive tour copy, tour demo state, local upgrade simulation, structural validation, and full desktop/mobile replay coverage so multi-version upgrades show only current feature explanations.
- **Trade workspace polish** - Improved desktop and mobile trade-partner selection, roster switching, value attribution placement, selector scrolling, proposal-card presentation, and the support link destination.
- **Documentation and regression coverage** - Updated the Draft Assistant, Trade Engine, upgrade-simulation, roadmap, and release docs; added Trade History and tour unit/end-to-end coverage; and formalized the historical tour regression gate for future commits.
- **Bug fixes** - Corrected preseason Trade History labels, sticky season-row painting, recurring tour spotlight flashes, and contradictory superseded features in multi-version tours.

---

## v8.2.1 - Draft Season Context & Navigation
*2026-07-13*

- **Historical tour context** - Draft tour tooltips now name the selected league year, identify whether it is current or historical, state the selected draft phase, and point historical users back to the current league year.
- **Draft year-switch performance** - Prevented completed historical Draft Results from being synchronously rebuilt against a newly selected season while its target league snapshot is still loading.
- **Historical War Room navigation** - Kept War Room selected and revisitable for prior post-draft league years, with a persistent season-aware unavailable explanation instead of an automatic redirect to Results.

## v8.2.2 - Onboarding Tour & Live Roster Sync
*2026-07-13*

- **First-run onboarding** - Added a Sleeper connection welcome flow that continues into an eight-step overview after league setup, without replaying historical release tours for new installs.
- **Replayable App Tour** - Added persistent desktop and mobile App Tour controls, viewport-aware help and display guidance, and safe sidebar restoration after the overview ends.
- **Sleeper roster synchronization** - Revalidated connected Sleeper rosters every 30 seconds while active and immediately on focus, visibility, or network restoration, with stale-cache bypassing and safe request cleanup.
- **Mobile Draft Board fixes** - Reworked expanded Available Players into a full-height scrollable workspace, prevented overlap with position filters, removed unused roster spacing, and tightened edge-to-edge Draft layouts and touch targets.
- **Regression coverage** - Added unit coverage for onboarding state, live roster synchronization, and cache-busted Sleeper roster requests, while keeping automated fixtures from unintentionally triggering first-run onboarding.

## v8.3.0 - League History & Draft Blueprint
*2026-07-16*

- **League workspace** - Reorganized Fantasy navigation and added a dedicated League area for Standings, History, and Activity across linked Sleeper seasons.
- **League Standings** - Added finalized-week tables, divisions, playoff seeding, and evidence-backed winners and consolation brackets.
- **League History** - Added linked-season record books with lifetime standings, champions, rivalries, scoring records (including highest score in a loss, lowest score in a win, lowest team score, and highest combined matchup score), win streaks, trades, and waiver additions. Record tiles for highest score, biggest blowout, and narrowest win open their source Fantasy Matchup, including across linked historical seasons. Player records include highest starter and bench scores, most points left on the bench, and the largest share of a team score from one starter.
- **League Activity** - Added a completed-event ledger for trades, waivers, free agents, draft capital, and commissioner changes, with filters, contextual empty states, player headshots and NFL team styling, Sleeper team avatars, transaction glyphs, and collapsed large move groups.
- **Fantasy matchup navigation** - Added all-league cycling, direct matchup selection, deep links, and keyboard-friendly controls.
- **Draft Blueprint** - Made Draft Blueprint the default Draft Results view with team pick counts, position construction, first-round selections, and Pick List drilldown.
- **Responsive Display settings** - Added persistent Compact, Comfortable, and Large display presets, semantic type and density scaling, and intentional readable, data, and workbench frames for wide screens.
- **Tour coverage** - Added an upgrade tour for the League workspace, with expanded League History, Draft Blueprint, and Display settings guidance.
- **Draft Board drag-and-drop polish** - Added dedicated player-card drag grips, a stable drag preview, eligible and invalid lane highlighting, exact insertion markers, a visible keyboard-accessible Available rail resize grip, and live-region announcements for pickup, destinations, drops, invalid drops, and cancellation.

## v8.3.1 - Matchup Selection Reliability
*2026-07-17*

- **Fantasy Matchup picker** - Prevented Microsoft Edge on desktop from reverting a selected matchup after the picker closed.
- **Tour test startup** - Kept the local API sidecar on the test’s dedicated port when a developer `.env` file also defines `PORT`.

## v8.4.0 - Live Scoring & NFL Scores
*2026-08-04*

- **Fantasy Live Alpha** - Added a Sleeper-first live matchup workbench with provider-backed scoring, matchup selection, scoring-play feeds, player drilldowns, replay controls, pace charts, and calibrated win probability.
- **Statistics Scores Beta** - Added an NFL Scores view with live ESPN preseason slates, broadcast scorebugs, week navigation, and a fixture-backed drilldown available only in development and test environments while production archive coverage is completed.
- **Fantasy Scoring Blueprint** - Rebuilt league scoring into an accurate summary of reception premiums, offense, kicking, team defense, special teams, position strength, detailed rules, and itemized real-game examples.
- **Preseason schedule support** - Added opt-in preseason weeks to Statistics Schedule and shared live ESPN preseason data across Schedule and Scores.
- **Production data boundary** - Prevented synthetic Statistics Scores slates and Fantasy Live mock plays from appearing in production while retaining them for local development and automated testing.
- **Fantasy Live replay polish** - Added real scoring milestones, linked chart/feed selection, compressed game-day timelines, matchup-safe replay state, responsive desktop workbench layouts, player identity, and full-week chart navigation.
- **Win-probability reliability** - Guarded unfinished matchups from false certainty, reconciled authoritative totals and commissioner adjustments, improved player/game-state handling, and added historical calibration tooling and reporting.
- **Navigation maturity labels** - Marked Statistics Scores as Beta and Fantasy Live as Alpha, with an upgrade tour explaining what each maturity level means.
- **App and legal utilities** - Added Feature Request, Privacy & Attributions, MIT license, and privacy-policy access from the app and repository.
- **Responsive and data fixes** - Corrected Statistics Scores comparison rails and sticky layering, preseason filter classification, Fantasy Scoring examples and rule grouping, Fantasy Live chart geometry and state restoration, and short-viewport sidebar clipping.
- **Regression coverage** - Expanded unit and Playwright coverage for live timelines, scoring events, scoreboards, scoring guidance, chart geometry, win probability, responsive behavior, and the full historical upgrade tour.

## v8.4.1 - Fantasy Live & Scoring Fixes
*2026-08-04*

- **Fantasy Scoring reliability** - Restored prior-season production loading for connected Sleeper leagues so Position Strength can build from linked historical data, with clearer load and failure states.
- **Fantasy Live availability** - Use the active NFL state for the current fantasy week, explain inactive-season and historical-season states, and avoid rendering stale matchup controls when no fantasy matchup is active.
- **Fantasy Live status** - Tie the live indicator to starter-relevant games in the selected matchup and expose separate server configuration prerequisites for actionable setup feedback.
- **Regression coverage** - Added unit and Playwright coverage for prior-season production loading, inactive-season availability, live-game relevance, server-side live-scoring configuration, and historical tour navigation.

## v8.5.0 - Fantasy & Draft Context
*2026-08-16*

- **Fantasy and Draft context** - Added injury availability context, roster-eligible Draft pools, and keeper labels that appear once the respective manager sets them in leagues that use keepers. Non-keeper leagues continue without keeper labels.
- **Scoring-model clarity** - Added separate scoring-model and NFL-stat season selection so a results year can be evaluated using another linked league year's rules, with explicit calculation labels.
- **Rankings export improvements** - Added branded top-player image exports that preserve the active rankings order and identify the scoring model and NFL-stat season.
- **Statistics Scores reliability** - Corrected preseason rollover and labels, January season classification, live-state and refresh behavior, calendar grouping, reverse-ordered plays, drilldown eligibility, and real-data detail requests.
- **Production data boundary** - Kept local Statistics Scores fixtures and source overrides in development/test-only paths; production builds do not expose the developer source picker.
- **Regression coverage and architecture docs** - Added focused server, provider, clock, grouping, API, responsive, and source-boundary coverage alongside the shared live-data architecture reference.

## v8.5.1 - Draft & Scores Fixes
*2026-08-17*

- **Statistics Scores winner presentation** - Completed games now carry the winning team's gradient on the scorebug, with the losing side de-emphasized and every text color contrast-picked against the gradient.
- **Statistics Scores mobile layout** - Kept each team's score on its own side of the portrait matchup layout, removed horizontal page scrolling so the view scrolls only vertically, and improved drilldown stadium, broadcast, and date contrast against the team gradient.
- **Installed app navigation** - Inset the bottom navigation bar from the display's rounded corners so the outermost tabs stay fully visible in the installed iOS app.
- **Live draft clock** - Formatted multi-hour slow-draft pick timers as hours, minutes, and seconds instead of minutes-only, and made the live draft banner scale to the viewport instead of overflowing at laptop widths.
- **Projected Selection consistency** - Gave Draft War Room, Board, and Results a single projection source so the pages can no longer disagree, and restricted projections to players actually available in the draft, honoring rostered players and the league's rookies-only, veterans-only, or all-players draft pool.
- **Draft schedule strength** - Graded upcoming schedules against the upcoming season's real opponents from the current week forward, tiered them by percentile so players spread across the full range instead of collapsing into "Neutral", and gave schedule a default weight in the Draft Rating.
- **Draft Board readability** - Stopped player cards from truncating the position, team, and availability line to bare ellipses as the Available rail or a lane narrows.
- **Fantasy scoring accuracy** - Matched yardage-tier bonuses to the platform's highest-tier-only behavior so Fantasy Rankings season points agree with the Statistics drilldown for the same player, league, and season.
- **Fantasy Rosters columns** - Centered the Season and Avg/G headers over their own values, stopped them overlapping on phones, and kept availability designations from shifting values out of alignment.
- **Fantasy week boundaries** - Limited player drilldown Fantasy Values to weeks the connected league actually plays a matchup in, instead of always running through week 18.
- **Regression coverage** - Added unit coverage for schedule strength, projected draft selection, league season week boundaries, fantasy value ranks, and yardage-tier bonuses.

## v8.6.0 - Play-by-Play Presentation
*2026-08-22*

- **Statistics Scores play-by-play** - Added plain-language play presentation, latest-play context, drive summaries, field-position graphics, and an animated drive replay covering passes, runs, scoring plays, kicks, turnovers, penalties, and possession changes.
- **Field-aware drive presentation** - Corrected team abbreviations, possession changes, drive yardage, interception and penalty direction, and quarter-by-quarter field orientation so static and animated play graphics follow the game as it was played.
- **Fantasy Live Alpha replay reliability** - Kept replay scoring aligned with the selected moment, preserved every contributor on shared NFL plays, limited displayed fantasy impact to the viewer's side, and synchronized touchdown timing with the on-field replay.
- **Fantasy Live narration and controls** - Brought the shared plain-language play narrative into Fantasy Live, improved starter attribution for compound plays, kept scoring breakdowns available for provider and snapshot events, and made feed filters and replay selection more dependable.
- **Live Scores snapshot cohesion** - Coordinated Statistics Scores cards, drilldowns, clocks, and Latest Play around shared server snapshots so related live surfaces are less likely to represent different provider moments.
- **Optional preseason ADP** - Added server-only BALLDONTLIE preseason ADP enrichment for Fantasy Rankings and Draft tools when the deployment's provider tier supports it. Local Sleeper identity, connected-league rules, and in-season scoring remain authoritative; unavailable enrichment leaves the core experience intact.
- **Draft and player discovery improvements** - Tightened draft-pool eligibility, ranking and priority inputs, and player search parsing so Draft recommendations and player results better respect the active league and query.
- **Desktop legibility** - Improved semantic type, density, control, frame, sticky-surface, and modal behavior across laptop, short-height, and wide-monitor layouts while retaining the user's display-size preference.
- **Regression coverage and architecture docs** - Expanded unit and end-to-end coverage for play narration, playback, replay scoring, shared live snapshots, provider clocks, Scores sources, ADP boundaries, Draft behavior, search, and season availability, with supporting architecture and design references.

## v8.6.1 - Mobile UX & Reliability
*2026-08-24*

- **Draft mobile tools** - Kept search, ranking priorities, sort controls, ranking values, add-player actions, and positional analytics reachable on narrow screens with touch-safe interactive chart points and two-finger gestures.
- **Draft Board context** - Added schedule-backed Bye information, format-aware bye-conflict highlighting, clearer drafting-team ownership, stable card sizing, and more direct mobile board controls.
- **Statistics mobile surfaces** - Improved Schedule week selection and team identity, Scores drilldown spacing and win-probability progress, and compact Standings columns without relying on page-wide horizontal scrolling.
- **Fantasy and Companion mobile polish** - Improved selector rails, preview-sheet sizing, Heatmap controls, Defense filters, roster metadata alignment, team identity, and Trade partner prerequisites across phone and tablet layouts.
- **Preseason Rankings and Live reliability** - Preserved valid ADP matches while league positions initialize; applied connected-league scoring to preseason play values; kept incompletions and negated plays from earning positive completion points; aligned cross-game timelines; and filled unmatched performer rows from observed plays without overriding provider-backed rows.
- **League history placements** - Derived final postseason placements from championship and consolation results, including uneven and Toilet Bowl brackets.
- **Regression coverage** - Expanded unit and responsive browser coverage for Draft, Statistics, Fantasy, Live, League History, ADP, win probability, schedule selection, and mobile layout behavior.

## v8.6.2 - Draft Board & ADP Reliability
*2026-08-24*

- **Projected Roster** - Rebuilt the Draft Board roster tray as a live projection with locked-player headshots, NFL team gradients and logos, bye weeks, a padlock state, and separate bye-conflict warnings.
- **Live Board targets** - Filled each open starter slot with the best still-available saved Board target, using a compact target glyph and updating immediately as draft picks remove players from the Board.
- **Starter and FLEX priority** - Fill dedicated position slots before flexible slots regardless of provider slot order, then resolve FLEX slots from narrowest to broadest eligibility using overall saved Board rank across every eligible position.
- **Responsive Draft Board** - Widened Projected Roster cards without adding height, preserving the compact mobile tray and horizontal scroll behavior.
- **ADP name matching** - Restored valid BALLDONTLIE ADP for players whose provider names include terminal generational suffixes such as Jr., Sr., or III while preserving strict team and position matching.
- **IDP boundary** - Kept players without a corresponding BALLDONTLIE fantasy-ADP record, such as individual IDP players, unavailable rather than inventing a market value.
- **Regression coverage** - Added focused coverage for roster projection and FLEX priority, locked-roster bye conflicts, suffix variants, provider/team mismatches, and IDP players without a BDL ADP record.

## v8.7 - Draft Sync Across Devices
*2026-08-24*

- **Optional Draft Sync** - Pair devices with a one-time code and keep War Room and Draft Board plans available across devices without making server storage required for the core Draft experience.
- **Draft Sync reliability** - Persist only bounded, schema-checked draft state behind the API sidecar, preserve local work during offline periods, and surface revision conflicts for an explicit local-or-remote choice.
- **Draft setup guidance** - Add a centered setup dialog with two clear actions: generate a code for another device or enter a code from another device. Generated-code setup can be cancelled, and revoking a device visibly returns to the unpaired state.
- **Draft Board mobile space** - Improved the available vertical space on the mobile Draft Board layout so more of the board remains visible while drafting.
- **Draft Board cleanup** - Restore the board's remove control for saved players after another manager drafts them, so stale targets can be cleared without rebuilding the board.
- **Tour coverage** - Add the Draft Sync functionality to the What's New tour for desktop and mobile layouts.
- **Regression coverage** - Add unit and API coverage for pairing, authorization, bounded payloads, revision checks, offline handling, and the corrected pairing-code entry flow.

## v8.8.0 - Prediction Sharing & Device Sync
*2026-08-26*

- **Prediction Share Cards** - Turn complete predictions into polished Division Winners, Playoff Seeding, and Full Bracket image exports with connected-manager, season, and pick-week context.
- **Portable shared snapshots** - Create compact validated prediction links and QR codes that recipients can inspect without a Sleeper sign-in, then explicitly apply without silently replacing their own local picks.
- **Prediction Device Sync** - Extend the opt-in paired-device model to prediction state with authoritative initial pairing, local-first saves, one-time-code revocation, responsive propagation, and server/proxy routing.
- **Prediction reliability and polish** - Correct playoff reseeding, complete randomized playoff brackets, accurately detect share readiness, and protect share-card content from record, logo, and bracket-layout overflow.
- **Regression coverage and documentation** - Add prediction snapshot, codec, playoff, share-card, sync-store, and browser coverage with updated architecture and edit-guide references.

## v8.8.1 - Prediction Sharing Reliability
*2026-08-27*

- **Team Record share card** - Added a screenshot-only card for one selected NFL team's complete 17-game Advanced Mode schedule, with direct navigation back to that team's unfinished picks.
- **Faithful card capture** - Replaced reconstructed PNG export with a device-ready screenshot view that preserves the rendered card layout and supports both canvas sizes and themes.
- **Share readiness** - Validated the exact records and playoff selections used by the card and portable snapshot, so record-based cards can open as soon as the regular-season records are complete while playoff formats explain remaining requirements.
- **Prediction progress and integrity** - Separated record progress from Advanced Mode progress, kept counters integer and schedule-aware, identified impossible league-wide records, and cleared stale Advanced Mode results when manual records change.
- **Device Sync identity safety** - Scoped stored device credentials to the active Sleeper user through identity hydration and account switching.
- **Regression coverage and documentation** - Added focused coverage for credential isolation, progress summaries, screenshot sizing, team-record snapshots, and the updated share-card contract.

## v8.8.2 - Prediction Integrity
*2026-08-28*

- **Playoff seeding consistency** - Shared one deterministic division-winner, wild-card, and tied-record ordering across the picker, validation, randomizer, exports, and share cards so accepted playoff matchups remain valid everywhere.
- **Prediction JSON backups** - Include the selected season and playoff bracket with regular-season records, and clear existing playoff picks when importing an older record-only file instead of combining them with unrelated records.
- **Regression coverage and documentation** - Added focused tests for tied playoff seeds, partial division fields, versioned exports, legacy imports, and the shared prediction-seeding contract.

## v8.8.3 - Trade Valuation & Readability
*2026-09-01*

- **Trade Agent card readability** - Kept team, rank, average, and estimate metadata readable as complete units in selected-player rows while preserving fixed value and remove controls when space is constrained.
- **League-aware redraft pick valuation** - Calibrated redraft picks against the available player range, active league scoring, prior production, and supported preseason ADP, with sparse-data fallback to the adjusted market model.
- **Preseason defensive valuation** - Used the most recent completed production season for IDP and D/ST values before the active season recorded stats, then switched automatically to current-season production.
- **Regression coverage and documentation** - Added focused Trade valuation and responsive layout coverage and expanded the Trade and architecture references for the new valuation boundaries.

## v8.9.0 - Trade Proposals
*2026-09-02*

- **Trade Proposal rooms** - Create private, league- and season-scoped trade conversations between the two connected Sleeper participants, with bounded expiry choices, counters, accept/decline/withdraw actions, unread updates, and terminal status timestamps.
- **Shareable proposal previews** - Share an opaque, revocable proposal link or QR code with a readable exchange preview while keeping the GridShift page and proposal actions participant-gated.
- **Sleeper follow-through** - After acceptance, guide the accepting manager to recreate the trade in Sleeper, inspect a possible matching transaction, and mark the GridShift record done without pretending GridShift can submit the Sleeper transaction.
- **Page sharing and route-aware previews** - Add native page sharing with a copy-link fallback and route-aware document/social metadata for the current GridShift surface.
- **Live and Statistics improvements** - Strengthen provider-backed clock/replay handling and add optional server-only StoryStats narratives with bounded caching, quota handling, and production scheduling.
- **Stable NFL calendar boundaries** - Resolve prediction league-year and preseason-to-regular-season boundaries against UTC calendar dates so behavior and automated checks do not change with the host timezone.
- **Regression coverage and documentation** - Add focused coverage across Trade Proposals, sharing, routing, StoryStats, live data, Statistics Scores, and responsive surfaces, with updated deployment and feature references.

## v8.9.1 - Trade Pick Clarity & Valuation
*2026-09-02*

- **Tradable pick labels** - Show only the guaranteed year and round for future picks instead of implying a projected slot or Early/Mid/Late quality.
- **Stable pick valuation** - Give every tradable pick in the same year and round one consistent value, independent of its original roster owner, while retaining the year-based uncertainty discount.
- **Trade card consistency** - Keep pick cards aligned with player cards by removing duplicate pick metadata and redundant projected labels.
- **Regression coverage and documentation** - Add focused unit and responsive coverage and update the Trade references for the corrected pick-label and valuation boundaries.

## v8.9.2 - Prediction Workflow & Share Cards
*2026-09-05*

- **Prediction workflow** - Reworked Predict around a records-first flow followed by the playoff picture, with season-aware labels, clearer prerequisites, and retired-route handling.
- **Share Card studio** - Added an ordered card, title, canvas, and theme workflow for Standings, Division Winners, Playoff Seeding, Champions, Full Bracket, and Team Record exports, with faithful screenshot capture, clearer readiness guidance, and responsive studio geometry.
- **Playoff integrity** - Strengthened deterministic reseeding and tied-record ordering so the interactive playoff view, snapshots, and share cards agree on legal matchups.
- **Trade Agent continuity** - Persisted an in-progress trade partner and selected assets by connected account, league, and season so navigation does not discard the draft.
- **PWA and responsive polish** - Regenerated full-bleed app icons and refined prediction, action-sheet, export, and display-size layouts across desktop and mobile surfaces.
- **Regression coverage and documentation** - Expanded prediction, trade-draft, routing, responsive, and tour-adjacent coverage and updated the related architecture and feature references.

## v8.9.3 - Draft Board Conflict Clarity
*2026-09-06*

- **Roster-only conflict highlighting** - Highlight a Draft Board candidate only when its bye overlaps a player currently rostered by the manager; saved Board candidates are no longer compared with one another.
- **Bye visibility and marker alignment** - Keep the `Bye` metric available for reviewing every player's bye week and vertically center conflict markers within their Board cards.
- **Regression coverage and documentation** - Update the Draft behavior reference and focused unit and responsive coverage for the roster-only comparison boundary.

## v8.9.4 - Draft Player Visibility & Keeper Timing
*2026-09-06*

- **All Players completeness** - Keep rostered players visible in War Room and Board, including players outside restricted draft pools, recorded keeper picks, and players beyond the ranked display window. Already drafted players remain reference-only.
- **Keeper-aware live timing** - Follow the first unfilled draft slot and skip future keeper selections when showing the on-clock team, next team, and picks until your turn across Draft views and recommendation timing.
- **Draft card readability** - Keep drafted-player status separate from the selected card metric on wide and narrow Board cards.
- **Regression coverage and documentation** - Add focused player-scope, keeper-progress, and responsive coverage and update the Draft reference.

## v8.9.5 - Live Draft War Room Access
*2026-09-07*

- **War Room during live drafts** - Keep War Room fully available while a Sleeper draft room is active, matching Board, instead of closing it the moment the draft starts. Completed and historical post-draft league years still route to Results.
- **Shared draft availability rule** - Give War Room and Board one availability predicate so the two views cannot drift apart again, and correct the unavailable copy to describe a finished draft rather than one that has started.
- **Regression coverage and documentation** - Add focused live-draft and completed-draft War Room coverage and update the Draft reference.

## v9.0.0 - Fantasy Intelligence & Visual Overhaul
*2026-09-17*

- **Fantasy Injuries** - Added a standalone, Sleeper-scoped injury workspace with rostered availability concerns, fantasy-team, position, NFL-team, and player filters, expandable evidence, and honest Sleeper-only fallback behavior when optional BALLDONTLIE designations are unavailable.
- **Fantasy Matchup drilldowns** - Added broadcast-style matchup previews, manager rivalry context, player comparisons, detailed scoring breakdowns, projections, opponent difficulty, weekly rank context, and responsive player drilldowns.
- **Fantasy and Statistics visual overhaul** - Refined Companion and Statistics hierarchy, loading transitions, team identity, responsive controls, mobile density, and data-surface readability across Fantasy and Statistics.
- **Matchup and Schedule week selection** - Kept Matchup and Statistics Schedule aligned with the active week, preserved future matchup visibility, and handled season and slate transitions without leaving stale or empty selections.
- **Heatmap completeness** - Kept incomplete and future weeks on the Heatmap axis, representing missing values as unknown instead of dropping the weeks as data arrives.
- **Trade reliability** - Repaired Trade workflow state and connected proposal paths so managers can complete a trade without losing the selected partner or assets.
- **Statistics Scores and Fantasy Live reliability** - Corrected signed-spot interception normalization, forward-pass replay attribution, final possession state, drive geometry, quarter interception counts, and drilldown scroll continuity.
- **Current-season and ranking accuracy** - Refreshed stale current-season finality, preserved valid zero and negative participant scores, and kept raw QB Heatmap stat modes independent of fantasy scoring settings.
- **Regression coverage and documentation** - Added focused unit, route, responsive, provider, loading-motion, and player-drilldown coverage, plus updated architecture, provider-boundary, and feature references.

## v9.0.1 - Fantasy Schedule & Matchup Clarity
*2026-09-20*

- **Fantasy Schedule (Beta)** - Added a season-long Schedule view under Fantasy with league and single-team modes, week-by-week pairings, distinct pending, bye, and unscheduled weeks, rematch context, and a jump into any week's Matchup.
- **Matchup preview status and scores** - Corrected the matchup preview so it says live only while a starter's game is on the clock, shows the real current score instead of the projection, and no longer lists unplayed starters as scoring or in progress. Finished players read "final", and the preview includes each team's projected final, record, points for, and points against, matching the main matchup header.
- **Matchup preview rivalry and keys** - Moved rivalry history into the preview with the series record, highlights, and latest meetings that open the source matchup, with a clear notice for seasons you were not part of, and reworded the late-game and comeback keys in plain language.
- **Fantasy Live accuracy** - Tightened play-by-play attribution and Sleeper reconciliation so unconfirmed plays never render as zero-point rows, defensive roles need explicit provider evidence, the slate axis covers the full week, and the Live record only settles a week once every starter is final.
- **Defense averages** - Companion Defense per-game averages now count only games a team has actually played, instead of every scheduled game in a week that has kicked off league-wide.
- **What's New tour** - Finishing the tour on the Matchups view no longer freezes the page, and the tour end-to-end checks use timeouts that fit lazy-loaded views.
- **Regression coverage and documentation** - Added focused coverage for the preview, schedule, Live record, defense averages, and reconciliation, and updated the Fantasy Live, scoring, and routing references.

## v9.0.2 - Fantasy Schedule Tour & Past-Season Matchup Finality
*2026-09-20*

- **What's New tour for Fantasy Schedule** - Added the Fantasy Schedule (Beta) walkthrough that v9.0.1 shipped without, so updating from earlier versions now shows the tour step for the new Schedule view.
- **Past-season matchup finality** - A matchup from a completed week now settles once the whole NFL slate is final, even when a starter has no schedule row of their own, such as a retired player, a free agent, or someone who changed teams since that season. Previously these matchups could stay unresolved.
- **Regression coverage** - Added a unit test for settling starters with no schedule row of their own once the week's slate is final.

## v9.1.0 - Global Search & NFL Matchup Intelligence
*2026-09-24*

- **Global Search** - Added an offline-first search palette available with Cmd/Ctrl+K, the desktop sidebar, and mobile navigation. Search players, NFL teams, games and weeks, fantasy teams, app views, and commands; supported player-stat, standings, ranking, trade-value, and league-leader questions can return inline answers.
- **NFL matchup drill-ins** - Open regular-season games from Statistics Schedule by week or team. The matchup view covers pregame comparisons, live score and game situation, and final results with leaders and unit performance.
- **Player data reliability** - Route ESPN player game logs and career data through an optional bounded server cache, while retaining the direct browser path when the cache is unavailable.
- **Fantasy and Statistics accuracy** - Keep Heatmap QB Sacks Taken and INTs Thrown routes intact, and count passing production once in All-position Defense totals and Heatmap team box scores.
- **Regression coverage and documentation** - Add focused search, NFL matchup, server player-data, Heatmap, and Defense coverage and update the related feature and architecture references.

## v9.1.1 - Player Measurements
*2026-09-25*

- **Player measurements** - Show player height and weight in Statistics profiles and box-score rows, Player Browser suggestions, and global search results when provider data is available.
- **Search index and data coverage** - Enrich the offline player index from existing ESPN roster data and normalize provider measurements consistently across player surfaces.
- **Regression coverage and documentation** - Add focused measurement, search-index, profile, and box-score coverage and update the related feature references.

## v9.2.0 - Heatmap Matchups & Rankings Filters
*2026-10-02*

- **Heatmap future matchups** - Show upcoming opponents and weeks, open a selected matchup, and review active players with totals and per-game averages for the selected statistic.
- **Rankings filters and navigation** - Combine position filters and preserve Rankings selections when moving through Fantasy Schedule and Statistics player views, while resetting stale filters when league or season context changes.
- **Defense rankings** - Improve position-aware opponent production rankings and team per-game comparisons.
- **Regression coverage** - Add route, Heatmap data, and responsive coverage for the updated Fantasy surfaces.

## v9.2.1 - Heatmap Sorting & Rankings Waivers
*2026-10-18*

- **Heatmap matchup sorting** - Sort weeks with games still to play by matchup rank; finished and bye teams sort below ranked teams by points scored. The grid sizes to the window once data loads.
- **Waivers in Rankings** - Bring free agents into Rankings with a projected-points sort and unrostered-only filter. Legacy Waivers links keep their selected position and open the corresponding Rankings view.
- **Tour route handling** - Keep a What's New tour on its destination if the previous view's initial route state finishes syncing late.
- **Regression coverage** - Add route and Heatmap data coverage for the updated Fantasy surfaces.
- **Live Heatmap refresh** - Refresh current-week fantasy stats while NFL games are live and mark teams with an active game.
- **Official fantasy scores** - Use Sleeper's `custom_points` override consistently across League History, Matchups, Schedule, Live records, and weekly exports.
- **League History cleanup** - Remove the redundant “Record book” eyebrow above the page title.

## v9.3.0 - Dashboards & Live Matchups
*2026-10-22*

- **Player dashboard** - The Statistics player page now opens on a play-by-play dashboard with tabs for the player's position: Overview, Passing, Rushing, Receiving, Kicking, Pass rush, Tackling, Coverage, and Every play. Seasons keeps the season-by-season page, with Game Stats, Fantasy Values, Visual, and career rows. Every play shows per-play fantasy points under your league's scoring.
- **Team dashboard** - The Statistics team page leads with a team hero (record with home and away split, division place, Super Bowls, division titles, and a next-game link), then Season, Players, Depth, and League tabs for the last three seasons. Season adds points by quarter and how each team scored, which filter each other; Players opens with position leaders and their depth-chart standing; Depth is ESPN's current depth chart as one table; League holds 20 unit ranks.
- **Pregame matchup preview** - Before kickoff, a Scores game opens on matchup ranks (each offense against the defense it faces), both teams' last five results, and season leaders at every position. A leader opens a season card with a game log and a link to the player page, and Team Stats shows season averages that open a week-by-week game log with NFL ranks.
- **Team Stats breakdowns** - A Scores team stat expands into the players who produced it, including penalties by player and the call. During and after a game, each team's season average and NFL rank sit above its list.
- **Scores game dashboard** - Game pages open on an Overview of scoring, win probability, the current drive, and leaders; the Scoring tab now lives there, and old Scoring links open Overview. Team Stats adds success rate, 20-plus-yard plays, goal-to-go touchdowns, drive results, special teams, and points in the final two minutes of each half, counted from the play-by-play. Play-by-Play opens on the current drive, with each play's down and a short note beside its lane and, while live, the next snap's line of scrimmage, line to gain, and down and distance; it also adds a Big plays filter. Game Story falls back to a recap built from the plays.
- **Fantasy Live in Matchups** - The Fantasy Live tab is folded into Matchups. Once your starters kick off, a replay bar, a Win chance / Lead chart, and a Scoring plays tab join the lineup; scrubbing or choosing a play rewinds the score, rows, and win chance to that moment. Earlier weeks of the season open at the final whistle, desktop hover cards sum up each player's game, and old Live links open Matchups.
- **Team scoring drilldown** - Choosing a team score shows where its points come from by lineup spot and scoring category: a projection board before kickoff, a scoreboard while games are on, and what beat or missed the projection once final. Hovering a team score with a mouse splits it by position.
- **Player breakdown redesign** - The Matchups player breakdown follows the player's game: projected stat line, likely outcome, recent form, defense tier, and projection build before kickoff; scoring pace while live; and game flow, stat rings, and usage once final.
- **Unified Trade values** - Every player is valued on one 0-100 scale by what losing them would cost in your league: about 15 is the best the waiver wire offers at the position, 50 is the league's median starter, and 90 is a top-5% starter. Points per game under your scoring are measured against each position's starter and waiver lines (set by league size, lineup, bench, and who is rostered), with last season as every player's starting point, snap share for role, a mild injury discount, and a 25% weight on a normalized KTC market signal. Players with a realistic role or recent production no longer fall to zero on sparse samples, KTC zero placeholders are treated as unvalued so a partial total is never called fair, and IDP, kicker, and D/ST values use the same scale. Trade-side totals may exceed 100; sent proposals keep their captured values and label older scales as legacy.
- **Trade matching and picks** - A player no longer inherits a namesake's KTC value when names match only after suffixes are stripped, and once the season's draft is complete Trade offers only future-year picks.
- **Rankings projections** - Weekly projected points skip players on bye or inactive and are scaled for injury status.
- **Compare Trade consistency** - Two-player Compare Trade scores now match Companion Trade for the same player.
- **Injuries deep links** - Injuries can open directly on a player.
- **Server and routing** - Added `/api/statistics/players/` and `/api/statistics/teams/` endpoints with matching nginx routes and a longer read timeout for cold seasons. Finished games' play-by-play is archived on disk and shared by Matchups and Scores, and `/fantasy/live` now opens Matchups.
- **Regression coverage and documentation** - Added coverage for the player and team dashboard models, Scores Team Stats breakdowns, play-by-play rows, and season context, the Matchups replay, slate axis, point sources, team scoring and player drilldowns, the play-by-play archive, Rankings projection eligibility, trade value scale, plus Player Dashboard, Team Dashboard, Statistics Scores, Fantasy Live, Player Matchup Drilldown, and Trade Engine references.

## v9.3.1 - Live Win Chance Fix
*2026-10-22*

- **Live win chance progress** - The Matchups win chance chart, replay bar, and live win chance now follow a game's clock when the live feed reports the quarter and time only in its status (such as "11:27 - 3rd"). Previously every such game counted as just kicked off, so the chart stayed blank at kickoff and the win chance barely moved.
- **Faster live chart load** - The live layer reuses the defense table and league averages Matchups already built instead of rebuilding them on load and on every live stat refresh.
- **Regression coverage and documentation** - Added coverage for clock-only game statuses, made the kickoff phase-strip and live expected-pace tests independent of timezone and rounding, and updated the Fantasy Live reference.

## v9.3.2 - Archived Play-by-Play Fix
*2026-10-22*

- **Player and team pages** - Statistics player and team pages showed "season data is unavailable" once any game in the season had its play-by-play archived, and Scores game pages failed for those games. Archived plays now report that no provider requests were made, so game details build normally.
- **Regression coverage** - Added coverage for game details served from archived plays.

## v9.3.3 - Live Scoring Accuracy
*2026-10-23*

- **Scoring play breakdown** - Hovering a scoring play in Matchups (or focusing it from the keyboard) shows where its points came from: each stat scored through your league's settings, plus any adjustment that matched the play to the official total. The card follows the mouse like the starter cards.
- **Live data stays on the server** - Finished games' player stats and finished weeks' game lists are now stored on the GridShift server alongside their play-by-play: served from disk during the 48-hour correction window, refetched once after it, then permanent. Live data is refetched from the provider at most every 5 seconds per game however many people are watching, so the provider's rate limit no longer runs out on busy Sundays. Player stats were previously re-read for every finished game on every poll.
- **Win chance chart and scoring plays** - The chart no longer loads flat with no scoring plays: a week's game list no longer freezes for hours after Thursday's game ends, a finished week retries plays that failed to load, and the live section stays off (plain Matchups) while the server cannot supply play-by-play or has no live data configured.
- **Play values** - Scoring plays now match the official fantasy scoring far more closely. Penalty yards no longer count toward a player (a flag after the play keeps the full gain; a foul during the play credits yards to its spot); touchdowns followed by a two-point try keep the touchdown; players with Jr./Sr./II names and starters sharing an initial and surname are matched; fumbles, passes defended, quarterback hits, split sacks and tackles for loss are credited as the stat lines show them; team defenses score special-teams return yards and coverage tackles; and game bonuses such as 20 carries or 100 yards land on the play that reaches them.
- **Win chance on every play** - Every scoring play shows its change in your win chance, with a decimal below 1%.
- **Regression coverage** - Added coverage for the server archive, play pricing, penalties, and the scoring play breakdown.
- **Live-week validation** - Checked completed-week play totals against Sleeper for every starter; remaining gaps settled through reconciliation.

## v9.3.4 - Mobile Matchups Polish
*2026-10-24*

- **Matchups player cards on phones** - Each card shows the player's photo, then the name with a position chip, then the game (`SEA v. KC` or `PIT @ NO`). Long names wrap instead of being cut off, and the rank stays on desktop.
- **Equal card heights** - A player with an injury designation no longer makes the card, and the opponent beside it, taller than the rest on touch screens.
- **Record on one line** - The team record, points for, and points against under each Matchups score stay on one line on phones.
- **Scoring play breakdown on touch** - Tapping a scoring play's points on a phone or tablet shows where they came from; tapping elsewhere on the row still replays from that play.
- **Refresh button** - Matchups refresh is a single icon to the right of Select Matchup, and it spins while refreshing.
- **Statistics pages on phones** - Player and team pages no longer scroll sideways; their tables and schedule strip still scroll side to side on their own.
- **Live load diagnostics** - With Companion debug on, `companionDebug.liveReport()` prints a timeline of every live data request (total and server time, and whether it came from the disk archive, the server cache, or the provider) alongside the page's load milestones. Live API responses carry a `Server-Timing` header and the number of provider requests they cost.
- **Update script** - `update.sh` downloads from the renamed `thejrudd/gridshift` repository and finishes the download before stopping the running app, so a failed download leaves it running.
- **Documentation** - Updated the Companion Shared Rows, Fantasy Live, and Player Dashboard references.

## v9.3.5 - Live Play Corrections
*2026-10-26*

- **Shared plays** - When two of your starters are credited on the same snap, such as a quarterback and receiver on one touchdown, Matchups shows one scoring-play row with both names, the combined points, and one chart step. The breakdown card lists each player's share. Players on opposite sides of the matchup keep separate rows.
- **Official corrections by stat** - When the official stats differ from the plays, the difference is split by stat and placed on the play that stat most likely came from, shown in the breakdown as "Official Rec Yards +2" and so on. Anything no stat explains appears as an "Official scoring correction" row. A correction never takes a positive play below zero.
- **Win chance chart** - A win chance saved while watching now replaces the reconstruction only for the play it was recorded at, with the same score. Previously one early save could hold the line flat for the rest of the day.
- **Play text** - A kicker credited from a touchdown row shows the extra-point sentence rather than the scorer's run or catch, and a shared row with the kicker adds the extra point to the play's sentence. Every defender a play credits is named in its text: tacklers, pass breakups, forced fumbles, and quarterback hits.
- **Regression coverage and documentation** - Added coverage for shared plays, per-stat corrections, saved win chance timing, extra-point and defender sentences, and updated the Fantasy Live and Play-By-Play Normalization references.

## v9.3.6 - Live Score Double Count Fix
*2026-10-26*

- **Live starter totals** - During a live game, a Matchups starter row could show about double the player's points. Sleeper often credits a play before the play feed delivers it, and those late plays stayed pending and were added on top of Sleeper's total until the game ended. They now confirm against Sleeper, so the row matches the official total throughout the game.
- **Regression coverage and documentation** - Added coverage for plays that arrive after Sleeper has counted them, and for a play Sleeper has not credited yet staying pending, and updated the Fantasy Live reference.

## v9.3.7 - Player Stats Scroll Fix
*2026-10-28*

- **Player game-log arrows** - The More Stats arrows scroll the game log in either direction instead of opening the game behind them. On desktop, the left arrow sits beside the frozen identity columns.

## v9.3.8 - Laterals & Faster Tab Returns
*2026-11-06*

- **Laterals** - On a completed pass followed by laterals, only the original receiver gets the catch, each carrier gets the yards they gained, and only the last carrier gets the touchdown or first down. A fumble after a lateral is charged to the player who lost it, and play-by-play replays show each carrier's run.
- **Interceptions and return tackles** - An intercepted pass also counts as a pass attempt and an incompletion. An offensive player who tackles the returner after an interception or lost fumble earns that tackle.
- **Shared plays in Matchups** - A play that scores for both teams appears once in the replay, chart, and scoring plays, with each team's points.
- **Live stat corrections** - During games, Matchups and the Heatmap check scores against Sleeper's latest stat lines again, so plays Sleeper never credits drop out and stats it adds without a play still count.
- **Faster Fantasy tab returns** - Going back to a Fantasy tab shows the same page right away while it refreshes, with no loading placeholder or repeated entrance. Changing league, season, week, or matchup still starts fresh.
- **Heatmap matchup filters** - Cap Outliers and Unrostered adjust future matchup ratings without changing past scores.
- **Game Story** - Game Story is now always written from the game's own play-by-play.
- **Standings and Rosters layout** - Standings use flat tables, Rosters switches between Players and Draft Picks with tabs, and phone Rosters and Matchups rows give long names more room.
- **Setup guide** - The README is shorter, with Docker and data setup moved to a self-hosting guide.
- **Readable play-by-play** - Every play now reads as a plain sentence in Matchups and Statistics, including catches and runs that end in a fumble, bad snaps, muffed punts, onside kicks, blocked kicks, lateral chains, and plays the provider sent without a summary. Interceptions name the thrower, the target, and where the ball was picked off.
- **Penalties in play-by-play** - A flag names the player, team, and jersey number, the foul, the yards, and where the ball is next. A flag that wipes out a play says what it cost: a touchdown called back, an interception erased, or a gain that didn't count.
- **Scoring matches Sleeper** - Fantasy points now match Sleeper's own totals for any league's scoring: special-teams scores and tackles, blocked kicks, per-carry points for every position, defensive stats by any player, 50+ yard field goals, kick-distance and catch-length bonuses, and first-down bonuses that count runs.
- **Defensive touchdowns** - A passing touchdown no longer counts as a defensive touchdown for the team that gave it up, and a forced fumble needs a defender who forced it.
- **Player drilldown matches the matchup** - A player's drilldown in Matchups shows the same live points as their row. Its scoring chart, expected pace, and estimated finish follow the game's own clock, so plays late in a half are no longer left off at halftime, and the points summary names every stat instead of grouping some under Other scoring.
- **Game clock in Matchups** - Hovering a starter during a game shows the game clock, including halftime, the same way Statistics Scores does, instead of the time of the player's last play.
- **International games** - Games at a neutral site, such as an international game in Madrid, show where they're played, use that stadium's roof, and no longer show the home team's weather.
- **Fumbles in play-by-play** - A fumble by a player whose abbreviated name matches a teammate's is charged to the right player, a run that ends in a lost fumble keeps its yards instead of the defense's return, and a catch or run that ends in a fumble gets the yards the official stats credit.
- **Live totals and first downs** - A play whose carries and yards Sleeper has already counted is no longer held out as pending when Sleeper credits a first down differently, so live totals no longer run ahead of Sleeper.
- **Position strength uses this season** - The scoring guide's Position strength switches from last season's results to this season's once four games have been played.

## v9.3.9 - Matchup Cards & Stat Lines
*2026-11-08*

- **Stat lines on phone matchup cards** - On phones, each starter's card shows their stat line once their game starts, attempts first in the same order as Sleeper (`16/26, 242 YDS, 1 PASS TD`, `5/8 REC, 43 YDS`), and the kickoff day and time in your own time zone before it. Stats come from the live feed, with Sleeper's stat line as the fallback, and follow the replay when you rewind.
- **Live game status on every card** - A player whose game is live shows a red live dot and the game clock (`● Q2 2:37`), on phones and desktop, bench included. Finished games show the final score (`W 33-10 @ BAL`).
- **Points breakdown in the player drilldown** - For live and finished games, tapping a player opens the drilldown with Where the points came from right under the score, led by volume stats such as completions and attempts, carries, and catches and targets. On phones the Game Flow chart sits above it; on desktop the chart matches its height.
- **Roomier phone matchup cards** - Phone cards drop the player photo for the name, the position beside it, the game line and the stat line. The position chip sits over the seam between the two cards, as on Sleeper, and paired cards stay the same height.
- **Compact phone header** - On phones the replay bar fits on one row and the scorecards are tighter, so the win chance chart starts about 100px higher.
- **Chart heading** - Win chance and Lead are now the chart's heading rather than a separate title and switch, and replaying shows the score as Live score.
- **Smoother phone scrolling** - Matchups no longer leaves cards blank for a moment while scrolling on phones during live games.
- **Hover card stats** - The desktop starter hover card counts every snap, including carries for no gain, incompletions and targets, and the browser's name tooltip no longer covers it.
- **Self-hosted down page** - Self-hosted deployments behind a Cloudflare tunnel can show a GridShift page instead of Cloudflare's error page when the server is unreachable. See the self-hosting guide.

## v9.4.0 - Smarter Search
*2026-11-09*

- **Recent searches and suggestions** - Before you type, Search shows your recent searches and the results you opened, your starters, and this week's games. Recents stay on this device and can be cleared.
- **Compare in Search** - "jsn vs kupp" or "bills vs chiefs" finds both sides and lines them up in a card: players by position rank, fantasy points, per-game average and games; NFL and fantasy teams by record and points. The better side of each line is marked. Two teams list only the games they play each other.
- **Live scores in Search** - On servers with live data, "bills score", "live scores" and "jsn live" show the score, clock and a live dot. A team's game adds points by quarter and its headline stats: total, passing and rushing yards, turnovers, sacks, third down and time of possession. Each game opens its Scores page.
- **Actions on results** - The selected result offers what you can do with it: trade for a player from his owner or trade away your own, open his roster or matchup, open a team's schedule or the standings, or a fantasy team's matchup. Press → to reach them from the keyboard.
- **League history in Search** - Ask for "champions", "2023 champion", "head to head dana" or "me vs dana", "trades with dana", "jsn trades", or "recent transactions" and get the answer from League History, once it has been opened on the device.
- **Search corrections** - Search no longer says it is showing results for a corrected word when the results matched what you typed, and words like "love" and "adds" are no longer corrected into a different question.
- **Free agents open from Search** - A free agent whom Sleeper lists with no team, such as Najee Harris, now opens their Statistics page from Search, Rankings and Rosters instead of saying no stats page is available.
- **Game logs after mid-season trades** - Statistics player game logs show the team, opponent and result for games after a mid-season trade, and only show byes when the player's team had no game.
- **Desktop matchup cards** - Desktop matchup cards show, beside the photo, the name with the position beside it, the game, then the stat line once the game starts or the kickoff day and time before it. In narrow windows the cards drop the team logo and then the photo, so names and games stay whole.

## v9.4.1 - Roster Link Fix
*2026-11-09*

- **Roster link from player stats** - Opening another team's roster from a player's Statistics page no longer flips back and forth between that roster and yours.

## v9.4.2 - Heatmap Matchup Details
*2026-11-09*

- **Flatter matchup details** - Opening an upcoming matchup on the Heatmap shows a cleaner sheet: a larger week and matchup header, player rows without the extra box around each one, and none of the repeated captions.
- **Clearer matchup ranks** - The scored and allowed lines say which way each rank counts, such as "1st most" or "8th fewest", so a rank never has to be read as good or bad.
- **Upcoming schedule** - Matchup details show the team's remaining weeks for the position, each with its Heatmap matchup rank and color, and rank the whole schedule from easiest to hardest. Bye weeks are marked.
- **Player position ranks** - Each player row shows where the player ranks at their position across the league this season, such as "5th WR overall", in place of the team.
- **This week's finished games count** - Team and player averages include a game that has already finished this week, even while other games that week are still to play.

## v9.4.3 - Mobile Fixes & Mid-Season Predictions
*2026-11-11*

- **Heatmap week sort keeps your place** - Sorting by a week on a phone no longer scrolls the Heatmap back to the first week.
- **Rank dots on phones** - The rank strips on a player's Statistics page show small round dots along the line on phones, as on desktop, instead of tall ovals.
- **Heatmap opens season stats** - Selecting a player from the Heatmap opens their Seasons tab instead of Overview.
- **Trade player rows on phones** - Add Player rows in Trade follow the Matchups card layout on phones: the position and status sit beside the name, and details wrap instead of being cut off.
- **Shorter bye label** - Matchups shows "Bye" instead of "Bye Week" on phones.
- **Mid-season predictions** - Reset Predictions keeps the result of every game already played, so a new prediction starts from each team's real record and only the remaining weeks are left to pick. Reset is available once games have been played, even with no picks yet.
- **Records stay possible** - Standard mode will not set a record, division record, or automatic balance below the wins and losses a team already has, or above what its remaining games allow.
- **Played games locked** - In Advanced mode, games already played are greyed out with the final score and can't be changed.
- **Weeks in order on desktop** - Advanced mode lists a team's weeks down the first column, then continues in the second.
- **Rank dots on touch screens** - On a player's Statistics page, tapping a rank dot names that player and highlights the dot; tapping the same player again opens their stats page.

## v9.4.4 - No-League Mode, Speed & Live Accuracy
*2026-11-18*

- **Use GridShift without a league** - With no league connected, Fantasy, League, Trade and Draft leave the sidebar and bottom bar, and a Connect League button takes their place. "Continue Without a League" on the connect page goes straight to Statistics.
- **Sample-data tour** - The first-run tour shows Fantasy, League, Trade and Draft with sample data when no league is connected, and ends with a prompt to connect a league or keep going without one.
- **Faster Fantasy first load** - Each week's player teams now come with Sleeper's own stats instead of one lookup per player. A cold load drops from over a thousand requests to a few dozen, a reload makes almost none, and fantasy points are calculated several times faster.
- **Instant season stats** - Reopening a player's or team's season stats is instant, finished games are fetched once and shared across every player in them, and a server restart no longer starts from scratch.
- **Less background work** - Live Matchups updates quickly only while a game in the matchup is live, slows down otherwise, and stops while the tab is hidden; finished schedule weeks are never downloaded again.
- **One play-by-play engine** - Statistics Scores now reads plays with the same engine as Fantasy, so who gets credit, play order and game status agree everywhere.
- **Play credit matches Sleeper** - Plays are credited the way Sleeper's official stats count them, checked against every game of weeks 1 to 10: interceptions returned and fumbled, plays with several fumbles, recoveries of your own team's fumble, solo and assisted tackles, QB hits, first downs, reversed plays, punts filed as fumbles, aborted snaps, blocked kicks, muffed punts, and players listed by legal name.
- **Late stat corrections** - Fantasy and Statistics keep checking a finished week for official stat corrections for about a week before treating it as final.
- **Schedule game sheet** - A compact score bar stays under the header once the scoreboard scrolls away, and finished games drop the repeated week and the "Now" record label.
- **Team page header** - The header is condensed to the current-season record, division place, and point differential; the next-game banner is one tappable card, and phones get wider side margins.
- **League Standings** - One table with a single sticky header, highlights for playoff spots and division leaders, and team names that open the roster.
- **League Activity and Fantasy Scoring** - Flatter layouts without boxes inside boxes; scoring details stay on one line, and Activity no longer shows a move count per transaction.
- **Defenses** - The Total and Per Game headings line up with their columns at every width.
- **Rosters** - The draft-pick scroll arrow is a tappable button without the fade, and player rows drop the repeated position and rank from season points.
- **Scores** - The season picker is hidden when only one season is available.

## v9.4.5 - Ticking Game Clock
*2026-11-22*

- **Ticking game clock** - During live games with play-by-play, the game clock on Scores and Matchups counts down between updates, shows the same second on both, and holds with the reason (Timeout, Flag, Incomplete, 2-min warning) when the clock stops. It never ticks during replay.
- **Spring drawers** - Mobile drawers release into a spring that keeps the speed of your swipe: a quick flick closes at that speed, and a short pull springs back to rest. Swiping a drawer down and then back up before lifting your finger keeps it open.
- **Mobile drawers** - On iPhone, a short drag on a drawer no longer closes it when you let go, and holding the drag handle no longer selects text.
- **Heatmap player details** - Player drilldowns show season points, snap percentages, weekly stats, and inactive-week details; historical Heatmap game sheets include the selected game's scoring.

## v9.4.6 - Live Scores & Defense Fixes
*2026-11-22*

- **Heatmap D/ST player filter** - The D/ST filter recognizes `DEF`, `DST`, and `D/ST` position labels, so team defenses are included regardless of which Sleeper label the league data uses.
- **Defense team search** - Fantasy Defenses search accepts team abbreviations, city and mascot names, and common D/ST or defense wording.
- **Live game clock** - Fresh play-by-play keeps the countdown moving even when successive updates repeat the same time. Stoppages hold the display, and a newer clock reading clears an old timeout.
- **Scores game header** - Team records, possession and timeout bars appear beside the scores. FLAG and TIMEOUT sit below the clock, with the next down and distance shown when available.
- **Play reviews** - Latest Play and Play-by-Play show reviews and rulings when the feed reports them.
- **Heatmap D/ST cards** - Expand team defenses to see roster status, game logs, and a link to team statistics. The Unrostered filter still excludes rostered defenses from scoring totals.
- **Live fantasy deductions** - Late play data no longer repeats a deduction that Sleeper has already counted.
- **Quarter stats** - Pick-sixes count as a pass attempt and interception in the quarter they occurred.
- **What's New tour** - See how to open season game logs and individual game scoring from the Heatmap details introduced in 9.4.5.
- **Global Search** - Searches like `Ravens Defense` and `Ravens D/ST` open the team’s defense statistics, including after a reload.

## v9.4.7 - Matchups & Mobile Sheets
*2026-11-24*

- **Heatmap tour examples** - The existing Heatmap tour shows an expandable game log for an upcoming matchup and a fantasy scoring breakdown for a completed game.
- **Mobile sheets** - A swipe through scrolled content stops at the top. A fresh downward swipe from the top pulls the sheet toward dismissal.
- **Desktop bye label** - Fantasy Matchups shows “BYE” so the label fits on desktop player cards.
- **Recent Form chart** - The faded average line sits above the bars and behind the score labels.
- **Report a bug** - The desktop sidebar and the phone app menu link directly to GridShift’s GitHub issue form.
- **Fantasy Schedule export** - Stats Export can include the league’s remaining regular-season matchups and byes in the downloaded JSON.
- **Fantasy navigation** - Heatmap appears immediately after Rankings.
- **Draft default** - Opening Draft goes to Results after the selected league year’s draft finishes. Before and during the draft, it opens War Room.

## v9.4.8 - Trade Pick Values Fix
*2026-11-25*

- **Dynasty draft pick values** - Trade loads KTC player values from its versioned data when the rankings page has no inline player list, so draft pick values no longer show as unavailable.

## v9.4.9 - Incomplete Trade Totals
*2026-11-25*

- **Incomplete trades** - When a player or pick has no value, its side shows the total of the valued assets with a "+" and how many have no value. The deal reads Incomplete Deal with no winner, and the asset reads No value instead of blanking the whole side.
- **Trade Intelligence and Upgrades** - Packages with a player or pick that has no value are left out instead of being ranked as if it were free.
- **Dynasty pick values** - If KTC lists no pick values, picks are estimated from this year's rookie class and marked with ~.
- **Sent proposals** - Proposals keep their totals for older versions and add the partial total so the share card shows it.

## v9.4.10 - Inactive Week Averages
*2026-11-25*

- **Heatmap and Matchups averages** - Weeks a player sat out on injured reserve or as inactive no longer count as 0-point games, so points per game reflects only the games they played.
- **Heatmap game log** - A missed game's note (DNP, or a status and injury such as IR - Knee) fills the empty stat cells instead of stacking under the opponent. A long note ends in an ellipsis, and a tap shows the full reason.

## v9.4.11 - Live Clock Stoppages
*2026-11-25*

- **Scores latest play** - The Latest play row under the game header follows every game event, including timeouts, official timeouts, and the two-minute warning, instead of skipping from the last snap to the next.
- **Live game clock** - When no new play arrives for 45 seconds, the clock holds and shows Waiting for update instead of running on through a review, injury, or other unposted stoppage.
- **Timeout labels** - Team timeouts name the team (GB TIMEOUT), and stoppages called by the officials, such as TV breaks and injuries, read OFFICIAL TIMEOUT.

## v9.4.12 - IDP Matchup Slots
*2026-11-26*

- **Matchups VS drilldown** - Leagues that start individual defensive players now get their own DL, LB, DB, and IDP FLEX rows in the slot comparison. IDP FLEX and Superflex no longer count toward the FLEX row, and the kicker and defense row is named for the slots the league starts (K, DEF, or K + DEF).
- **Scoring pace and Game flow** - A running total pushed below zero by a deduction, such as a lost fumble or an interception, now draws below a labeled zero line instead of flattening at 0.

## v9.4.13 - Scoring Category Totals
*2026-11-26*

- **Team scoring drilldown** - The final Scoring categories table lists each scoring category once with its total, instead of one row per player. A category scored by several players expands to show each one, largest first.

## v9.4.14 - Live Feed Corrections
*2026-11-27*

- **Declined penalties** - Scores play-by-play notes a flag the other team declined, such as "Green Bay was flagged for defensive too many men on field, declined.", instead of leaving it out.
- **Timeout bars** - The Scores header counts timeouts from the play feed, so a bar goes away when the timeout appears in the plays instead of before.
- **Corrected plays in Matchups** - When a play's description is rewritten after the fact, its fantasy points are re-scored everywhere the original counted, and finished games are rechecked for corrections every 15 minutes.
- **Live game clock** - The clock runs for 50 seconds without a new play before it holds and shows Waiting for update.

## v9.4.15 - NFL Schedule Flex Fix
*2026-11-28*

- **Week 12 Sunday Night Football** - Corrected Raiders at Browns to 8:20 p.m. ET on NBC, Patriots at Chargers to 4:05 p.m. ET on CBS, and Titans at Jaguars to 1:00 p.m. ET on FOX.
- **Schedule updates** - GridShift saves revised NFL kickoffs and broadcasts on the server and checks for flexes every 15 minutes. Open Statistics, Fantasy Matchups, Fantasy Live, Predictions, and Search views pick up the published schedule. Saved game picks and live scores remain intact.

## v9.4.16 - Trade Valuation v4, Trade Visuals & Platform Polish
*2026-11-29*

- **Trade Valuation v4** - Recalibrated player trade values around positional drop-off and scarcity with no artificial position caps, balanced starter separation (waiver = 12, elite = 100), within-position KTC re-anchoring so custom positional scoring and league size set cross-position ceilings, early-season prior-year decay by Week 6, dynamic custom flex slot resolution, a dedicated **Keeper** league tier, and position-specific NFL aging curves for Keeper/Dynasty IDP.
- **Trade Agent Visuals & Hover Cards** - Redesigned the Trade Agent scoreboard into a Broadcast Editorial football passing-arc dial (dashed pass trajectory, 50-yard midfield anchor, center-origin gradient flight trail, grouped Clear/Send action rail, and responsive mobile stacking), removed decorative accent stripes from Trade player cards, tightened card rows to focus on team, rank, and seasonal points, added a Matchup-style **Trade Value Hover Card** (scannable bullets, weekly points bar chart, Low/Avg/High range visual, and touch toggle), and added an explicit league-relative **Open Roster Spot (+X)** row on uneven trades alongside a neutral note on unbalanced deals.
- **Extra Matchup vs. League Median** - Standings, weekly records, and Matchups now reflect Sleeper's league-median win/loss/tie when enabled.
- **Global Search Expansion** - Added instant zero-network answers for `my live matchup` and `<player> live`, plus searchable 2026 Scout rookie prospects.
- **Dynamic What's New Upgrade Tours** - Scaled upgrade tours by version distance: full tour for 1 crossed release, latest-release tour capped at 6 steps for 2–3 crossed releases, and a Welcome Back digest without a forced multi-version tour for 4+ releases or major jumps.
- **IR Slots & Dynasty Future Picks** - Fantasy Rosters and Matchups now display Sleeper injured-reserve assignments and empty IR slots separately; unlisted future Dynasty draft picks now anchor on the Mid baseline with a progressive per-year discount instead of landing on Early.
- **iPhone 12 mini (375px) & Layout Polish** - Resolved mobile overflow and truncation across NavBar, BottomTabBar, Draft Results, Defense, Standings, Matchups, Heatmap, and Trade Agent; sealed sticky header subpixel seams; formatted live kickoff timelines in the viewer's local browser time zone; and fixed clicking another team's matchup in Fantasy Schedule.
- **Accessibility, Performance & Service API Foundation** - Added modal focus trapping, skip-to-content navigation, roving sub-nav keyboard arrows, selective release cache preservation, visibility-aware polling, and header-authenticated `/api/v1` service endpoints.

## v9.4.17 - Heatmap Unrostered Rank Fix
*2026-11-30*

- **Fixed Heatmap Unrostered team PPG & NFL rank** - Kept both team scored and opponent allowed PPG and NFL ranks fixed to all NFL players when the Unrostered filter is toggled on, while still re-ranking future matchup cells, upcoming schedules, and drilldown player lists for waiver streaming.

## v9.5.0 - NFL History & Stats Caching
*2026-12-06*

- **NFL history back to 2002** - Statistics Scores and Standings show every regular season from 2002 to the current season. Team and player play-by-play pages go back to 2022.
- **Retired player profiles and search** - Global Search finds past seasons and retired or inactive players with no live provider call. A retired player opens a career profile with season totals and a game log that loads when you open it.
- **Server stats caching** - Game lists refresh every minute during live games, every 5 minutes before kickoff, and every 45 minutes when no game is near. Finished regular seasons are stored week by week and sealed. Team stats come from stored weeks, and player designations load once for all 32 teams.
- **Live and finished games** - The live scoreboard refreshes every 5 seconds; live play-by-play stays at 8 seconds. Finished games are rechecked after 15 minutes, 2 hours, and 6 hours, and become permanent after 48 hours. The browser stops live polling on finished weeks and seasons.
- **Stored season data** - A server database keeps regular-season games, team and player season snapshots, and weekly Sleeper stats, so they survive a server restart. A background worker fills it within the provider's rate limits. `/api/health` reports the store and sync status.
- **Edge caching** - Public `/api/statistics/*` responses send ETags, answer `304 Not Modified`, and allow shared caching. Status, ESPN week, week export, live, fantasy, and error responses are not cached.
- **Overnight history backfill** - Self-hosted servers can fill 2002–current history overnight with `npm run backfill:history` (default 02:00–06:00 America/Chicago). The run resumes from its last checkpoint.
- **No-key mode** - History pages and search work from stored data only, with no live provider key.

## v9.5.1 - Kicker Rankings Filters
*2026-12-07*

- **Kicker Rankings filters** - Fantasy Rankings adds four kicker sort options: `Field Goal %`, `Longest Field Goal`, `Extra Point %`, and `Overall Kick %`.
- **League and position gating** - These kicker sorts appear only when the connected league rosters kickers and the active position filter includes `K`.
- **Made and attempt context** - Each kicker sort shows made-of-attempted totals in a secondary column on desktop and under the value on mobile.
- **Ties and exports** - The sort breaks ties by attempt volume or made field goals. PNG, CSV, and TXT exports include the selected kicker metric and context.
- **Season longest-kick aggregation** - Season stat aggregation takes the highest weekly value for `*_lng` stats and does not add weeks together.
- **Rankings header and menu fit** - The desktop `Sort` selector keeps a readable width, and the metric column fits kicker labels cleanly on desktop and phone screens.

## v9.5.2 - Matchup Win Probability Lock Fix
*2026-12-07*

- **Both rosters must finish to lock 100%** - Fantasy Matchups no longer rules a matchup as `100%` won or `Final` while the leading roster still has players left to play. A matchup locks to `100%`, `0%`, or `50%` once every starter on both rosters finishes (or has a confirmed bye).
- **No 100% rounding while unsettled** - Live Chart tooltips, selected-play callouts, and Matchup Preview now show `>99%` and `<1%` while unsettled and do not round `99.9%` to `100%`.
- **Live clock and replay guards** - Live games at Q4 `0:00` keep a positive remaining fraction until official `Final` status arrives. Mid-game replay points stay unsettled until the final close.
- **Pending confirmation copy and cache bump** - `Final details` notes pending official confirmation until Sleeper reconciles, and cached win-probability history moves to `v4`.

## v9.5.3 - Heatmap Out-Player Filter & Bye Week Rows
*2026-12-08*

- **Exclude ruled-out players by default** - Fantasy Heatmap future matchup rankings now exclude players ruled out (Out, IR, PUP, NFI, Suspended, Inactive, Exempt, and Reserve) by default, while keeping Doubtful and Questionable players.
- **Include Out filter** - A new `Include Out` toggle in Matchup Filters and the drilldown lets you include ruled-out players on demand, with or without `Unrostered` active. Opponent allowed totals still include all players, and out players stay visible in the drilldown list with their status badge.
- **Bye week rows in drilldown game logs** - Completed bye weeks now render as `BYE` rows in place in Heatmap drilldown game logs instead of leaving a gap between played weeks.

## v9.5.4 - Matchup Live Card Overflow
*2026-12-13*

- **Shorter live game line** - Live Fantasy Matchups player cards now show only the clock, the game score, and the opponent (for example `Q2 8:44 · 14-7 IND`), so the line no longer cuts off on phones. When space runs out, the opponent drops whole instead of mid-word.
- **Pregame-only details** - Positional rank and weather show only before kickoff. Play text and stop reasons such as `Official Timeout` move to the hover card.
- **Open the game in Scores** - On desktop, the team logo on a player card opens that game in Statistics Scores. The game row in the player drilldown also opens Statistics Scores.

## v9.6.0 - Playoff Picture
*2026-12-14*

- **Playoff Picture tab** - Statistics adds a `Playoff Picture` tab that shows each conference's seven seeds and the playoff bracket as if the regular season ended today. Desktop shows the full bracket; phones show one conference at a time with an `AFC`/`NFC` switch.
- **Clinched seeds and set matchups** - A lock marks each seed that can no longer change, and each Wild Card game is tagged `SET` or `PROJECTED`. A banner states that the bracket is final only after Week 18.
- **Teams still in the race** - Below the bracket, `On the bubble`, `In the hunt`, and `Eliminated` list every other team, with games back from the last seed.
- **Seeds and clinch marks in Standings** - Once a team clinches or is eliminated, the current-season division standings show playoff seeds and the marks `*` (top seed and bye), `z` (division), `y` (wild card), `x` (playoff berth), and `e` (eliminated), with a key below the table.
- **NFL tiebreakers** - Standings and seeds follow the NFL tiebreaker procedure for division and wild-card ties. Clinch and elimination marks use safe math, so a mark is never shown before it is certain.
- **No-key mode** - The Playoff Picture and Standings marks use the season schedule and live results and need no provider key.

## v9.6.1 - Live Results Fallback
*2026-12-14*

- **Game results stay current** - Standings, Playoff Picture, Schedule, and Scores keep updating as games end, even when the server cannot reach the score service. Your browser now loads the week's results directly, so records, clinch marks, and eliminated teams match the latest finals.
- **Clear status when results are missing** - The Playoff Picture says `Loading game results…` while results load and `Game results are not available right now.` if none arrive, instead of saying the playoff picture starts after Week 1.
- **Games back in the key** - The Playoff Picture key now explains `GB` as games behind the 7 seed, so it reads on touch screens too.

## v9.6.2 - Team Defense Names
*2026-12-14*

- **Team defenses show their name** - The player drilldown in Fantasy Matchups now shows the team name for a team defense, such as New Orleans Saints, instead of `Unknown Player`.

## v9.6.3 - League Playoff Bracket
*2026-12-15*

- **Playoff picture in League Standings** - Once a team clinches a playoff spot or is eliminated, current-season League Standings shows the marks `*` (first-round bye), `z` (division), `x` (playoff spot), and `e` (eliminated) beside team names, a lock on each seed that can no longer change, and a `GB` column for games behind the last playoff seed. Marks use safe math, so a mark never shows before it is certain.
- **Projected bracket** - During the regular season, a projected bracket shows the seeds as if the season ended today, with each first-round game tagged `Set` or `Projected` and a count of locked seeds.
- **Live playoff bracket** - During the playoffs, the championship bracket and the Toilet Bowl or consolation bracket show live scores that refresh every minute. Each round fills in as soon as its NFL games are final, before Sleeper records the result.
- **Every Sleeper playoff setting** - Brackets follow the league's playoff start week, 4 to 8 playoff teams, one or two weeks per round or a two-week championship, fixed or re-seeded rounds, and a Toilet Bowl or consolation lower bracket.
- **Bracket fixes for finished seasons** - Division winners take the top seeds, two-week rounds add both weeks, and re-seed brackets show Round 1 and the byes.
- **Easier bracket scrolling on phones** - The fade at the edge of a scrolling bracket is lighter, so the next round stays readable. Team names with a clinch mark wrap to two lines before they are cut.

## v9.6.5 - Consolation Bracket Fix & Sleeper-Only Fantasy
*2026-12-15*

- **Consolation brackets narrow each round** - League Standings consolation brackets now narrow from Round 1 to the semifinals to one final. The other games move to a Placement games lane below the bracket.
- **True places for consolation games** - Consolation placement games now show league places, such as 11th place, instead of Sleeper's bracket numbers, such as 3rd place. Final placements for finished seasons use the same places.
- **Sleeper-only fantasy** - Removed ESPN fantasy-league support. Sleeper is the only fantasy platform. ESPN NFL data (scores, schedule, statistics) is unchanged.

## v9.6.6 - Playoff Matchup Opponents
*2026-12-15*

- **Playoff opponents follow the bracket** - Fantasy Matchups now pairs teams in playoff weeks by the playoff bracket, so each team sees the same opponent as League Standings and Sleeper. Before, a team could see a schedule opponent, such as the 7th seed instead of its first-round opponent.
- **Undecided playoff opponents** - A playoff team whose next opponent is not decided yet sees that the opponent is not available yet, not a bye week.

## v9.6.7 - Player Quarter Splits
*2026-12-18*

- **Quarter values line up** - Statistics Scores player drilldowns now show each quarter's values under the matching column heading, like the full-game row.
- **Phone quarter tables fit** - On phones, the quarter table fits the player card, so every column and the Total row show without a sideways scroll.
- **Complete Defense quarters** - Defense quarter rows now show solo tackles, tackles for loss, and passes defended, and a shared sack counts as half a sack each.

## v9.7.0 - Display Options and GridShift Lite
*2026-12-18*

### New Features

- Choose Classic or Minimal in Display, then adjust spacing, color mode and accent independently.
- Open [GridShift Lite](https://gridshiftapp.com/lite/) for text-only NFL scores, Sleeper matchups, rosters and standings. Check the last update and refresh when you need new data.

### Improvements

- Win Chance curves and rounded Lead steps follow the recorded plays. Larger scoring markers and a gold selection ring make it easier to follow a replay.
- Charts draw on arrival and rewind when you step back. Dragging stays immediate, and reduced motion skips the animations.
- Buttons, tabs and rows respond when pressed. Grouped tooltips wait half a second to reduce interruptions as you move between controls.
- Quarter splits fit on phones, line up under each heading and include more defensive stats.

---

## v9.7.1 - Mobile Matchup Charts
*2026-12-19*

### Improvements

- Win Chance and Lead charts use thinner lines and smaller scoring dots on narrow screens. Desktop charts keep their current styling.

### Bug Fixes

- When scoring dots overlap, tap the group and choose a play from Nearby plays. The closest play appears first. Replay waits until you make a selection.
- Swipe vertically over the chart to scroll the page without moving replay. Drag horizontally to scrub through the matchup.

## v9.7.2 - Drilldown Entrance
*2026-12-20*

- **Drilldown entrance** - The Fantasy Matchups player drilldown animates its whole dashboard when it opens: sections lift in one after another, stat bars grow, rings sweep, columns rise, and chart marks fade in. Parts that appear later, such as a picked game, show at once.

## v9.7.3 - Game Flow Entrance
*2026-12-20*

- **Game flow in step** - In live and final games, the Matchups player drilldown waits briefly for play-by-play, then the game flow chart draws with the rest of the opening animation. Its line, plays, and pace guides sweep in together and finish with the bars and rings.
- **Self-caught passes** - When a quarterback catches their own deflected pass, the play feed and fantasy points count the catch, its yards, and its first down as well as the pass. The play reads "threw and caught". A two-point try caught by its own passer counts both sides.

## v9.8.0 - Push Notifications
*2026-12-20*

### New Features

- **Push notifications** - Get alerts on your phone or computer for the NFL teams you follow: scores, turnovers, big plays, quarter results, and final scores. Kickoff alerts are optional.
- **Fantasy alerts** - For each Sleeper league, get alerts when your starters score, turn the ball over, or make a big play, when a starter is ruled out, at the end of each game window, and when your matchup ends. Opponent plays are optional.
- **Follow a game** - Tap the bell in a box score to follow one game until it ends.
- **Quiet hours and limits** - Set quiet hours. Alerts arrive in groups, and a daily limit keeps them from piling up. On iPhone and iPad, add GridShift to the Home Screen first.

### Improvements

- Trade proposal rooms leave GridShift. Proposals, Send, Share, counters, and share links are gone. Trade values, Agent, Intelligence, Upgrades, History, and suggested trades stay. Old proposal links open Trade Agent.

### Bug Fixes

- The expanded desktop sidebar fits on 768 px laptop screens at every display size, so its lower options and the version stay visible.

## v9.8.1 - Dialog Press Feedback
*2026-12-21*

- **Press feedback on controls only** - A tap on empty space in a dialog, or outside an open menu, no longer presses the whole surface like a button.

## v9.8.3 - Playoff Week Fixes
*2026-12-22*

- **Matchups no longer freezes** - A playoff week with no opponent yet, or a playoff bye, opens normally.
- **Matchups opens on the finishing week** - The next week opens by default only after Sleeper moves its display week and, in the playoffs, decides every opponent. You can still select a later week.
- **Eliminations count tiebreaks** - Statistics Standings and Playoff Picture mark a team as eliminated when it can only tie for the last wild card and cannot win the tiebreak.

## v9.8.4 - Standings Freeze for the Playoffs
*2026-12-22*

- **League Standings stop at the end of the regular season** - Playoff games no longer change records, points, or seeds.
- **The bracket leads in the playoffs** - Once the playoffs begin, the bracket shows at the top of League Standings and the regular season table moves to the bottom. Finished seasons use the same order.

## v9.8.5 - Consolation Bracket Results
*2026-12-22*

- **Consolation and Toilet Bowl brackets fill on time** - In leagues that re-seed each round, the next round now fills when the week's last NFL game ends. First-round games show in the main bracket, not under Placement games.
- **Bracket scores show in every open week** - Scores and results no longer go missing when Sleeper's weekly pairings differ from the bracket.
- **Stat corrections reach the bracket** - An open League Standings page keeps checking a scored week until Sleeper records every result.
- **Game-week export standings stop at the regular season** - Playoff games no longer change records, points, or seeds in the export.

## v9.8.6 - Play Feed Credit Fixes
*2026-12-23*

- **Teammates who share a last name keep their own plays** - The play feed tells apart teammates such as A.J. and Avieon Terrell. A starter no longer gets a teammate's plays. When a finished game does not show who made the play, neither teammate gets credit.
- **Tackles after a turnover count** - A quarterback or other offensive player who tackles or strips the returner gets the credit, and so do the defenders on each part of the play.
- **Sacks in the end zone count as safeties** - The defense gets the sack and the safety.
- **Dropped snaps are credited correctly** - Notes before a loose snap no longer hide the fumble, and a stop behind the line counts as a tackle for loss.
- **Team defense yards match more often** - Sack yards on fumbles, and returns cut short by a penalty, now stop at the correct spot.
- **Kicks are credited correctly** - Blocked field goals returned for a touchdown, extra points the defense returns, and extra points the play text repeats now score as they should.
- **Forced fumbles show in the points breakdown** - A forced fumble by an offensive player has its own row in the scoring play card.

## v9.8.7 - Defense Tier Bars Fix
*2026-12-24*

- **Vs defense tier** - The points-per-game bars in the Fantasy Matchups player drilldown show again for quarterbacks, wide receivers, and tight ends. One game without a completed pass had hidden them for the whole league.

## v9.9.0 - Playoff Leagues
*2026-12-30*

- **Playoff Leagues (Beta)** - Add a Sleeper Playoff League by ID or link in Switch League. See the teams, draft, rosters, and player rankings for Playoff Points and Playoff Chopped leagues.
- **Live playoff scores** - Scores ranks every team by round or by total points and updates during games. Open a team to see each player. My Team shows your rank and lineup.
- **Chopped cut line** - Playoff Chopped leagues show the cut line, the points between each team and the cut, and the teams in danger.
- **Play profile** - The Fantasy Matchups player drilldown shows how often a quarterback, running back, receiver, or tight end sees each play type, the points scored on it, and how much this week's opponent allows. It follows your league's scoring. It also shows snap share, target share, red zone chances, and points against expected points.
- **Slot and outside receivers** - The drilldown shows a receiver's role and how many points the opponent allows to each role. The Heatmap can show only slot or only outside receivers.
- **Play mix** - Team pages, quarterback pages, and games in Statistics Scores show what an offense calls: short and deep passes, inside and edge runs, shotgun, under center, and no huddle, with a success rate for each.
- **Adjusted defense** - A new rating of all 32 defenses grades each play against the league average for its situation and corrects for the opponents faced. It is on the team page League tab, in the Heatmap, and in the drilldown.
- **Offensive line** - Team pages have an O-line tab with pass and run blocking grades, league ranks, and the usual starters with their injury status.
- **Blocking in the Heatmap and drilldown** - The Heatmap adds QB Hit % and Yds Before Contact. The player drilldown compares the offensive line with the opposing defense.
- **Recent form for defenses and IDP** - The Fantasy Matchups player drilldown splits each week of a team defense or IDP player into scoring groups that follow your league's rules. Select a week to see the points for each stat and where that opponent ranks in points allowed to the position.
- **Scoring vs opponent** - Shows the player's average in each scoring group beside where this week's opponent ranks in points allowed there.
- **Vs opponent tier** - Shows a team defense's points per game against stingy, average, and generous opponents.
- **Team defense projections** - Projections from Sleeper no longer overstate punt return yards.
- **Earlier playoff clinches** - Statistics Standings and Playoff Picture mark a clinched berth as soon as the remaining games guarantee it, including when rivals still play each other.
- **NFL playoffs in Statistics Scores** - Scores shows every playoff round, and playoff alerts open the correct game. From January 1, Scores stays on the current season.
- **Fantasy weeks in the NFL playoffs** - Sleeper leagues keep their own week when the NFL playoffs start. Fantasy alerts stop after the regular season, and NFL alerts include the Super Bowl.
- **Injuries and Trade in the NFL playoffs** - Injury reports and weekly projections from September no longer show as current.
- **Super Bowl label** - Player game logs label this season's Super Bowl correctly.
- **Team statistics after January 1** - The NFL matchup view keeps refreshing the current season during the day.
- **Fumbles credit the right yards and scores** - A player who recovers their own fumble in the end zone keeps the touchdown. Runs before a fumble, and gains on a lost fumble, count to the correct spot.
- **Fake kicks count tackles** - A defender who stops a fake punt or fake field goal gets the tackle at any position.
- **Punts after a bad snap** - The snapper or punter is charged with the fumble only, and the defense no longer gets a fourth-down stop.
- **Intentional grounding on fourth down** - The defense now gets the fourth-down stop.
- **First downs lost to a penalty** - A holding or blocking foul that leaves the gain short of the line no longer gives a first down.
- **Kick return fumbles** - The kicking team gets the yards after it recovers, and only the tackler who stopped the returner gets the special teams tackle.

---

## v9.9.1 - Current NFL Times and Scores
*2027-01-01*

- **Game schedules** - Kickoff times and channels stay current when the league sets or moves a game. All Week 17 games now show the correct day and time.
- **Live scores** - Scores, Standings, Schedule, and Heatmap keep their NFL scores when one source is down, and never show a saved copy of old scores as live.
- **Playoff Leagues** - Game times, clocks, and NFL scores come from the same source as Statistics Scores, with two backups.
- **Team depth charts** - The Depth tab on team pages loads again, and an empty chart is no longer kept for a day.
- **GridShift Lite** - NFL scores load again.
