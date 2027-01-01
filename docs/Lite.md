# GridShift Lite

Open `/lite/` directly. The standalone client in `public/lite/` uses system fonts. It requests the current scoreboard once and fetches new data when the user selects Refresh. It does not register a service worker or poll for data. The main worker excludes this path from navigation fallback and precaching.

`GET /api/lite/scores` reads the current keyless scoreboard through `server/liteScoresHandlers.js`. The response includes the provider fetch time. If that request fails, the client reads ESPN's scoreboard itself (`public/lite/espn.js`) and maps it to the same response shape. `GET /api/lite/leagues/:id?view=rosters` accepts a numeric Sleeper league ID. The other views are `matchups` and `standings`. Lite can read the selection from `sleeper_state_v1`. A visitor can also enter an ID. All views are read-only. The server caches the player directory for roster lookups. Matchups and standings skip it.

Deploy the sidecar and nginx configuration with the client. Test the direct link with an updated worker and check that Refresh sends one request to the selected endpoint, plus one to ESPN when the scores endpoint fails. Run the Lite unit tests and `tests/e2e/lite.spec.js` for fixture coverage.
