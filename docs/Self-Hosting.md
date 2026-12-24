# Self-hosting GridShift

This guide supplements the [README](../README.md). GridShift needs an internet connection for connected data. Paid data credentials are optional and must remain on the server.

## Docker Compose

The included `docker-compose.yml` describes a deployment behind a Cloudflare tunnel, not a ready-made local port 80 setup. It requires `GRIDSHIFT_SESSION_SECRET`, `GRIDSHIFT_LIVE_COOKIE_SECRET`, and `CLOUDFLARE_TUNNEL_TOKEN` in the Compose environment. Review the file and `.env.example`, provide your own secrets and tunnel configuration, and then run `docker compose up -d --build`. The Compose file does not publish a host port; a direct-access deployment needs an appropriate port mapping and reverse-proxy configuration. Do not commit secrets.

### NFL schedule storage

The API container checks for NFL kickoff and broadcast updates on startup and
every 15 minutes. It keeps its last published schedule on the existing
`gridshift_api_data` volume under `/data`. If you override
`GRIDSHIFT_SCHEDULE_DATA_DIR`, point it at a writable directory on a
persistent volume. The bundled schedule seeds a fresh install, and the saved
schedule survives API restarts and upstream outages.

### Down page

When the host or tunnel is down, Cloudflare shows its own error page (error 1033, HTTP 530; or 502 when `cloudflared` cannot reach the app). The optional Worker in `cloudflare/down-page-worker/` serves a GridShift page instead. It works on Cloudflare's Free plan.

- Every request passes straight through to the tunnel. Only a 502, 503, 504 or 530 response, or a failed origin fetch, is replaced.
- Page loads get the down page with status 503. `/api/` requests keep the origin's error response, or get a JSON `503 {"error":"unavailable"}` when the origin can't be reached.
- The Worker is deployed with Wrangler, separately from the Docker deploy, and does not depend on the app version.

| File | Owns |
| --- | --- |
| `cloudflare/down-page-worker/src/index.js` | Which responses are replaced, page vs API detection, response headers |
| `cloudflare/down-page-worker/src/downPage.js` | The page's HTML, copy and styles |
| `cloudflare/down-page-worker/wrangler.toml` | Worker name and route (`gridshiftapp.com/*` for the official deployment) |
| `tests/unit/downPageWorker.test.mjs` | Pass-through, replacement and API behavior |

#### Changing the page

The page is one self-contained HTML string because the app's stylesheet and fonts are unreachable while it is showing. It cannot import `src/index.css`, so its tokens are copied by hand.

- Keep its colors in step with the light and dark tokens in `src/index.css`. The wordmark mirrors `.sidebar-brand__wordmark`, the heading mirrors `.predictions-empty-state h3`, and the button mirrors `.predictions-empty-state__action`. Update them together if those change.
- Light and dark follow the visitor's system setting, since the app's saved theme is unavailable.
- Keep it small and dependency-free. Google Fonts is the only external resource, and the page falls back to system fonts without it.
- After a change, run `node --test tests/unit/downPageWorker.test.mjs` and deploy again. Redeploying replaces the live Worker within seconds.

#### Deploying

1. For your own hostname, set the `routes` entry in `wrangler.toml` (for example `gridshift.example.com/*`), or add the route in the dashboard after deploying.
2. Run `npx wrangler login` once, then `npx wrangler deploy --config cloudflare/down-page-worker/wrangler.toml`.
3. Set the route to fail open: domain > Workers Routes > edit the route > Request limit failure mode. Free-plan Workers allow 100,000 requests a day, and the default fail-closed setting shows an error page past that limit.
4. Test it: stop the `gridshift` container (502), then stop `cloudflared` (530), and load the site in a private window. Installed copies of the app may load from the service worker's cache instead.

To remove it, delete the route or the Worker in the Cloudflare dashboard, and requests go straight to the tunnel again.

## Automatic deploys

