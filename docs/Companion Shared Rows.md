# Companion Shared Rows

Back: [[Home]]

This is the source-of-truth note for Companion and Trade-adjacent selector/player row rendering.

## Canonical Files

- `src/components/companion/CompanionPlayerRow.jsx` — canonical player row renderer for Companion player lists and Trade-adjacent player pickers.
- `src/components/companion/CompanionAssetRow.jsx` — canonical selectable asset row for player/pick/manager assets in Trade and Companion selector contexts.
- `src/components/companion/CompanionSelectorControls.jsx` — canonical selector rails, buttons, segmented controls, and search fields.
- `src/components/HorizontalScrollCue.jsx` and `src/hooks/useHorizontalScrollCue.js` — canonical left/right scroll affordance for overflowing selector and tab rails.
- `src/components/companion/PlayerStatusBadge.jsx` — player availability/status badge rendering; uses local row contrast when rendered inside `CompanionPlayerRow`.
- `src/hooks/useCompanionPlayerLocalContrast.js` — measures the badge/text position inside a rendered row and chooses the readable start/mid/end gradient foreground.
- `src/utils/teamVisualTheme.js` — canonical NFL team theme, gradient, overlay, tint, and contrast source.
- `src/utils/companionAssetVisuals.js` — shared player image, team logo, initials, position color, and asset visual helpers.
- `src/index.css` — shared `.companion-player-row`, selector, and asset-row CSS.

## Ownership Rule

Use the shared renderer for row styling and visual structure. Feature screens should provide context-specific data and behavior only.

The shared layer owns:

- Team gradients, tints, overlays, and local contrast variables.
- Player headshots and fallback initials.
- Team logo rendering and failed-logo slot preservation.
- Position badges, player status badges, selected/disabled/interactive states, hover/focus glow.
- Shared desktop/mobile row mechanics and no-overflow defaults.

Feature screens own:

- Sorting, filtering, scoring, projections, trade valuation, and route state.
- Contextual metrics such as rank, season points, projected points, KTC value, owner, matchup, trend, or actions.
- Section-specific column templates passed into the shared row.

Fantasy player-card surfaces pass `showAccentRail={false}` so team and position
identity comes from the row treatment without a decorative vertical border;
the shared hover/focus glow remains available for interactive rows.
Draft and Trade may retain an accent rail where it communicates selection,
ownership, or another feature-specific state.

Do not re-create local luminance helpers, team-gradient helpers, headshot fallback logic, status badge contrast, or selector button styles in feature components. Extend the shared files instead.

## Scrollable Rails And Cues

Use `useHorizontalScrollCue` with `HorizontalScrollCue` for overflowing tab rails, selector rails, and dense mobile control rows. The cue should be positioned in the same shell that defines the rail's visual width.

For full-bleed mobile rails, the shell must share the rail's negative margin or full-bleed width. Do not mount the cue inside a narrower parent while the scroll rail bleeds to the viewport edge; the cue will stop early and text can remain visible beside the arrow.

When changing cue layout, keep a Playwright geometry assertion that compares the cue's rendered edge with the scroll rail's rendered edge. The cue should cover the actual right/left edge, not merely be visible.

## Player Row Pattern

Use `CompanionPlayerRow` for player rows in:

