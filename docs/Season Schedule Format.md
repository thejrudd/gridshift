# Season Schedule Format

`public/season-schedule.json` feeds the week-by-week Predictions schedule UI. Keep it valid JSON and sparse-friendly: empty weeks are allowed and should be represented as empty arrays.

## Top-Level Shape

```json
{
  "season": 2026,
  "weeks": {
    "1": [],
    "2": []
  }
}
```

- `season`: NFL season year as a number.
- `weeks`: object keyed by week number strings from `"1"` through `"18"`.
- Each week value is an array of game objects. Use `[]` until that week's real schedule is known.

## Game Shape

```json
{
  "id": "2026-W01-DAL-PHI",
  "week": 1,
  "awayTeam": "DAL",
  "homeTeam": "PHI",
  "kickoff": "2026-09-10T00:20:00Z",
  "network": "NBC",
  "broadcasts": [
    {
      "name": "NBC",
      "logo": "https://a.espncdn.com/.../default.png",
      "darkLogo": "https://a.espncdn.com/.../default-dark.png"
    }
  ],
  "location": "Lincoln Financial Field"
}
```

Required when adding real games:

- `awayTeam`: uppercase GridShift/NFL team id.
- `homeTeam`: uppercase GridShift/NFL team id.

Optional:

- `id`: stable id. If omitted, the app derives one from season, week, away, home, and index.
- `week`: useful for readability; the week key still controls placement.
- `kickoff`: ISO timestamp when known, preferably UTC.
- `network`, `broadcasts`, `location`, `neutralSite`, `status`: display metadata for schedule UI.
- `broadcasts`: optional array of broadcaster display objects. `name` is required per object; `logo` and `darkLogo` are optional image URLs. Keep `network` as a text fallback.

## Population Rules

- Keep all 18 week keys present, even if some are empty.
- Do not invent kickoff times. Leave `kickoff` out if unknown.
- Use team ids already used by GridShift, such as `BUF`, `KC`, `LAR`, `WSH`.
- One NFL game appears once, under its actual week, with one `awayTeam` and one `homeTeam`.
- Avoid comments and trailing commas; this file must remain strict JSON.

## Published Schedule

The API sidecar seeds its regular-season schedule from `public/season-schedule.json`.
It checks the ESPN scoreboard at startup and every 15 minutes, including recent
games, upcoming slates in the two-week flex window, and undated slates such as
Week 18 as they approach. The timer runs without visitors. The API persists
validated kickoff and broadcast changes in `nfl-schedule-<season>.json` under
`GRIDSHIFT_SCHEDULE_DATA_DIR` and serves the last saved snapshot during upstream
outages. It matches the ESPN event ID and ordered teams, with a same-week
away-at-home fallback. Missing kickoff or broadcast details keep the previously
published values. Game IDs, weeks, matchups, and order stay stable for synced
predictions.

### When ESPN refuses the server

ESPN can answer the scoreboard request with HTTP 403 for the server's network
while it still answers other networks. The times then come from these sources,
none of which needs a provider key:

1. **Scoreboard** (`site.api.espn.com`): one request per week, every 15 minutes.
   No server code asks it for a scoreboard for 15 minutes after a 403, or for
   1 minute after a 429.
2. **Core API** (`sports.core.api.espn.com`, `server/espnCoreSchedule.js`): used
   for a week whose scoreboard request failed. It asks for each game that has not
   started or that started in the last three days, at most once an hour after that game answers, through the spaced
   upstream client, which also stops after a refusal.
3. **The browser** (`src/utils/scheduleBrowserBackup.js`): used when the API sends
   `X-GridShift-Schedule-State: stale` (no confirmed check since the
   start, or for two hours) or
   when no API answers. A device asks ESPN for the recent and upcoming weeks at
   most once every 30 minutes and applies the times to its own copy only.

Browsers never send times to the server. The server could not tell a real report
from a false one, and a false one would reach every user.

Browsers check `/api/statistics/scores/season-schedule` on load, every minute
while visible and online, and when resuming. The API answers unchanged checks
with HTTP 304. One client snapshot feeds Statistics, Predictions, Fantasy
Matchups, War Room, and search. The bundle remains the initial fallback when
the API is unavailable. The Fantasy Live and Statistics Scores API game lists
use the same published kickoff for matching regular-season games.

## Live Result Hydration

Client-side result polling starts with a week's first kickoff. It applies
scores, game status, and completion separately from the published schedule.
Finished weeks are cached once all games are final. Fantasy Live still receives
provider game IDs, statuses, clocks, scores, stats, and plays.