Publishing a GitHub release deploys its tag on the VPS. Files: `.github/workflows/release-deploy.yml` (runs on GitHub) and `scripts/deploy-ssh-command.sh` (runs on the VPS).

**Flow.** A published release starts the Deploy release workflow. The job connects to the VPS over SSH and sends `deploy <tag>`. On the VPS, the deploy key is locked to `deploy-ssh-command.sh`, which runs `deploy-gridshift --ref <tag>`. `deploy-gridshift` keeps the old containers up until the build succeeds. The job then checks `PUBLIC_URL/api/health`; this only warns, because Cloudflare can answer GitHub's runners with 403.

- Pre-releases do not deploy. Draft releases never deploy.
- Nothing deploys until the repository variable `DEPLOY_ENABLED` is `true`.
- One deploy runs at a time; a newer release waits.
- To redeploy or roll back, run the workflow by hand (Actions > Deploy release > Run workflow) with a tag. Turn on `force` to redeploy a tag that is already checked out.
- The job stops after 30 minutes, and the SSH call after 25.

**Setup, once.**

1. Copy `scripts/deploy-ssh-command.sh` to the VPS as `/usr/local/bin/deploy-ssh-command` (mode 755, owned by root). The deploy user must be able to run `deploy-gridshift` without a password prompt or a terminal.
2. Make a key pair for GitHub only: `ssh-keygen -t ed25519 -N '' -C github-deploy -f gridshift-deploy`.
3. Add the public key to the deploy user's `~/.ssh/authorized_keys`, locked to the command:
   `command="/usr/local/bin/deploy-ssh-command",restrict ssh-ed25519 AAAA... github-deploy`
4. In GitHub, open Settings > Environments and create `production`. Add a required reviewer if each deploy must wait for your approval.
5. Add these secrets to the `production` environment:
   - `VPS_SSH_KEY`: the private key file `gridshift-deploy`.
   - `VPS_KNOWN_HOSTS`: the output of `ssh-keyscan -p <port> <host>`.
6. Add these repository variables: `VPS_HOST`, `VPS_USER`, `VPS_PORT` (optional, default 22), `PUBLIC_URL` (optional, for example `https://gridshiftapp.com`), and `DEPLOY_ENABLED` set to `true`.
7. Delete the local private key file.

Test the forced command from your computer: `ssh -i gridshift-deploy <user>@<host> "deploy v0"` must answer `refused: bad tag`.

When `scripts/deploy-ssh-command.sh` changes, copy it to the VPS again by hand.

## Self-hosting without BALLDONTLIE

BALLDONTLIE is optional and its key stays on the server. The matrix describes the current implementation when no key is configured; a configured key also needs the appropriate account capabilities, and provider outages can limit the same features. Other data sources, an internet connection, or the GridShift API sidecar may still be required.