- Companion Roster
- Companion League
- Companion Rankings
- Companion Waiver
- Companion Matchup player rows. On phones (≤480px) each card has no headshot: the name with an inline position chip (`showPosition` with `positionPlacement="identity"`) and any status badge flowing after it, then the game line without the position (`SEA v. KC` / `PIT @ NO`, the result once final, `W 33-10 @ NO`, or the live dot, clock and score while live, `● Q2 2:37 14-7 NE`), then the stat line once the game has started or the local kickoff day and time before it (see Narrow Core names below); rank and weather stay desktop-only. Desktop cards (above 480px) carry the same three lines beside the photo and team logo in a 78px card (`MATCHUP_CARD_MIN_HEIGHT`): the name with its inline position chip and status badge, the game line followed before kickoff only by rank, weather and the pregame range (live: `● Q2 2:37 14-7 @ NE`; final: the result), then the stat line or kickoff (11px labels, 12px numbers). The game line comes from `src/utils/matchupGameLine.js`. A live line is a score part and an opponent part in a one-line wrapping box (`.companion-matchup-game-line`), so a card too narrow for both hides the opponent whole and never cuts a word; phones drop `@` / `v.` beside a score. The score is the live provider game's, player's team first; with no live data key, and at a replay moment, the line keeps `● Live @ NE` / the moment's clock with no score. The play-by-play stop reason (Timeout) shows on the hover card, never on the card. A desktop card's team logo is its own button (`teamLogoAction` on `CompanionPlayerRow`, which needs `separateAction`): it opens the player's game in Statistics Scores (by the live game id, else by week and teams), above the row's primary action with a 44px hit area and a hover/focus ring and no transition. Team defense cards (the logo is the avatar) and cards at 400px or narrower (no logo) have no logo link; on every card the drilldown's matchup row opens the same game in Statistics Scores. Touch: a tablet's desktop card opens Scores on a logo tap; phones use the drilldown row. Each desktop card cell is a `matchup-card` size container: at 400px or narrower the team logo and its track drop, the photo shrinks to 36px, the line keeps only the game, and the status badge shows its short label; at 260px or narrower the photo collapses and names wrap like phones. A narrow card's stat line wraps between segments and its paired card stretches to match. Every live row, phone or desktop, leads its game line with the live dot and game clock and drops the player's own team. The name line wraps between words rather than truncating, and the inline injury link sets `min-height: 0` so the global coarse-pointer 44px button rule cannot make injured rows taller (its `::before` keeps the 44px hit area).
- Matchup preview "Who decided it" / movers cards (`PreviewPlayerCard` in `MatchupPreviewModal.jsx`): the shared row with the position folded into the meta line; the projection chip is a `CompanionPlayerStatus` with `localContrast={false}` on a theme-surface backing so its semantic tone stays readable on any team gradient. "Where the rosters lead" stays the mirrored number/bar comparison.
- Heatmap player drilldown/performer lists
- Trade roster picker, roster browse, and Upgrade Finder mover rows. On phones (≤480px) the roster picker (`TradeRosterPicker.jsx`, `.trade-roster-picker-row.is-phone`) follows the Matchups phone card: no headshot or team logo, the position chip and status badge inline after the name, the owner (all-rosters search) as the first metadata segment, and metadata that wraps by whole segment to at most two lines (rows are virtualized at a fixed height) instead of ellipsizing.

Keep proposal sports-card visuals separate; those are intentionally card-shaped, not selector rows.

Preferred shape:

```jsx
<CompanionPlayerRow
  player={player}
  darkMode={darkMode}
  interactive
  onClick={onSelect}
  metaSegments={[player.position, player.team]}
  gridTemplate="44px minmax(0, 1fr) 44px auto"
  columnGridTemplate="72px 58px 58px"
  columns={[
    <StatusOrContext key="status" />,
    <CompanionPlayerMetric key="season" value={season} />,
    <CompanionPlayerMetric key="avg" value={avg} />,
  ]}
/>
```

Pass `title=""` to suppress the row's default native tooltip when a custom hover card replaces it.

`positionPlacement` is `'column'` (default: the chip takes its own grid slot) or `'identity'` (the chip sits after the name, inside the identity line).

Use explicit `gridTemplate` and `columnGridTemplate` values when a screen has fixed metric columns. Avoid relying on implicit CSS grid placement for logos, statuses, or metrics.

Minimal appearance adds independent stats controls to matchup and roster sections. Matchup Starters also controls masthead projections and season summaries. Bench controls the masthead bench totals. The sections keep primary scores, kickoff and game status, and player actions visible. Roster sections hide positional rank and per-game averages while keeping season points visible.

## Contrast And Badges

Team gradients are not uniform. Text can be readable on the left side of a row and unreadable on the right side, or vice versa.

- Use `CompanionPlayerMetric` for metric values; it reads the row's value-side contrast variables.
- Use `PlayerStatusBadge` for player availability/injury statuses inside shared rows. Pass `detail` from `getPlayerAvailabilityContext()` when the surface has room so Sleeper's useful body-part/note context appears with the designation. Pass `compact` in mobile/limited-width slots so labels come from `src/utils/playerAvailabilityStatus.js` (`Questionable` → `Q`, `Injured Reserve` → `IR`, etc.); compact badges intentionally omit detail. Use `CompanionPlayerStatus` only for generic contextual chips such as `ROSTERED`, `HOT`, or selected-state labels.
- Use `CompanionPlayerLocalContrastText` for custom overlay text such as `ROSTERED`.
- Do not hardcode `var(--color-label)`, semantic red/green/orange, or team accent colors for text that sits on a team gradient unless the component intentionally opts out of local contrast.

