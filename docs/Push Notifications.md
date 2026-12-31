# Push Notifications

Back: [[Home]] · Plan: `plans/005-v9.8-push-notifications.md`

Web Push alerts for NFL games and Sleeper fantasy matchups. A server-side watcher reads the same live data that Scores and Fantasy Live read, builds alerts, and sends them through the browser's push service. Alerts reach users 30–90 seconds after a play. That delay is accepted: users follow games in GridShift, not on TV.

## Availability

Push is a hosted-app feature. The server offers it only when all of these are true:

- `GRIDSHIFT_PUSH_VAPID_PUBLIC_KEY` and `GRIDSHIFT_PUSH_VAPID_PRIVATE_KEY` are set, and `GRIDSHIFT_PUSH_ENABLED` is not `false`.
- The push store (`push.sqlite`) opens.
- The BALLDONTLIE gateway supports the `plays` and `games` capabilities (goat or trial tier).

`getPushAvailability` in `server/pushConfig.js` decides this. `GET /api/push/status` reports `{ ready, publicKey }`. When `ready` is false, the client hides every push surface: the Notifications menu row, the modal, and the game follow bell. There is no Sleeper-only path, and no unavailable message. This is the "hide the feature entirely" option in the BDL rule.

Browser support:

| Platform | Result |
| --- | --- |
| Android Chrome, desktop Chrome, Edge, Firefox, Safari 16+ on macOS | Supported in a tab or as an installed app |
| iPhone and iPad (iOS 16.4+) | Only as an installed Home Screen app. A Safari tab shows "Add GridShift to your Home Screen" |
| Browsers without `PushManager` | Unsupported message |

Live Activities and Home Screen widgets are not possible from a PWA.

## Alert types

The catalog is `PUSH_TYPES` in `src/utils/pushPreferences.js`. The client modal and the server share it.

| Type | Default | Fires when |
| --- | --- | --- |
| `nfl.score` | on | Any score in a followed game. An extra point alone is not an alert |
| `nfl.turnover` | on | Interception, lost fumble, turnover on downs |
| `nfl.bigPlay` | on | See big plays below |
| `nfl.quarter` | on | Each quarter end and halftime. Not subject to the daily cap |
| `nfl.final` | on | Final score. Held during quiet hours, not dropped |
| `nfl.kickoff` | off | Kickoff |
| `fantasy.starterScore` | on | One of your starters scores |
| `fantasy.starterTurnover` | on | One of your starters turns the ball over |
| `fantasy.starterBigPlay` | on | Big play by your starter, or a play worth 6+ fantasy points |
| `fantasy.windowUpdate` | on | Matchup status at the end of each game window |
| `fantasy.starterOut` | on | A starter is ruled out before kickoff |
| `fantasy.matchupFinal` | on | Matchup result when no starters remain. Held during quiet hours |
| `fantasy.opponent` | off | Plays by your opponent's starters |

Big plays (`BIG_PLAY_RULES` in `server/pushEvents.js`): 25+ yards from scrimmage, 40+ yard return, 50+ yard made field goal, blocked kick or punt, sack on 3rd or 4th down.

Followed games: a user follows teams (the stored favorite team is preselected) and single games. A single-game follow expires 8 hours after kickoff. Quarter alerts go only to followers. Fantasy alerts never fire at quarter ends.

NFL playoffs: when Sleeper's `season_type` is `post`, only NFL alerts go out. The watcher reads no leagues, drops the leagues it still holds, and sends no fantasy alert of any type, because a restarted week number would load September lineups. It reads games by date (yesterday, today, and tomorrow in UTC), not by week: Sleeper numbers the playoffs 1–4, the provider's Super Bowl week can differ (it was 5 in the 2025 season), and a playoff week number also matches that regular-season week. In the offseason (`off`) and preseason (`pre`) the watcher reads and sends nothing.

Game windows: games whose kickoffs are within 60 minutes form one window (`groupGameWindows`, `GAME_WINDOW_GAP_MS`). A standalone broadcast (TNF, SNF, MNF, holiday games) is its own window. When every game in a window is final, the watcher waits `WINDOW_SETTLE_MS` (3 minutes) for Sleeper to settle points, then sends one update per matchup with Sleeper's official points.

## Architecture

```
BALLDONTLIE gateway ──> createLiveDataReader (server/liveHandlers.js) <── Scores, Fantasy Live routes
                                │
Sleeper API ──> pushSleeper ──> pushWatcher ──> pushEvents (pure) ──> pushDispatcher ──> web-push
                                │                                          │
                                └──────────── pushStore (push.sqlite) ─────┘
```