| Feature | Without BALLDONTLIE | With BALLDONTLIE |
|---|---|---|
| Predictions, standings, playoffs, sharing, themes, and app navigation | Supported | No BALLDONTLIE dependency |
| Sleeper league connection, rosters, schedule, standings, history, scoring, heatmaps, defense, and trade tools | Supported with Sleeper and other existing data sources | Optional projections and player designations can enrich supported views |
| Matchups and weekly projections | Supported; projections fall back through Sleeper and GridShift's current- and prior-season estimates when available | Optional provider projections can supplement the fallback sources |
| Injuries and player availability | Sleeper information remains available; weekly designation details may be unknown | Adds matching weekly player designations when available |
| Draft Assistant and Scout | Core draft and scouting tools remain available; BALLDONTLIE ADP is unavailable | Optional preseason ADP can enrich draft decisions |
| Fantasy Rankings preseason ADP mode | ADP mode is unavailable; other ranking views remain available | Available when the configured account supplies ADP |
| Statistics schedules, standings, player profiles, and existing season-by-season stats | Supported through existing non-BALLDONTLIE sources; historical seasons (2002–current) and retired player profiles show only locally stored archive rows or hide cleanly | Full historical seasons (2002–current), standings, game logs, and retired player search with optional BALLDONTLIE access |
| Statistics player season dashboard | Season-by-season view remains available; play-based season tabs lack a non-BALLDONTLIE fallback and can incorrectly say there are no finished games | Game and play details support all 2022–current play-by-play seasons, subject to coverage and account capabilities |
| Statistics team season dashboard | Depth chart remains available through ESPN; season, player and league tabs lack a non-BALLDONTLIE fallback and can report that the team has no games | Game details and team statistics support all 2022–current seasons, subject to coverage and account capabilities |
| Play types: Play profile rows, Play mix, and Adjusted defense | Hidden; snap share, target share, red zone chances, and slot or outside receiver ranks remain available | Requires play access and at least 90% of the season's finished games in the archive |
| Statistics Scores | ESPN scoreboard fallback is available; game drilldowns, play-by-play and drive replay are unavailable; historical selector shows stored seasons if populated | Historical 2002–current season game slates (pre-2022 box scores, 2022+ play-by-play) and live weekly updates |
| Game-week data export | Sleeper data and ESPN scoreboard data are available; NFL box scores and play-by-play are marked unavailable | Eligible game details can add NFL box scores and play-by-play, with coverage reported per export |
| Push notifications | Hidden | Requires VAPID keys and play access. See Push notifications below |
| Fantasy Live and matchup player play timeline | Unavailable; ordinary Matchups remains available | Live requires a configured key, suitable capabilities and an enabled league; the play timeline also requires play access |

Data coverage and availability vary by season, provider, and account tier. A fallback is not necessarily equivalent to the paid data.

## Push notifications

Push alerts need a BALLDONTLIE account with play access and a VAPID key pair. Without either, the app hides every push control.

1. Generate keys once and keep them. New keys break every existing subscription.

   ```bash
   npx web-push generate-vapid-keys
   ```

2. Set `GRIDSHIFT_PUSH_VAPID_PUBLIC_KEY` and `GRIDSHIFT_PUSH_VAPID_PRIVATE_KEY` in `.env`. The private key is a secret.
3. Optional: set `GRIDSHIFT_PUSH_SUBJECT` to a contact URL or `mailto:` address for push services.
4. Restart the API container. `/api/health` shows a `push` section, and `/api/push/status` returns `ready: true`.

Subscriptions live in `push.sqlite` in the data directory. Run one API replica only. The other `GRIDSHIFT_PUSH_*` values in `.env.example` tune batching, the daily cap, and the watcher. See [Push Notifications](Push%20Notifications.md).

## Live Scoring Configuration

GridShift's public client can stay open source while paid live-data access remains server-only. Real secrets belong in the deployment environment or a local `.env` file copied from `.env.example`; never commit `.env` or paste paid API keys into client code.

Server-only variables:

| Variable | Purpose |
|---|---|
| `GRIDSHIFT_SESSION_SECRET` | Signs/encrypts server-managed session values in production. |
| `GRIDSHIFT_BDL_API_KEY` | BALLDONTLIE API key for server-side NFL live data. Never prefix this with `VITE_`. |
| `GRIDSHIFT_BDL_TIER` | BALLDONTLIE capability profile: `free`, `all-star`, `goat`, or `trial`. Unknown values fail conservatively. |
| `GRIDSHIFT_BDL_EFFECTIVE_MAX_REQ_PER_MIN` | Actual account limit. Set this explicitly because a GOAT trial has GOAT endpoint access but only a 5 RPM limit. |
| `GRIDSHIFT_BDL_INTERNAL_MAX_REQ_PER_MIN` | Optional operating ceiling. When blank, the shared gateway reserves 25% of the effective limit; paid GOAT therefore operates at 450 of 600 RPM. |
| `GRIDSHIFT_BDL_CACHE_MAX_ENTRIES` | Maximum entries in the shared, bounded BALLDONTLIE response cache. Defaults to `2000`. |
| `GRIDSHIFT_BDL_DETAIL_CONCURRENCY` | Process-wide semaphore cap for upstream game-detail fetches. Defaults to `4`. |
| `GRIDSHIFT_LIVE_PLAY_REFRESH_MS` | Refresh floor for live play-by-play snapshots (ms, minimum `3000`). Defaults to `8000`. |
| `GRIDSHIFT_STATS_STORE_ENABLED` | Enables `nfl-stats.sqlite` weekly persistence, snapshot blobs, and historical tables. Defaults to `true`. |
| `GRIDSHIFT_STATS_DATA_DIR` | Persistent directory for `nfl-stats.sqlite`. Defaults to `/data` in production (`GRIDSHIFT_LIVE_DATA_DIR` fallback). |
| `GRIDSHIFT_STATS_SNAPSHOT_MAX_BYTES` | LRU size ceiling for persisted gzipped snapshots in `nfl-stats.sqlite`. Defaults to `536870912` (512 MiB). |
| `GRIDSHIFT_SEASON_SYNC_ENABLED` | Enables the regular-season-only background warmer and snapshot builder. Defaults to `true`. |
| `GRIDSHIFT_SEASON_SYNC_INTERVAL_MS` | Poll cadence for `seasonSyncWorker` (ms, minimum `15000`). Defaults to `120000`. |
| `GRIDSHIFT_SEASON_SYNC_MAX_GAMES_PER_TICK` | Max newly finished games warmed per worker tick. Defaults to `4`. |
| `GRIDSHIFT_SEASON_SYNC_GAME_DELAY_MS` | Sequential delay between warmed games (ms). Defaults to `3000`. |
| `GRIDSHIFT_SEASON_SYNC_MIN_REMAINING_RPM` | Remaining gateway headroom required before background warming runs. Defaults to `20`. |
| `GRIDSHIFT_TRUST_PROXY_HOPS` | Number of trusted reverse-proxy hops used when resolving client IPs for public-route protection. Leave `0` when Node is reached directly. |
| `GRIDSHIFT_LIVE_ALLOWED_LEAGUE_IDS` | Comma-separated Sleeper league IDs allowed to use paid live scoring on this instance. |
| `GRIDSHIFT_LIVE_ACCESS_CODE` | Optional second gate for allowlisted league members; when blank, allowlisted leagues start Live automatically. |
| `GRIDSHIFT_LIVE_COOKIE_SECRET` | Optional live-scoring cookie secret; falls back to `GRIDSHIFT_SESSION_SECRET` when blank. |
| `GRIDSHIFT_LIVE_CACHE_TTL_MS` | Server cache duration for upstream live-data responses. |
| `GRIDSHIFT_LIVE_FINAL_TTL_MS` | Server retention tail for finalized live games before hot cache cleanup. |
| `GRIDSHIFT_LIVE_ARCHIVE_ENABLED` | Controls on-disk finished-game archive storage (`/data/bdl-plays.sqlite`). Defaults to `true`. |
| `GRIDSHIFT_LIVE_MAX_REQ_PER_MIN` | Per-league/client guardrail for incoming Fantasy Live proxy requests. This is not an account-wide BALLDONTLIE quota. |
| `GRIDSHIFT_COOKIE_SECURE` | Set `true` for HTTPS production cookies; use `false` only for local HTTP testing. |
| `GRIDSHIFT_DRAFT_SYNC_ENABLED` | Enables optional device-to-device Draft War Room/Board sync. Defaults to `false`. |
| `GRIDSHIFT_DRAFT_SYNC_DATA_DIR` | Persistent directory for the Draft Sync SQLite file. Mount this directory to a durable Docker volume when enabled. |
| `GRIDSHIFT_DRAFT_SYNC_PAIRING_TTL_MS` | Lifetime of a one-time pairing code. Defaults to 10 minutes. |
| `GRIDSHIFT_DRAFT_SYNC_MAX_PAYLOAD_BYTES` | Maximum synchronized Draft JSON payload size. Defaults to 64 KiB. |

