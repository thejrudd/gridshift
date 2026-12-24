# Play Types

What teams and players do by kind of play, what each defense allows, and the adjusted ratings.

## Files

| File | Owns |
|---|---|
| `src/utils/playTypes/playTypeModel.js` | Classifies a play, counts play mix, solves adjusted ratings, builds the season payload |
| `src/utils/playTypes/playProfile.js` | One player against one opponent in the league's scoring, adjusted ranks, usage facts, play mix rows |
| `src/utils/playTypes/receiverRole.js` | Slot or outside receiver, and points allowed to each role |
| `server/playInsightsService.js` | Season build from the archive, snapshot, and coverage rule |
| `src/hooks/usePlayInsights.js`, `src/api/playInsightsApi.js` | Browser loading and cache |
| `src/components/companion/drilldown/PlayProfile.jsx` | Drilldown section |
| `src/components/statistics/plays/` | `PlayMix.jsx` and `AdjustedDefense.jsx` |

## Where it shows

- **Play profile** — player drilldown, before kickoff, QB, RB, WR, and TE.
- **Slot and Outside** — Heatmap filter, only when WR is selected (`role` in the URL).
- **Adjusted rating** — Heatmap future-opponent dialog, the Play profile facts, and the full table on the team page League tab.
- **Play mix** — team page Season tab and quarterback Passing tab (season against the NFL), and Statistics Scores Team Stats (the two teams in one game).

## What the plays say

Types come from the play text: short or deep pass, middle or outside, sack, scramble, inside run (up the middle or guard), and edge run (tackle or end). Looks come from the same text: shotgun, under center, no huddle. "Sacked or hit" is a sack or a bracketed hit credit. Sacks and scrambles count as pass plays.

The feed has no man or zone coverage, blitz, play action, RPO, option, or blocking-scheme label. Do not infer them, and do not add an outside provider for them.

The feed lists a turnover under the team that gained the ball. Pass the row to `resolveOffenseDefenseTeams` as `{ raw }`, or the interception counts against the wrong team.

Kicks, kneels, spikes, two-point tries, and No Play rows are left out. Replay reversals use the corrected text.

## Data

**`GET /api/statistics/teams/plays?season`** (on the team season router, so Vite and nginx already proxy it):

- Reads only games already in the finished-games archive. It never requests plays from the provider. The season sync worker fills the archive and rebuilds this payload when a new final is archived.
- Available when at least 32 games and 90% of the finished games are archived. Otherwise it returns `{ available: false }` with status 200, and every surface leaves its part out.
- While newly ended games are still being archived, the last complete build stands in.
- A complete build is stored as a `play-insights` snapshot, versioned by the model version and every final score. Raise `MODEL_VERSION` when the payload or the method changes.
- Cells carry summed stats in the scoring engine's weekly keys, never points, so each league scores them itself.

## Adjusted ratings

1. Each play gets a value: 1 for a success (45% of the needed yards on first down, 60% on second, all on third and fourth), 0.5 when it gains 70% of that, 1 more at 10, 20, and 40 yards and for a touchdown, 1 less for a loss of 3 or more, and −4 for a turnover.
2. The league average for the same pass or run, down, distance, and field position is subtracted.
3. Offense and defense ratings are solved together so each is corrected for the opponents faced. 100 average plays are mixed in.
4. The result is a percent of the average play's value. Negative is a better defense.

It is GridShift's own rating. Call it **Adjusted defense**. Do not name it after another publisher's metric or copy that publisher's numbers.

On 2026 Weeks 1–15 it correlated 0.88 (defense) and 0.96 (offense) with expected points added. It predicted later points allowed to RBs and WRs better than the points-allowed rank (0.38 against 0.27, and 0.35 against 0.26), to QBs slightly worse (0.33 against 0.38), and to TEs not at all. Show it beside the points-allowed ranks, never in place of them.

## Expected points

The average stat line for the same kind of chance: position, field zone, and pass depth for a target; position and field zone for a carry. Expected stats are summed per player and scored with the league's rules. Quarterbacks have no expected value.

## Limits

- Bonuses for yards in one game (100 rushing yards) cannot be split by play type and are not included.
- Sleeper gives only today's receiver role, so past games count under it. Receivers with no depth chart spot have no role.
- Most splits by play type repeat weakly from month to month. They show as plain numbers, with no good or bad matchup color.
- Sleeper's weekly stats include `TEAM_*` total rows. Leave them out of team sums.

## Without play data

The Heatmap roles, the points allowed to each role, snap share, target share, and red zone chances use Sleeper data and stay. The play-type rows, play mix, expected points, and adjusted ratings are hidden.

## Validation

`tests/unit/playInsights.test.mjs`, and the Play profile cases in `tests/drilldown/player-drilldown.spec.js`.
