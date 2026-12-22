# League Playoffs

League → Standings shows the current season's playoff picture below the standings table until the playoffs begin, then above it. Current season only, Sleeper leagues only. Seeds, marks, and brackets come from Sleeper; NFL finals come from the keyless NFL scoreboard, so the feature works with no provider key. If the scoreboard is unreachable, rounds fill when Sleeper records them.

## Files

| File | Owns |
| --- | --- |
| `src/utils/fantasyPlayoffFormat.js` | Sleeper playoff settings: bracket size, byes, weeks per round, re-seed, lower-bracket type |
| `src/utils/fantasyPlayoffSeeds.js` | Seed order (win percentage, points for, name) and division-winner seeding. Shared with finished-season standings |
| `src/utils/fantasyPlayoffPicture.js` | Remaining schedule, safe seed ranges and marks, projected bracket, phase, live clean-up of Sleeper bracket rows, and `fillDecidedBracketRounds` |
| `src/hooks/useFantasyPlayoffPicture.js` | Current-season snapshot load and cache, five-minute refresh, model cache per snapshot, week, and final NFL weeks |
| `src/components/companion/CompanionStandings.jsx` | Marks, seed locks, and the GB column in the standings table |
| `src/components/companion/LeaguePlayoffPicture.jsx` | Race banner, brackets, key, and polling of open playoff weeks |
| `src/components/companion/LeagueBracket.jsx`, `src/utils/leagueBracketFormat.js` | Shared bracket grid, cards, connectors, marks, seed locks, and status tags. Finished seasons use the same bracket |
| `src/utils/fantasyPlayoffMatchups.js` | Fantasy Matchups pairing in playoff weeks (see below) |
| `tests/unit/fantasyPlayoffPicture.test.mjs`, `tests/e2e/league-playoffs.spec.js`, `tests/fixtures/playoffFixtures.js` | Safety, format, fill, and view coverage |

## Seeding

Sleeper seeds by win percentage, then points for. When every roster has a division and there are at least two divisions, each division winner takes one of the top seeds, in the same order, and every other team follows. A league with `settings.divisions` but rosters without a division seeds by record alone. This was checked against completed Sleeper leagues: a 10-4 second-place team seeds below a 10-4 division winner with fewer points, and the division winners hold the byes. Wins include league-median results.

## Sleeper playoff settings

`src/utils/fantasyPlayoffFormat.js` reads every option Sleeper offers. Each was checked against completed Sleeper leagues: every recorded winner and every first-round pairing matched.

| Setting | Field | Handling |
| --- | --- | --- |
| Playoffs start week (11–17) | `playoff_week_start` | The regular season is every week before it. `0` or missing means the league has no playoffs: no playoff picture shows |
| Playoff teams (4–8) | `playoff_teams` | Bracket size is the next power of two; the top seeds take the byes (5 teams: 3 byes, 4v5; 6: 2 byes; 7: 1 bye). Standard pairing 1vN, 2v(N-1) |
| Rounds per week | `playoff_round_type` | 0 one week per round, 1 two-week championship, 2 two weeks per round. A two-week round is decided on the total of both weeks, its label says "Weeks 15–16", and it stays open through its second week. The bracket meta names the two-week formats |
| Seeding rules | `playoff_seed_type` | 0 fixed paths. 1 re-seed: the projected bracket places only the bye teams in round 2 and marks the other slots "Re-seeded", with no feeder lines. Sleeper's own re-seed bracket has no links between rounds, so the title path is rebuilt from the teams still alive, and round-2 teams that skipped round 1 show as byes |
| Lower bracket type | `playoff_type` | 0 Toilet Bowl, 1 consolation. Named in the projected bracket's meta; drawn from Sleeper's `losers_bracket` once published |

## Marks

`*` clinched first-round bye, `z` clinched division, `x` clinched playoff spot, `e` eliminated. Marks show beside the team name in the standings table and the bracket. A lock beside a seed number means the seed cannot change. A first-round game is Set when both seeds are locked, otherwise Projected.

Marks are safe: a mark appears only when no remaining result can undo it.

- Points for cannot be known in advance, so an equal record always counts against a team for a clinch and never for an elimination.
- Each team's final win total is a range. Up to 9 head-to-head games (bubble games first) are tried in every win, loss, and tie outcome. Other remaining games, league-median results, and any week Sleeper did not return are free: either result for either team. A free result can only delay a mark.
- In each scenario a team's best seed puts it at the top of its range and every rival at the bottom; its worst seed does the reverse. Seeds rise or fall with each team's wins, so these extremes are the real limits.
- No marks when teams would finish with different game counts.
- After the last regular-season week, seeds come from the final standings and every seed is locked.