Hosted owners can enable paid live scoring for selected Sleeper leagues by setting these variables on the server and keeping `GRIDSHIFT_LIVE_ALLOWED_LEAGUE_IDS` narrow. Self-hosters who want Fantasy Live need their own BALLDONTLIE key and league allowlist. A paid GOAT account uses `GRIDSHIFT_BDL_TIER=goat` with `GRIDSHIFT_BDL_EFFECTIVE_MAX_REQ_PER_MIN=600`; keep the effective limit at `5` for a GOAT trial or any unverified account. Variables prefixed with `VITE_` are public because Vite embeds them in the browser bundle, so paid keys and access codes must always use `GRIDSHIFT_` server variables.

### Cloudflare Edge Caching

Public non-personalized Statistics routes (`/api/statistics/scores/*`, `/api/statistics/teams/*`, `/api/statistics/players/*`, and `/api/statistics/history/*`) emit `public` `Cache-Control` headers (`s-maxage` + `stale-while-revalidate`) and strong `ETag` validators, while diagnostic/control routes (`/api/statistics/scores/status`, `/api/statistics/scores/espn-week`, `/api/statistics/scores/week-export`), `/api/live/*`, `/api/fantasy/*`, and error responses emit `Cache-Control: no-store`.

In Cloudflare, configure a Cache Rule matching URI path `starts_with /api/statistics/` (and excluding `/status`, `/espn-week`, `/week-export`) with **Eligible for cache** + **Respect origin** (`Edge TTL: Use cache-control header if present`). `nginx.conf` passes origin `Cache-Control` and `ETag` through untouched for these locations.

### Overnight Historical Backfill

To pre-populate historical seasons (`2002–2025` games, standings, team stats, retired player season stats, and `2022–2025` play-by-play + 32 gzipped team snapshots) without competing with daytime traffic:

```sh
npm run backfill:history
```

The CLI (`scripts/backfill-bdl-history.mjs` / `server/backfillHistoryCli.js`) defaults to `--window=02:00-06:00 --tz=America/Chicago --rpm=30` and checkpoints every completed season step and game ID in `nfl_backfill_progress`, so stopping or timing out outside the window resumes cleanly next night. Pass `--now` for immediate execution, `--no-wait` to exit cleanly outside the window, or `--only-seasons` to skip play-by-play downloads.

Draft Sync is an optional capability of the existing API sidecar, not a required database service. When enabled, the sidecar stores a small SQLite database under `GRIDSHIFT_DRAFT_SYNC_DATA_DIR`; the Docker Compose example mounts `/data` as a persistent volume. A volume restart preserves sync state, but deleting the volume removes it. Hosters should include that volume in their normal backup process; Draft Sync does not provide off-site backups automatically.


## Supported League Features & Current Limitations

GridShift's Sleeper league support is feature-specific; a supported league connection does not mean every league format is supported by every tool.

- **Auction drafts** — Draft Assistant's War Room, Board, and Results do not support auction drafts yet. Snake and linear drafts are supported.
- **FAAB** — FAAB waiver budgets are separate from auction drafts. Companion trade and history flows recognize FAAB transfers and validate ownership, but FAAB has no numeric Trade value.
- **Extra matchup against the median** — GridShift does not yet include Sleeper's second regular-season win, loss, or tie against the league median in weekly results, standings, or playoff seeding. The planned v9.5-and-later behavior uses Sleeper's result when exposed, or derives it from official weekly scores; the median is the average of the two middle scores, and the feature does not apply to playoff or consolation weeks. GridShift will infer enablement from Sleeper's recorded matchup count and aggregate W/L/T outcomes, which double the team outcomes relative to head-to-head matchup games.

