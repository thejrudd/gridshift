# Playoff Leagues

Sleeper Playoff Leagues run through the NFL playoffs. There are two modes: **Playoff Points** (total points) and **Playoff Chopped** (the lowest teams leave after each round). They have no head-to-head games, trades, or league history.

## Status

Built: add a league by ID, My Team, live Scores, the Chopped cut line, Rankings, and Draft. Not proven with a live league yet: Sleeper's matchup rows during playoff games, and its `eliminated` mark in Playoff Chopped. Each has a fallback below. Plan: `plans/007-v9.9-playoff-leagues.md`.

Playoff Leagues are in **Beta**. The shared `StatusBadge` shows it on the switcher heading and in the header of every view.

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
| `src/utils/playoffLeague/playoffLeagueScores.js` | Round scores, totals, the cut table and line, chopped teams, player game states (pure) |
| `src/utils/playoffLeague/playoffRoundGames.js` | NFL games for one round, and the current round |
| `src/hooks/usePlayoffScores.js` | Loads rounds and refreshes scores |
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

## Scores

- Rounds count 1–4. `nflPostseason.js` finds ESPN's Super Bowl week, which is 4 or 5. Never use a fixed number.
- **Points source:** Sleeper's matchup row for the round. If a started round has no row, or every row is zero while the raw stats show points, starter points come from `/stats/nfl/post` with the league's scoring. These scores show "Estimated".
- **Game source:** GridShift's `/api/statistics/scores/live-week` with `phase=postseason`, the same source as Statistics Scores: BALLDONTLIE when the server has a key, else ESPN from the browser, else ESPN from the server. Sleeper's playoff schedule is last. ESPN refuses some servers and some browsers, so do not depend on it alone. BALLDONTLIE games have no calendar, so the current round comes from the dates in Sleeper's playoff schedule. A server without playoff rounds answers with `phase: regular`, and that answer is rejected.
- **Refresh:** 30 seconds while a game is live, 5 minutes at most otherwise. A finished earlier round loads once. A failed refresh keeps the last scores and says that updates are delayed.
- An unknown score shows a dash, never zero. A small real margin shows two decimals, never 0.0.
- The round is not in the URL. A reload opens the current round.

### Cut line

- `CUTS_BY_SIZE` holds Sleeper's cuts for 5 to 12 teams. Any other size, or an open spot without a score, has no line.
- The line is the score of the last safe team. Teams with the same score on both sides of the line show "Tied at the cut".
- During a round, teams below the line are "in danger". After the last game they are "pending". Only `roster.settings.eliminated` makes a team "Chopped".
- If Sleeper has no mark for an earlier round, a finished round with official scores and no tie gives the result, marked "pending Sleeper". If that is not clear, later rounds show no line. Never guess.
- My Team opens a chopped team on its last round, with its last lineup.

## Player rows

Every player uses `CompanionPlayerRow` through `PlayoffPlayerRow`: photo, NFL team gradient, and team logo. A team defense uses its logo as the photo. Gold marks only the user's own team or pick. Rosters in Scores mount when opened, so photos load only then. Open teams stay open through a refresh.

## Rankings

- Regular season weeks 1–18 of the league's own season, scored with this league's `scoring_settings` through `createPointsCalculator`, with position.
- Before the regular season ends, mathematically eliminated NFL teams are left out. After it ends, only the 14 playoff teams stay. With no safe result, every team shows. Source: `buildPlayoffPicture` ([[Playoff Picture]]).
- Rank is set before any filter.

## Tests

`tests/unit/playoffLeague.test.mjs`, `tests/unit/playoffLeagueScores.test.mjs`, and `tests/e2e/playoff-league.spec.js`. Fixtures use made-up leagues and people only.