`tests/unit/fantasyPlayoffPicture.test.mjs` finishes seasons many ways from many mid-season states (with and without divisions and median games) and checks that every mark and lock holds. The same check passed on real completed Sleeper leagues rewound week by week.

## Phases

- `race`: the regular season is in progress. "Projected" banner with the seeds-locked count, the projected bracket, and a GB column (games behind the last seed) in the standings table.
- `seeded`: the regular season is over and Sleeper has not published the bracket. Playoff bracket with every seed locked and every first-round game Set.
- `bracket`: Sleeper's `winners_bracket` has teams. The championship bracket and, when present, the lower bracket (Toilet Bowl or consolation). A round's scores only come from its own playoff weeks.

## Filling each round

Each round fills as soon as it is decided (`fillDecidedBracketRounds`):

- A round is decided when Sleeper has scored its last week, or when every NFL game of each of its weeks is final on the NFL scoreboard.
- A decided game with no Sleeper winner takes its winner from the round's final scores. In a Toilet Bowl, Sleeper's winner is the lower score (checked against completed leagues); in the championship and consolation brackets it is the higher score. A tie waits for Sleeper.
- Live scores come from each team's own weekly row. Sleeper's weekly pairings can differ from the bracket while a playoff week is open.
- A team moves into its next slot as soon as its own game has a winner. It does not wait for the rest of the round.
- In a re-seed league, a round fills once the round before it is decided: the best remaining seed meets the worst, and so on. The third-place game takes the two semifinal losers.
- The losers of a round fill its unlinked placement games, best seed against worst. With an odd number of losers, the best seed sits out that round and waits in the next placement game, even when Sleeper's link names another team. Checked against completed Sleeper leagues.
- A lower bracket re-seeds the same way. Its title games are the ones that feed its final, plus every first-round game.
- After Sleeper scores a week, the page reloads that week and the brackets every five minutes until Sleeper records every result. A stat correction can change a filled winner until then; Sleeper's recorded winner always wins.
- While a playoff week is open, its Sleeper scores and its NFL scoreboard refresh every 60 seconds while the page is visible. A game shows Live only while an NFL game is in progress (halftime included) for a player on either roster, bench included.

## Display rules

- The standings table covers the regular season only. Playoff weeks never change its records, points, or seeds.
- Once the regular season is final or the first playoff week starts, the brackets lead the page and the table moves to a Regular season section at the bottom, with both legends below it. Finished seasons with a championship bracket use the same order.
- Nothing playoff-related shows until a team has a mark, the seeds are final, or the bracket is published. Before that, Standings looks the same as before.
- The key lists only the marks in use, plus the lock, Set, Live, and GB when shown. It is the touch answer for hover titles.
- Bracket team rows are buttons: before the playoffs they open the roster, during the playoffs they open the matchup.
- Finished seasons keep their final bracket and placements on the same page.
- Every game that Sleeper lists shows once. The championship bracket shows its title path and third place in the main tree, and its other games (5th and 7th place, and the games that feed them) in a Placement games lane below it.
- Lower brackets narrow to their final. The games that lead to the final form the main tree; every other game shows in the Placement games lane below it.
- Lower-bracket placement games show league places, not Sleeper's numbers inside that bracket. A Toilet Bowl counts up from last place; a consolation game numbered `p` decides place `playoff_teams + p`.
- If the playoff data cannot load, the standings still show and a compact note offers Try again.

## Fantasy Matchups in playoff weeks

Sleeper's weekly matchup rows keep schedule-style `matchup_id` values in playoff weeks that do not follow the bracket. `loadMatchups` in `SleeperContext.jsx` re-pairs the selected league's playoff weeks with `alignPlayoffMatchupRows`, so Matchups, the live layer, the game-week export, and search agree with the bracket.

- A bracket game of the week's round with both teams set shares one id: the winners game `m`, or `100 + m` for a lower-bracket game. Two-week rounds keep the pairing for both weeks.
- Other rows get no id. While the round still has an open slot, a bracket team is marked `playoffOpponentPending` and Matchups shows that the opponent is not available yet. Otherwise the team has a bye or is out.
- Before the bracket is published, rows stay as Sleeper sends them. If the bracket cannot load in a playoff week, `loadMatchups` fails, and callers keep their last rows.
- Coverage: `tests/unit/fantasyPlayoffMatchups.test.mjs`.