| File | Owns |
| --- | --- |
| `src/utils/pushPreferences.js` | Type catalog, limits, preference normalization, quiet-hour and follow checks |
| `server/pushConfig.js` | Env parsing and availability |
| `server/pushStore.js` | SQLite: subscriptions (hashed device secret, cap counters), sent-event dedupe, watcher state, pruning |
| `server/pushHandlers.js` | `/api/push` routes, auth, endpoint allowlist, rate limit |
| `server/pushDispatcher.js` | Batching, grouping by tag, quiet hours, daily cap, delivery, dead-subscription cleanup |
| `server/pushEvents.js` | Pure event detection and alert copy |
| `server/pushSleeper.js` | Cached Sleeper reads for the watcher |
| `server/pushWatcher.js` | The tick loop: games, plays, fantasy credit, windows, starter-out checks |
| `nginx.conf`, `vite.config.js` | `/api/push/` proxy to the API server (never the app shell, never cached), and the `push-sw.js` import |
| `public/push-sw.js` | Service worker push, click, close, and subscription-change handlers. Loaded through `workbox.importScripts` in `vite.config.js` |
| `src/api/pushApi.js`, `src/hooks/usePushNotifications.js` | Client API and the push state machine (`PUSH_PHASE`) |
| `src/components/NotificationsModal.jsx`, `src/components/notifications.css` | Settings UI |
| `src/components/PushContextSync.jsx` | Feeds the Sleeper user, saved leagues, and favorite team to the hook |
| `src/components/statistics/scores/GameFollowBell.jsx` | Follow bell in the box score header |

### API

All responses are `no-store`. Requests are limited to 30 per minute per IP.

| Route | Purpose |
| --- | --- |
| `GET /api/push/status` | `{ ok, ready, publicKey }` |
| `POST /api/push/subscriptions` | Register a browser subscription. Returns a credential `id.secret` |
| `GET/PUT/DELETE /api/push/subscriptions/me` | Read, update, or remove preferences. `Authorization: Bearer id.secret` |
| `POST /api/push/subscriptions/me/test` | Send a test alert |

Security rules:

- The server stores only a sha256 hash of the device secret. Registering the same endpoint again rotates the secret.
- Endpoints must be https and on a known push-service host (`isAllowedPushEndpoint`). This blocks server-side request forgery.
- The VAPID private key never leaves the server.
- The service worker opens only same-origin URLs from a notification.

### Watcher budget

The watcher uses the shared live data reader, so its reads hit the same cache keys as Scores and Fantasy Live. When viewers already read a game, the watcher adds no provider calls. When nobody views a game, the watcher's reads warm the cache for the next viewer. It does not lower provider cost below what viewers alone cause.

- No enabled subscriptions: the watcher stays idle and reads nothing.
- Games poll only when a game is live or within 30 minutes of kickoff, or every 10 minutes otherwise.
- The watcher yields when `remainingRequests` is below `GRIDSHIFT_PUSH_MIN_REMAINING_RPM`.
- Fantasy points come from Sleeper matchups (1-minute maximum age at a window end), not from provider player stats.
- Sleeper players load at most once a day, trimmed to the fields the watcher needs.

### Noise control

- Batch window `GRIDSHIFT_PUSH_BATCH_WINDOW_MS` (45 s). Alerts for one game or one matchup share a tag and merge into one notification of at most 4 lines plus "+N earlier". The new notification replaces the old one.
- A fantasy line for a play the user also gets as an NFL alert merges into the NFL notification.
- Daily cap `GRIDSHIFT_PUSH_DAILY_CAP` (80) per device in the user's time zone. Quarter, final, window, starter-out, and matchup-result alerts are exempt. One "Daily alert limit reached" notice is sent.
- Quiet hours drop live alerts and hold finals and matchup results until quiet hours end.
- `sent_events` dedupes every event per device for 14 days.
- TTL is 15 minutes for live alerts and 12 hours for summaries. A 404 or 410 from the push service removes the subscription.

## Known limits

- The bell is in the box score header only, not on the Scores game card. The card is a button, and an overlay there is risky.
- Disconnecting Sleeper keeps NFL alerts and drops fantasy alerts.
- Sleeper's playoff-time `/state/nfl` values and the provider's `dates[]` games filter and postseason plays (`season_type=3`) are not verified against a live postseason.
- An NFL alert links with `phase=regular`, and a playoff alert names its round (`week=wc|div|conf|sb`), because its week number is also a regular-season week (`gameUrl()`).
- One sidecar replica only. The watcher and store are single-process.

## Tests

- `tests/unit/pushEvents.test.mjs`: event detection and copy.
- `tests/unit/pushDelivery.test.mjs`: store, dispatcher, handlers, endpoint allowlist.
- `tests/unit/pushWatcher.test.mjs`: idle, headroom yield, NFL and fantasy alerts, window results, cache-key sharing, and the NFL playoffs (NFL alerts only, no league reads, games by date).
- `tests/e2e/push-notifications.spec.js`: hidden when the server does not offer push (no-key coverage), turning alerts on, and the iPhone Safari install message.

Real delivery on Android, desktop, and an installed iPhone is a manual check.
