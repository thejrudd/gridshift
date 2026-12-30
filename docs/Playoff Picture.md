# Playoff Picture

Statistics → Standings (division breakdown) and Statistics → Playoff Picture (`/statistics/playoffs`). Current season only. All data comes from the published schedule plus final ESPN scores, so both views work with no provider key. Scores come through the server proxy first; when it fails (for example, ESPN refuses the server's network), the browser asks ESPN's public scoreboard directly (`getStatisticsScoresEspnWeek` in `src/api/statisticsScoresApi.js`).

## Files

| File | Owns |
| --- | --- |
| `src/utils/nflPlayoffPicture.js` | NFL tiebreakers, seeding, Wild Card matchups, hunt list, clinch and elimination marks |
| `src/utils/statisticsStandings.js` | Live Standings records; orders division and conference groups with the engine and adds `seed` and `playoffMark` to rows |
| `src/components/StatisticsPlayoffPicture.jsx` | Playoff Picture view: full bracket (wide), stacked bracket with conference switch (narrow), outside-the-seeds lists, key |
| `src/components/StatisticsStandings.jsx` | Seed pill and mark on the live division breakdown |
| `src/components/statistics/standings/standingsShared.jsx`, `standingsFormat.js` | Shared team identity, mark, seed pill, key, row theming |

## Tiebreakers

Equal winning percentages go through the NFL procedure: division two-club and three-or-more-club formats, wild-card two-club and three-or-more-club formats (wild-card ties first keep only the top club of each division). When a step removes clubs, the procedure restarts at step 1 for the clubs that remain. Net touchdowns are not in the data, so that step is skipped. The coin toss is a stable alphabetical order.

Seeds 1–4 are the division leaders, ordered with the wild-card procedure. Seeds 5–7 are the best three other clubs.

## Marks

`*` clinched top seed and bye, `z` clinched division, `y` clinched wild card (playoff berth, division lost), `x` clinched playoff berth, `e` eliminated. A lock before a seed number means the seed itself is clinched.

Marks are safe: a mark appears only when no remaining result can undo it. A mark can therefore appear later than on other sites, but it is never wrong.

- Division race: when 9 or fewer remaining games involve the division's clubs, every win, loss, and tie outcome is tried. Ties between clubs use the steps that depend only on those clubs' own games (head-to-head, division, common games, conference); when those cannot separate the clubs, every tied club stays possible. Above 9 games, a club clinches when no rival can catch it, and is out when a rival is certain to finish ahead; a single possible tie is decided by the fixed scenario in which it happens.
- Playoff berth: in each division, the clubs that can reach this club's lowest finish contribute at most size − 1 wild cards ahead; fewer than 3 in total clinches immediately. When 3 or more can reach it individually, the engine lets the club lose out, searches the remaining games that decide who finishes ahead or level (accounting for mutual games between rivals), and settles ties with the steps that depend only on those clubs' own games (head-to-head, division, conference, common games). The club clinches only when it makes the playoffs in every branch. When those steps cannot separate the clubs, or the search passes `MAX_ELIMINATION_SEARCH_NODES`, the club stays unmarked.
- Elimination: no division title, and at least 3 non-division-winners are certain to finish ahead. When the club can only finish level with some of them, the engine lets it win out, tries every result that decides who else finishes level, and settles each tie with the steps that depend only on the tied clubs' own games (head-to-head, conference, common games). The club is out only when it misses in all of them. When those steps cannot separate the clubs, or the search passes `MAX_ELIMINATION_SEARCH_NODES`, the club stays unmarked.
- Top seed: division clinched and no club from another division can catch it (or the only club that can tie it loses the tiebreak).
- Seed lock (`lockedSeed`): a division winner's seed locks when, in every other division, each club that can still win it is certain to finish ahead or certain to finish behind. A wild card's seed locks when the clubs ahead are certain wild cards certain to finish ahead, and every other club that could be a wild card is certain to finish behind. Equal records never lock a seed. A Wild Card game is `set` when both seeds are locked.
- After the last game, marks and seeds come from the final seeds.
- No marks when the schedule is incomplete (every club needs the same game count).

`tests/unit/nflPlayoffPicture.test.mjs` finishes seasons many ways from many mid-season states and checks that every mark holds. It also steers seasons into last-wild-card ties and worst-case clinch scenarios, and compares marks through Week 15 and Week 16 (Christmas Day) of 2026 with the official ones (`tests/fixtures/nflResults2026Week15.json`).

## Display rules

- The division breakdown shows seeds and marks only after the first club clinches or is eliminated. The key under the table lists only the marks in use. The key is the touch answer for the mark's hover title.
- The Playoff Picture shows a centered message until Week 1 has a final score. When a Week 1 game should be final by now but no result loaded, the message says results are loading, then, after 10 seconds without results, that they are not available.
- Layout: when the page is at least 1000px wide, a two-sided bracket (AFC flows right, NFC flows left, Super Bowl in the middle), then the key, then both conferences' outside-the-seeds lists. Below that width: an AFC/NFC switch, then one conference's rounds stacked, its outside-the-seeds list, the Super Bowl, and the key. Width comes from the page container, not the viewport, because the sidebar takes room on desktop.
- A banner says the bracket is projected and final after Week 18; after the last game it says the seeds are final. Each conference shows "N of 7 seeds locked"; each Wild Card game carries a Projected or Set tag.
- Outside the seeds: "On the bubble" (within `BUBBLE_GAMES_BACK`, 1 game, of the 7 seed), "In the hunt" (the rest not eliminated), and "Eliminated" chips. GB is games behind the 7 seed. The key lists GB whenever a bubble or hunt list shows, because the column heading's hover title does not work on touch.
- The key lists the lock, the marks in use, and the Set tag. It is the touch answer for hover titles.
- Cards and hunt rows are buttons that open the team's schedule.
- Design mockups: the GridShift playoff bracket design canvas (options A desktop and C mobile were chosen).
