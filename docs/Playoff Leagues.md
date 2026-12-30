# Playoff Leagues

Sleeper Playoff Leagues run through the NFL playoffs. There are two modes: **Playoff Points** (total points) and **Playoff Chopped** (the lowest teams leave after each round). They have no head-to-head games, trades, or league history.

## Status

Built: add a league by ID, My Team, team rosters in Scores, Rankings, and Draft. Not built yet: live round scores, the score bars, the cut line, and the round selector. Plan: `plans/007-v9.9-playoff-leagues.md`.

## Sleeper facts

- `season_type` is `post`. `settings.playoff_format` is `1` for Points and `2` for Chopped. `settings.type` is `0` for both, so do not use it.
- No Sleeper league list returns these leagues. The user adds one by league ID or league link.
- All reads are public Sleeper requests from the browser. No key is needed.
- Before the draft, rosters are empty, unfilled starters are `"0"`, and `draft_order` can be `null`.

## Files

| File | Owns |
| --- | --- |
| `src/utils/playoffLeague/playoffLeagueFormat.js` | Input rules and error copy, mode detection, roster slots |
| `src/utils/playoffLeague/playoffLeagueModel.js` | Teams, lineups, draft order and rounds, playoff field, rankings (pure) |
| `src/utils/playoffLeague/savedPlayoffLeagues.js` | Saved leagues and the open league, key `gridshift:playoffLeagues:v1` |
| `src/hooks/usePlayoffLeague.js` | Loading and refresh: 10 s during a draft, 60 s before it, 5 min after it |
| `src/components/companion/playoffLeague/` | The views and the league switcher section |
| `src/App.jsx` | The view tabs, hidden main tabs, and entering or leaving the mode |

## Rules

- A Playoff League never becomes the selected league in `SleeperContext`. The regular league stays as it was.
- The saved list has its own storage key, because a Sleeper disconnect clears `sleeper_state_v1`.
- Route: `/fantasy/playoff-league?league=<id>&view=team|scores|rankings|draft`. An invalid ID goes to Matchups. A link works without a connected account.
- While a Playoff League is open, only Fantasy and Statistics show. Statistics keeps the league open; another section closes it. The site root reopens it.
- My Team opens first. With no connected account or no team in the league, My Team is hidden and Scores opens first.
- Never repair a wrong-length ID. A guess can open another person's league.
- An unknown `playoff_format` shows the league as "Playoff League", with no mode rules.
- A failed refresh keeps the last good data.

## Player rows

Every player uses `CompanionPlayerRow` through `PlayoffPlayerRow`: photo, NFL team gradient, and team logo. A team defense uses its logo as the photo. Gold marks only the user's own team or pick. Rosters in Scores mount when opened, so photos load only then.

## Rankings

- Regular season weeks 1–18 of the league's own season, scored with this league's `scoring_settings` through `createPointsCalculator`, with position.
- Before the regular season ends, mathematically eliminated NFL teams are left out. After it ends, only the 14 playoff teams stay. With no safe result, every team shows. Source: `buildPlayoffPicture` ([[Playoff Picture]]).
- Rank is set before any filter.

## Tests

`tests/unit/playoffLeague.test.mjs` and `tests/e2e/playoff-league.spec.js`. Fixtures use made-up leagues and people only.