The local contrast hook measures the element's actual rendered position in `.companion-player-row`, including viewport/layout changes, and chooses the row's start/mid/end foreground. This is required for desktop and mobile because the same badge can render in different gradient regions.

## Logo And Avatar Slots

Never hide failed image loads with `display: none` inside grid rows. Removing an image removes its grid slot and can collapse the identity column.

`CompanionPlayerRow` preserves:

- Avatar slot with fallback initials when the player headshot fails.
- Team logo slot with a spacer when the logo fails or is absent.

When a section needs aligned team logos, keep logos in the shared row logo slot or in a deliberately reserved column. Conditional labels such as `ROSTERED`, `HOT`, or status badges must not change the logo's horizontal position between rows.

## Desktop And Mobile

Desktop rows should reserve predictable columns for status/logo/metrics so missing data does not reshape the row. Mobile rows should keep the priority order tight: avatar, identity, highest-priority metric/status, and action.

Trade asset rows keep metadata segments readable as whole units. When the available identity space is tight, segments may wrap to another metadata line, but they must not be shrunk into ellipses or clipped; the value and remove controls remain fixed and visible.

For compact phones, it is fine to hide lower-priority logos or columns, but do not hide identity text before removing decorative chrome.

## Known Pitfalls

- Waiver rows with no projection or failed headshots must still preserve avatar, identity, logo, status, and metric columns.
- Rankings `ROSTERED` labels need local contrast and a reserved label slot so team logos align across rostered and unrostered rows.
- Player status badges can sit on any part of a gradient; they must use local contrast.
- Matchup score values and labels should use shared metric colors together, not separate hardcoded colors.
- Shared row CSS lives in `src/index.css`; do not add per-screen duplicate row systems unless the surface is intentionally not a selector/player row.

## Reference screen: Fantasy › Rosters

Rosters is one of the two design-foundation reference screens ([[Design System Quick Ref]] › Design Foundation), approved by the user on 2026-10-29. The player rows are unchanged `CompanionPlayerRow`s. Around them: each position group keeps its full-width position colour bar, with the label in meta text coloured `--color-position-bar-fg`; the column header uses meta text; Players / Draft Picks is a secondary `Tabs` rail instead of a segmented control; the row and its Trade action carry `.gs-focusable` for a visible keyboard focus ring and a pressed state. Player names stay on one line with an ellipsis (`.companion-roster-player-row .companion-player-row__identity-label`); the full name stays in the row's `title` and its accessible name ("Open …"). On phones the metric block is narrowed (`24px 44px 64px`) to give names more room. The team selector rail and team menu are unchanged (they already keep team names on one line).

### Narrow Core names (2026-10-31)

Rosters and Matchups keep their existing row structure and one-line names. Give
identity space before applying ellipsis: compact Rosters use a 28px portrait,
4px grid gaps, and narrower metric tracks; compact Matchups (≤480px) show no
portrait (`showAvatar={false}`): the card is the name, the game line, and once
the player's game has started a stat line in the row's `detail` slot (Figtree
caps, `16/26, 242 YDS, 1 PASS TD, 1 CAR, -1 YDS`; built by `buildCardStatLine()`
in `src/utils/matchupStatChips.js`, segments never split across lines, stopping
at the score column). Paired cards stretch to the same height. On phones the two
cards sit edge to edge (`.matchup-h2h-grid`, 2px seam) and the slot badge is a
26×22 opaque chip centered over the seam, overlapping both cards' inner edges
like Sleeper's; each card pads 16px on the seam side to clear it, and the chip
keeps a 44×44 hit area (`.companion-matchup-slot-badge.is-compact::before`, above
both cards at `z-index: 2`). On phones the stat line is the smallest text on the card (9px
labels, 10px numbers, under an 11px game line and a 10–12px name; desktop
cards use 11px labels and 12px numbers); targets come
from BALLDONTLIE, then Sleeper, for display only. Each card reads its plays from
one per-update grouping by player (`livePlaysByPlayer`), never by scanning the
week's feed per card. `detail` is an optional `CompanionPlayerRow` line under the meta
line; other rows leave it unset. Position and injury
facts use the existing metadata line on compact Matchups, leaving the name line
clear. Keep score sizes and the independent 44px injury hit target intact.
The full name remains in the row title and accessible action name. These
feature-scoped sizes do not change shared Trade, Rankings, or other rows.
