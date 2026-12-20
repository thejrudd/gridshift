# Live Data Server Architecture

Back: [[Home]]

Related: [[Architecture Map]] · [[Where To Edit]] · [[Statistics Scores]] · [[BALLDONTLIE NFL Integration]]

## Status And Scope

**Status:** Active rollout plan. The shared sidecar gateway, near-live Statistics Scores slice, are implemented; league ingest lifecycle, bring-your-own-key support, and horizontal scale remain planned.

Current behavior is documented in [[Statistics Scores]] and the Fantasy Live sections of [[Architecture Map]] and [[Where To Edit]]. Target-only sections below remain explicitly phased.

This plan covers two separate products that use the same paid provider:

- **Statistics Scores** is a public, global NFL surface. It is not attached to a fantasy league and may use the deployment owner's server key.
- **Fantasy Live** is league-scoped. Each authorized league owns a logical ingest, freshness state, fair-use allocation, and fallback state, even when safe upstream requests are coalesced.

The core GridShift application remains free, open source, self-hostable, and usable without a BALLDONTLIE key. Paid live data is optional and always crosses a server boundary.

## Architectural Decisions

These decisions are settled for the implementation:

1. BALLDONTLIE credentials remain server-only. They never enter the Vite bundle, browser storage, logs, URLs, telemetry payloads, or client request headers.
2. Statistics Scores and Fantasy Live use one process-wide BALLDONTLIE gateway for authorization, pagination, cache lookup, in-flight coalescing, quotas, retry policy, and sanitized freshness metadata.
3. Fantasy Live remains logically league-by-league. A league ingest begins with its first active viewer, stays warm for two minutes after the last viewer leaves, and then stops.
4. Multiple viewers and matchups in one league consume one league ingest. Tabs and manual refreshes cannot create independent provider polling loops or bypass quota policy.
5. Identical upstream work may be coalesced only when credential fingerprint, endpoint, canonical parameters, season, phase, week, and freshness requirement all match. Coalescing does not merge league authorization, league state, or quota accounting. Requests using different credentials never share protected cache entries.
6. Every actual provider request counts against the budget, including cursor pages and retries. A logical API operation is not assumed to cost one request.
7. ESPN remains a deliberate fallback, not an equivalent source for every feature. It can provide a limited scoreboard slate; it does not silently replace BALLDONTLIE player stats or play-by-play.
8. Browser clocks may animate once per second between provider anchors, but the provider snapshot remains the source of truth. The animation is presentation, not synthetic game state.
9. Phase 1 supports one API sidecar replica. Shared state, leader election, and push delivery are Phase 3 requirements before horizontal scaling.
10. Odds, props, wagering workflows, and betting-adjacent features are outside this plan.

## Current State

Today, paid NFL traffic already follows the correct high-level security boundary:

```mermaid
flowchart LR
  B["Browser"] --> N["nginx / Vite proxy"]
  N --> A["Express API sidecar"]
  A --> L["Fantasy Live handler"]
  A --> S["Statistics Scores handler"]
  L --> D["BALLDONTLIE"]
  S --> D
  T --> D
```

The handlers now share one process-local gateway, bounded cache, in-flight registry, provider request ledger, and cursor pagination implementation. Fantasy Live retains its league session and allowlist flow. Statistics Scores has a bounded downstream guard on the selected-week live route. Adding a second API replica would still duplicate gateway state and upstream work.

Current browser refresh behavior also differs from the target:

- Statistics Scores uses a narrow BALLDONTLIE selected-week snapshot at the server-advertised cadence when the configured profile and effective limit support it; ESPN remains the explicit fallback. BALLDONTLIE detail refreshes every 30 seconds.
- Fantasy Live uses a coarse Free-versus-paid stats cadence. `/api/live/player-stats` takes a matchup's game ID set but asks the provider one game at a time, so every matchup and viewer shares each game's cache entry, and a finished game's stats come from the archive instead of being re-read on every poll. A live response is refetched from the provider at most every 5 seconds (`LIVE_PROVIDER_REFRESH_FLOOR_MS`, whatever `GRIDSHIFT_LIVE_CACHE_TTL_MS` says) and plays every 8, so Fantasy Live's provider traffic scales with the number of live games, not viewers: about 12 game-list, 12 stats and 7.5 play requests a minute per live game at most. A response (a week's games, a game's stats) earns the final TTL only when every game in it is final; reading the first row alone once froze a week's game list for hours after Thursday's game ended. Its play feed reads the same canonical eight-second per-game snapshots as Statistics Scores. The browser never calls BALLDONTLIE: every live request goes through `/api/live/*`, and `/api/live/status` reports no session while the server lacks a key, so a week-old session cookie cannot switch the layer on.
- Fantasy Heatmap and Fantasy Live send live current-week fantasy player stats through one coalesced `SleeperContext` refresh action. It reads from the selected Sleeper league and updates the shared weekly stats map; it does not turn the public ESPN scoreboard fallback into a fantasy-stat provider or make BALLDONTLIE required.
- `GRIDSHIFT_LIVE_MAX_REQ_PER_MIN` limits incoming Fantasy Live requests per league/client, not the deployment's total BALLDONTLIE request volume.

## Target Phase 1 Topology

Phase 1 retains the current browser polling routes and one Node sidecar. The server gains one shared provider gateway while the product-facing ingests stay separate.

```mermaid
flowchart TB
  B1["Statistics Scores clients"] --> SG["Global Scores adapter"]
  B2["League A members"] --> LA["League A ingest"]
  B3["League B members"] --> LB["League B ingest"]
  SG --> G["BALLDONTLIE gateway"]
  ST --> G
  LA --> G
  LB --> G
  G --> Q["Page-aware scheduler and quota"]
  G --> C["Bounded cache and in-flight coalescing"]
  Q --> P["BALLDONTLIE NFL API"]
  C --> P
  E["ESPN fallback"] --> SG
  E --> LA
  E --> LB
```

The gateway is the only module allowed to call BALLDONTLIE. The adapters decide which league or public surface is entitled to consume a normalized snapshot. The gateway may collapse simultaneous identical calls under the same credential, but it reports usage and freshness back to each logical consumer.

### Server Ownership

| File | Current or planned responsibility |
|---|---|
| `server/balldontlieGateway.js` | **Current:** provider client, canonical request keys, bounded cache (`2000` default entries), pagination, quota accounting, backoff, protected Scores allocation (`scoresLiveMs = 5000`), and sanitized metadata. |
| `server/balldontlieQuota.js` | Credential-level token bucket, page accounting, per-league allocations, priority queues, borrowing, reserve protection, and metrics. This may begin in the gateway module and be extracted when the implementation warrants it. |
| `server/publicRequestGuard.js` | **Current for selected-week live:** per-IP downstream throttling, concurrency limits, and bounded limiter state. Broader detail-route validation remains planned. |
| `server/index.js` | **Current:** constructs one gateway, SQLite stores (`livePlaysArchive`, `nflStatsStore`), shared team/player dashboard services, history router, and regular-season `seasonSyncWorker`. |
| `server/httpCache.js` | **Current:** strong `ETag` (`sha256`), conditional `304 Not Modified`, and pre-gzipped snapshot passthrough (gunzip fallback for plain JSON clients). |
| `server/nflStatsStore.js` | **Current:** SQLite store (`nfl-stats.sqlite`, Postgres-portable schema) for regular/postseason weekly games (`nfl_weeks`, `nfl_games`), weekly team stats (`nfl_week_team_stats`), standings & player season stats (`nfl_team_season_stats`, `nfl_player_season_stats`), LRU-capped gzipped dashboard snapshots (`nfl_snapshots`), Sleeper weekly stats (`sleeper_week_stats`), and historical backfill checkpoints (`nfl_backfill_progress`). |
| `server/seasonSyncWorker.js` | **Current:** regular-season-only rate-capped background warmer (`120s` tick, `4` games/tick, `3s` gap, remaining-RPM guard) that warms finished game details sequentially, derives weekly team stats, warms Sleeper weeks, and rebuilds 32 gzipped team snapshots. |
| `server/historyHandlers.js` | **Current:** `/api/statistics/history/*` (`/seasons`, `/standings`, SQLite-only `0`-BDL `/search`, `/player/:id`, lazy `/player/:id/gamelog`) exposing `2002–current` seasons and retired players. |
| `server/backfillHistoryCli.js` | **Current:** resumable overnight backfill CLI (`02:00–06:00 America/Chicago`, `--now` override) populating `2002–2025` tables and `2022–2025` play-by-play archives + team snapshots. |
| `server/liveHandlers.js` | League session/allowlist, logical ingest lifecycle, league-scoped projection of cached provider data, and Fantasy Live response contracts. |
| `server/statisticsScoresHandlers.js` | Public Scores provider selection, schedule-aware `/nfl/v1/games` TTL (`1m` live / `5m` pregame / `45m` idle), week-by-week SQLite regular-season persistence, settled-week `/live-week` short-circuit, known-game detail validation, partial tier coverage, and ESPN fallback. |
| `server/playerDesignationHandlers.js` | Fixed weekly player-designations request, unified all-32-teams 32-page snapshot filtered in memory (`5m` TTL + `24h` stale fallback). |
| `server/finishedGameDetails.js` | Shared process-wide finished-game detail store (`320` RAM entries, `24h` RAM TTL on verified archive rows, process-wide detail semaphore default `4`). |
| `server/liveGameSnapshots.js` | **Current:** one sidecar-wide, provider-verified play snapshot and latest-play selection per game, shared across public Scores and authorized Fantasy Live projections. Live games keep the real-time `8s` refresh (`GRIDSHIFT_LIVE_PLAY_REFRESH_MS`). Finished games read from `livePlaysArchive` using tiered post-game correction rechecks (`15m` for first `2h`, `2h` for `2–12h`, `6h` for `12–48h`), then refetch once after `48h` to mark permanent. |
| `server/livePlaysArchive.js` | **Current:** SQLite archive (`bdl-plays.sqlite`) of finished games' raw provider payloads: play-by-play, player stats, finished week lists, and `scores-detail:<seasonType>:<gameId>` box scores (`7d` correction window, `6h` recheck, then permanent), gzip-compressed in `/data` (`512 MB` LRU cap). BALLDONTLIE Terms (Section 6) permit caching and archiving for GridShift's own pages. |
| `src/utils/providerAnchoredGameClock.js`, `src/utils/liveClockTicker.js`, `src/hooks/useLiveGameClock.js`, `src/components/shared/LiveGameClock.jsx` | **Current:** pure provider clock parsing, anchor metadata, the clock resolver and clock-stoppage classifier; one shared 1s ticker with per-game display memory; the hook and leaf every surface renders. BALLDONTLIE-sourced live games tick between provider samples under the Clock Contract below; ESPN-sourced games keep the stepped provider clock. |
| `src/api/liveApi.js` and `src/api/statisticsScoresApi.js` | Consume capability, cadence, provider-fetch time, stale state, and next-refresh hints without accepting provider credentials or priority overrides. |

This is an implementation map, not a requirement to create every module before a smaller, testable extraction is useful. The non-negotiable boundary is that only one sidecar-wide gateway owns actual BALLDONTLIE requests.

### Three-Layer Public Statistics Caching

1. **Layer 1 (Schedule-aware TTLs, weekly SQLite sealing, unified queries):** `/nfl/v1/games` uses `1m` live / `5m` pregame / `45m` Tue–Sat idle TTLs and persists week-by-week regular-season slates in `nfl-stats.sqlite` (separating postseason weeks cleanly from regular weeks) while sealing completed seasons (`verified = 1`). Settled final weeks skip `/live-week` and ESPN metadata polling completely. `/nfl/v1/team_stats` reuses stored weekly rows and derives completed weeks directly from `scores-detail` archive entries before querying missing `game_ids[]`. `/nfl/v1/player_designations` maintains one unified all-32-teams cache entry filtered in memory per league. Live scoreboard polling uses `scoresLiveMs = 5000`, while live play-by-play keeps real-time `8000` ms (`DEFAULT_PLAY_REFRESH_MS`) and post-game correction rechecks back off (`15m -> 2h -> 6h -> permanent`).
2. **Layer 2 (Regular-season background syncer & versioned snapshots):** `server/seasonSyncWorker.js` runs only during active regular seasons (`isRegularSeasonActive`), respects remaining RPM headroom (`minRemainingRpm = 20`), warms newly finished games sequentially (`3s` spacing), warms Sleeper weekly stats into `nfl-stats.sqlite`, and stores pre-compressed gzipped `team-season` and version-keyed `player-season` / `player-pools` blobs in `nfl_snapshots`.
3. **Layer 3 (Public CDN/edge caching):** Public Statistics endpoints (`/api/statistics/scores/*`, `/teams/*`, `/players/*`, `/history/*`) emit `public` `Cache-Control` (`s-maxage` + `stale-while-revalidate`) and strong `ETag`/`304 Not Modified` validators; `nginx.conf` passes origin cache headers through untouched, while diagnostic/control routes (`/status`, `/espn-week`, `/week-export`), `/api/live/*`, `/api/fantasy/*`, and errors remain `no-store`.

## Phase 1 — Developer Key With League Isolation

### Eligibility And Ingest Lifecycle

- The deployment owner provides one `GRIDSHIFT_BDL_API_KEY` and an explicit `GRIDSHIFT_LIVE_ALLOWED_LEAGUE_IDS` allowlist.
- Statistics Scores can use that key independently of any connected fantasy league or Fantasy Live session.
- An allowlisted Fantasy Live league starts one logical ingest when its first viewer opens Live. The ingest serves every member and matchup in that league.
- The ingest remains warm for two minutes after its last viewer disconnects or stops refreshing, then releases hot polling work.
- A non-allowlisted league receives the limited ESPN scoreboard slate and clear setup/availability copy. It does not receive BALLDONTLIE-backed fantasy point updates, box scores, or play-by-play.
- An allowlisted league with no `GRIDSHIFT_LIVE_ACCESS_CODE` establishes its encrypted browser session automatically. When that optional code is configured, it remains a second gate in front of the session. Every status response is scoped to the requested league, so an open session for one allowlisted league cannot authorize another selected league.
- Phase 1 does not add a league-admin role or a key-submission screen.
- The initial developer-key ceiling is **five allowlisted leagues on GOAT**, with no more than five concurrently hot league ingests. A host must raise this only alongside measured page cost and an explicit provider-budget change.

### Safe Cross-League Coalescing

League-scoped ingest does not require duplicate network calls when two leagues happen to need the exact same provider data at the same time.

The gateway may share one in-flight result or fresh cache entry only when all of these match:

- non-reversible credential fingerprint
- endpoint and HTTP method
- sorted, deduplicated query parameters
- NFL season, phase, and week
- requested page cursor and page size
- required freshness class

League A and League B still receive separate authorization decisions, filtered response projections, freshness state, error state, and usage attribution. A cache hit can reduce the actual provider charge for both without turning the Fantasy Live product into one global ingest.

### Provider Data Lanes

| Priority | Lane | Scope | GOAT starting target | Degradation behavior |
|---|---|---|---|---|
| P0 | Active player stats | Per hot league, safely coalesced when identical | 5 seconds | Widen interval from observed pagination cost before dropping data. |
| P1 | Live game status, score, period, clock anchor | Public selected slate plus active leagues | 1 second | Preserve the dedicated score allocation; widen only after core fantasy stats are protected. |
| P2 | Team and box-score detail | Open game detail only | 15–30 seconds | Serve stale detail and defer low-interest games. |
| P3 | Relevant play-by-play | Open drilldowns and games containing league starters | 10 seconds | Widen to 15–30 seconds; retain the last good feed. |
| P4 | Scheduled, final, history, and maintenance | Demand-driven/background | 30–60 seconds or one final reconciliation | Queue, defer, or serve long-lived cache. |

The server advertises an effective refresh interval. Clients may refresh less often, but never faster. Hidden or offline tabs stop requesting; visibility or connectivity restoration requests one fresh snapshot without creating a burst.

Final games receive one reconciliation fetch after the provider reports final, then move to a long cache. Normalized final snapshots may be retained for the season only after provider licensing and redistribution terms are confirmed. Raw provider payload retention remains bounded.

### Credential Budget And Fair Use

The rate policy uses both provider capability tier and an explicit effective request limit. A tier label alone is not trusted because a GOAT trial has GOAT endpoint access but a five-request-per-minute limit.

For a paid GOAT key, the initial operating policy is:

| Allocation | Requests/minute | Purpose |
|---|---:|---|
| Statistics Scores score lane | 60 | One selected-slate status/score/clock attempt per second. |
| Fantasy Live league pool | 300 | Five hot leagues with a 60 RPM soft allocation each. |
| Drilldown and play pool | 60 | Hot details and play feeds after core scoring needs. |
| Background and operational pool | 30 | Reconciliation, validation, and low-priority work. |
| Untouched reserve | 150 | Provider variance, cursor growth, retries, and recovery. |

The gateway therefore schedules no more than **450 RPM** during normal operation against a documented 600 RPM GOAT limit. Unused soft allocations are borrowable, but P0/P1 work preempts detail, play, and background work. A noisy league cannot exceed the credential ceiling or consume another league's guaranteed share. A manual refresh returns the newest available snapshot; it never jumps the scheduler.

The exact interval is page-aware. If one stats refresh consumes `P` pages and the lane has `B` requests/minute, its interval cannot be less than `60 × P / B` seconds. The scheduler records observed page cost and widens lower-priority lanes before risking a 429.

### Tier Profiles

These are conservative starting profiles, not constants embedded throughout the UI:

| Profile | Provider capability | Effective limit | Fantasy Live behavior | Statistics Scores behavior |
|---|---|---:|---|---|
| Free | Games only | 5 RPM | Limited ESPN scoreboard; no provider fantasy scoring or plays. | ESPN score slate; BALLDONTLIE Games only on slow/on-demand paths if useful. |
| ALL-STAR | Games, Stats, Team Stats | 60 RPM | One league maximum; core live stats at an adaptive 20–30 second starting cadence; no provider play-by-play. | Approximately 5-second game anchors and partial detail without Plays. |
| GOAT | Full planned endpoints, including Plays | 600 RPM | Up to five leagues; 5-second stats and 10-second relevant plays when observed page cost allows. | 1-second live slate and full tier-supported drilldown. |
| GOAT trial | GOAT endpoints | 5 RPM | Limited ESPN scoreboard; do not infer production GOAT cadence. | Same conservative low-rate behavior until the effective limit rises. |
| Unknown/misconfigured | Unverified | 5 RPM maximum | Fail conservative and keep ESPN available. | Fail conservative and keep ESPN available. |

Endpoint authorization failures must be interpreted carefully. BALLDONTLIE documents `401` for a missing/invalid key or insufficient tier, so a single endpoint failure cannot automatically prove that a credential is dead. `429` means the credential is alive but rate-limited. `5xx` and timeouts are inconclusive.

### Clock Contract

BALLDONTLIE documents that in-progress Games data is updated in real time, but its published NFL Game schema does not guarantee a dedicated current-clock or clock-running field. The Plays contract includes `clock_display` and `wallclock` for a play, which is an event clock rather than a continuously running game clock.

Before Statistics Scores makes BALLDONTLIE its live clock authority, capture real live-game Games and latest-Play payloads and verify:

- which field supplies the current clock anchor
- whether it changes between plays
- whether period/status transitions are reliable
- whether an undocumented running/stopped signal exists
- provider timestamp and observed delivery latency

The normalized clock contract includes `period`, `clock`, `providerFetchedAt`, `receivedAt`, source, and stale state. It does not invent a provider field that is absent.

One shared clock serves every surface. `liveClockTicker.js` owns a single 1s timer (started by the first subscriber, stopped with the last, paused while the page is hidden or offline through `createVisiblePoller`, with one immediate tick on return) and per-game display memory, so every surface that renders it prints the identical second for a game. Today that is the Scores cards, the compact scorebug, and the Scores drilldown hero, plus Fantasy Matchups starter rows and the player hover card header (only outside replay moments; `src/utils/matchupLiveClockState.js` folds the Fantasy feed's games and latest plays into the same `bdl:<id>` clock games Scores builds). `LiveGameClock.jsx` and the Matchups row leaf are the only elements that re-render each second.

Only live BALLDONTLIE-sourced games with a play-by-play sample tick (`scoreboardProvider`, falling back to `provider`, is `balldontlie`, the game carries `live.providerClockAnchor`, and `latestPlay.play` is present). Without play-by-play (lower plan tiers, or a Fantasy game none of the starters play in) the clock cannot see stoppages, so it keeps the stepped provider value rather than run through one. ESPN-sourced games, including an ESPN overlay on a BALLDONTLIE game, show the provider label unchanged.

The clock runs while the game is live, the feed is fresh, the page is visible and online, and the latest play permits it.

- A fresh response carrying the same clock extends the countdown's freshness window. The clock holds after 10 seconds without verification by default. The window can widen to 1.5 times the sample interval, up to 15 seconds. When that reading returns after a hold, the estimate resumes from the held time. Games and play responses report age in device time using receipt minus server freshness age when available.
- A reading may run at most 50 seconds (`PROVIDER_CLOCK_QUIET_LIMIT_SECONDS`) past the moment it last changed, however many fresh responses repeat it. Between real snaps the clock rarely runs longer than the play clock plus the play, (a full game's feed recording topped out at 49 seconds), so a longer silence usually means a play the provider has not posted yet (a score under review, an injury). The clock then holds with the reason "Waiting for update" (`frozenReason: 'awaiting-update'`) until the next reading; a known stoppage keeps its own reason.
- The estimate starts at the later of the clock anchor's change time and the device's first sight of the anchor, adjusted for the server-reported age. A distinct play at the same clock can establish a new anchor.
- The clock holds at 2:00 in Q2, Q4, and overtime until the provider shows a subsequent snap or a clock later in the game. At 0:00 it holds until the next period arrives from the provider. A newly opened period at full time waits for the next play or an advancing provider clock.
- A new sample above the display corrects upward in one step. A new sample below it eases down by half the gap, at least two seconds per tick. Gaps over ten seconds, period changes, and new stoppages correct immediately.
- The latest play's type and text identify stoppages. These include timeouts, period markers, incomplete passes, spikes, scoring plays, kicks, turnovers, flags, reviews, and out-of-bounds plays. A snap can explain a stop when its clock is up to eight seconds above the game clock in the same period. Administrative events such as timeouts have their own clock. A later Games clock clears the held state once that sample is newer than the event.
- The drilldown hero centers stoppage reasons underneath the clock. Scores leaves incompletions and out-of-bounds results to the play feed. Halftime and Final keep their labels.
- No accessibility live region announces the ticking value.

The ticked value is presentation only. Win probability, pace, progress, replay, and charts read provider samples, never the displayed second.

### Failure And Fallback Behavior

| Condition | Statistics Scores | Fantasy Live |
|---|---|---|
| No key, unauthorized league, or unsupported tier | Public ESPN score slate. | Limited ESPN scoreboard slate; no provider fantasy scoring. |
| Temporary BALLDONTLIE failure | Keep last good provider detail where safe and continue fresh ESPN scoreboard context. | Keep last good BALLDONTLIE fantasy snapshot, overlay fresh ESPN game context, retain cached plays, and label the data delayed. |
| Rate pressure | Preserve the dedicated score lane after core fantasy stats, widen detail/play intervals, and serve stale with timestamps. | Preserve league fairness and core stats; widen or pause plays/details first. |
| Credential rejected | Mark provider capability unavailable; do not expose error bodies or secrets. | Stop paid ingest after confirmation and use the limited fallback. |
| Browser hidden/offline | Stop client refresh and freeze stale interpolation. | Stop client refresh; retain the last good view. |

ESPN data must never be presented as BALLDONTLIE player-stat truth. A fallback response names its source and includes `providerFetchedAt`, `receivedAt`, `stale`, and the effective next-refresh time.

### Public Route Protection

Statistics Scores is intentionally public, so Phase 1 must add controls before enabling one-second browser traffic:

- allow only recognized seasons, phases, weeks, and bounded query arrays
- accept detail game IDs only from a server-known slate/season registry
- use a per-IP downstream request bucket and a global concurrency limit
- keep limiter and cache maps bounded with TTL/LRU eviction
- return `Retry-After` on downstream throttling
- never accept client-supplied tier, priority, provider key, quota, or freshness overrides in production
- configure trusted-proxy behavior explicitly so forwarded IP headers cannot bypass or collapse limits

Downstream protection and provider budgeting are different controls. The existing `GRIDSHIFT_LIVE_MAX_REQ_PER_MIN` belongs to the downstream league/client boundary; it does not satisfy the global provider quota requirement.

### Observability

Phase 1 includes a server-owner diagnostic surface with no credentials or raw provider payloads. It reports:

- actual upstream requests, cursor pages, and retries by endpoint
- effective credential tier, capability set, limit, ceiling, and reserve
- cache hit, stale hit, and in-flight coalescing rates
- active/warm leagues and per-league allocation consumption
- 401/403/429/5xx counts, backoff state, and latency
- snapshot age and clock-anchor age
- scheduler queue depth and the lanes being widened or deferred

Metrics should answer whether the one-key deployment is healthy before its five-league ceiling is raised.

## Phase 2 — League-Managed Keys

Phase 2 adds bring-your-own-key support without changing the browser security boundary. Users obtain and pay for BALLDONTLIE access directly. GridShift stores credentials encrypted server-side and sends only sanitized tier, capability, freshness, and health state to the UI.

### Attachment Policy

- Anyone with the existing league session may attach a key to that league; no new admin role is required for the first BYOK implementation.
- A league has one active key. A second key is rejected while the current key still validates.
- There is no user-facing remove or disconnect endpoint. To stop use, the owner revokes or rotates the key at BALLDONTLIE.
- After the server confirms that the old credential is dead, cleanup releases the league mapping and a new key may be attached.
- Key text is never returned after submission. The UI shows provider, tier, endpoint capabilities, validation time, health, and quota state only.

### Credential Index And Limits

The server derives a non-reversible HMAC fingerprint for lookup and duplicate detection. It maintains indexes from league to active credential and credential fingerprint to leagues, but never uses an unhashed key as an index.

Initial maximum league mappings per credential are:

| Effective profile | Maximum leagues per credential |
|---|---:|
| Free | 0 for Fantasy Live |
| ALL-STAR | 1 |
| GOAT | 5 |
| GOAT trial / unknown | 1 limited mapping, without full Fantasy Live activation |

Each credential receives its own scheduler, cache namespace, request ledger, and reserve. A key attached to the wrong league can be rotated at BALLDONTLIE; the regular cleanup task will invalidate and eventually release the dead mapping.

### Credential Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Active: attach, validate, encrypt, index
  Active --> Dormant: no use for 90 days
  Dormant --> Active: league resumes and revalidation succeeds
  Active --> Suspect: credential-level authorization failure
  Dormant --> Suspect: resume validation fails
  Suspect --> Active: confirmation succeeds
  Suspect --> Dead: credential is confirmed invalid
  Dead --> [*]: delete recoverable secret and release mapping
```

- **Active:** eligible for demand-driven ingest.
- **Dormant:** no provider polling after approximately 90 days without use; encrypted material remains and is revalidated on resume.
- **Suspect:** an authorization response needs confirmation. Endpoint entitlement failures alone do not prove death.
- **Dead:** invalidity is confirmed through a credential-level validation path, after which ingest stops.

A roughly 15-minute background task processes suspect credentials. A nightly maintenance task handles dormant/index housekeeping. Healthy credentials are not pinged solely for cleanup.

When a key is confirmed dead, “deleted” means the server removes the encrypted credential ciphertext, wrapped data key, any in-memory decrypted value, pending requests, and active league mapping. It retains only a non-secret tombstone: HMAC fingerprint, former league relationship, tier/capability history, state transitions, and timestamps. That tombstone prevents accidental immediate reuse and supports audit/debugging without retaining a recoverable secret.

The storage implementation must use envelope encryption with a host-managed master key, authenticated encryption, key versioning, and redaction at every logging/error boundary. Self-hosters may continue to use the simpler environment-key path; BYOK does not make authentication or a credential database mandatory for core GridShift use.

## Phase 3 — Horizontal Scale And Push Delivery

Phase 3 is planned, not part of the first implementation. It begins when one sidecar or browser polling becomes the limiting factor.

- Move hot snapshots, cache metadata, rate counters, credential indexes, and ingest leases to a shared store such as Redis.
- Run a dedicated ingest worker or use distributed leader leases so multiple API replicas cannot duplicate BALLDONTLIE polling.
- Keep web replicas stateless apart from encrypted session cookies and shared configuration.
- Deliver changed snapshots through Server-Sent Events or an equivalent push channel. Browser clocks continue animating locally and do not require one network response per second.
- Apply bounded retention, backpressure, reconnect cursors, and per-league authorization to the push layer.
- Load-test payload shaping, compression, serialization, socket count, and egress before certifying the deployment.

The first production target is **100 concurrently active leagues on one supported sidecar topology**. The design leaves room for 1,000 active leagues/viewers, but that scale is not certified until Phase 3 infrastructure and load tests exist.

### Push notification watcher

The v9.8 push watcher (`server/pushWatcher.js`) is a server-side consumer of the shared live data reader. It does not deliver snapshots to browsers. It sends Web Push alerts.

- It reads games, game stats, and plays through `createLiveDataReader`, with the same cache keys as the Scores and Fantasy Live routes. It adds no provider calls for a game that viewers already read.
- It stays idle with no enabled subscriptions, polls games only near or during live games, and yields below `GRIDSHIFT_PUSH_MIN_REMAINING_RPM`.
- Fantasy points come from Sleeper, not the provider.
- It is single-process and blocks multiple replicas the same way the sidecar store does.

See [[Push Notifications]].

## Scaling Model

Configured league count is not itself the dominant load. The important quantities are:

- concurrently hot league ingests
- actual BALLDONTLIE cursor pages per refresh
- distinct credential and canonical query keys
- concurrent browsers and response payload size
- number of API replicas

Under Phase 1, provider traffic is bounded by the credential scheduler even if browser traffic rises. Browser polling still creates downstream HTTP, JSON serialization, and bandwidth load. Ten or 100 viewers can be reasonable with compact shared snapshots; 1,000 viewers should move to Phase 3 push delivery rather than one-second browser polling.

Each additional process-local API replica would independently spend provider quota, so Phase 1 deployments must run exactly one live-data sidecar. Horizontal application scaling without shared leases is unsupported.

## Implementation Sequence

### Phase 1A — Safety And Measurement

- Add the gateway, page-aware credential scheduler, bounded cache, sanitized metadata, and public route guard.
- Route both existing handlers through the gateway without changing user-visible cadence.
- Add endpoint/page metrics, stale-on-error, 429 handling, and conservative tier profiles.
- Correct the meaning of the existing downstream request-limit setting and document the single-sidecar constraint.

### Phase 1B — League Ingest And Tier Behavior

- Add the first-viewer/two-minute-warm league lifecycle and five-league GOAT ceiling.
- Replace the Free-versus-paid binary with capability-driven Free, ALL-STAR, GOAT, trial, and unknown states.
- Ensure ALL-STAR returns player/team detail without failing because Plays is unavailable.
- Keep unsupported leagues on the limited ESPN scoreboard contract.

### Phase 1C — Near-Live Scores And Clock Presentation

- Add a selected-week BALLDONTLIE live lane instead of polling the full season at one-second cadence.
- Capture live provider payloads and prove the usable clock anchor before switching authority.
- Implement the pure clock interpolator, one shared UI ticker, correction/freeze rules, and stale labels.
- Increase Scores and Fantasy Live cadences only after telemetry demonstrates reserve and pagination safety.

### Phase 1D — Shared Detail Efficiency And Production Gate

- Compose Scores detail and Fantasy Live responses from gateway-owned per-resource caches instead of duplicate aggregate fetches.
- Validate final reconciliation, partial tier coverage, and no duplicate play events.
- Exercise a full Sunday slate and preseason live game before raising the league ceiling.
- Confirm provider licensing before persisting or redistributing normalized final data.

## Validation Plan

### Unit And Integration Coverage

- **Gateway:** canonical keys, cross-handler coalescing, credential isolation, phase/week isolation, bounded eviction, stale-if-error, and secret redaction.
- **Quota:** every cursor page/retry consumes a token; league soft allocations, borrowing, priority preemption, reserve, and adaptive intervals are deterministic.
- **Tier policy:** Free, ALL-STAR, GOAT, trial, and unknown capability/effective-limit combinations behave conservatively.
- **League lifecycle:** one ingest per league, multiple viewers/matchups share it, two-minute warm tail, and five-league ceiling.
- **Public guard:** invalid season/week/game IDs and oversized queries make no provider request; spoofed forwarding headers cannot bypass the guard.
- **Clock:** second-by-second interpolation, provider corrections in both directions, quarter changes, `2:00`/`0:00`, stopped/final/delayed/offline/stale freezes, and malformed anchors.
- **Partial detail:** ALL-STAR does not call Plays; GOAT can; Free never calls Stats; unsupported resources do not reject the complete response.
- **Fallback:** ESPN remains available without a key, temporary provider failure retains last good data, and source/staleness labels remain truthful.

### End-To-End Coverage

- GOAT score/status updates preserve the BALLDONTLIE game ID and an already-open drilldown.
- The displayed clock advances between anchors, corrects on the next anchor, and freezes at every safety boundary.
- ALL-STAR Fantasy Live updates core scoring without provider play-by-play.
- Non-allowlisted and Free leagues show the limited scoreboard rather than a misleading partial fantasy score.
- Two leagues sharing safe provider work still receive independent authorization, state, quota, and filtered data.
- Hidden/offline pages pause and resume without synchronized request bursts.
- Narrow layouts retain current scorebug, tab, and live-workbench containment.

### Security, Operations, And Load Gates

- Inspect production assets and network responses for provider keys, Authorization headers, access codes, raw upstream errors, and secret status fields.
- Start Docker with no key and with each capability/effective-limit combination; verify truthful fallback and status.
- Verify one sidecar remains below the 450 RPM internal GOAT ceiling under five hot leagues, open Scores, and representative drilldowns.
- Test cold start, restart, stale recovery, provider 429/5xx behavior, and final-game reconciliation.
- Observe at least one real live game to compare Games/Plays clock anchors, stoppages, provider latency, corrections, and stale thresholds.
- Run focused unit/E2E tests, `npm run build`, `npm run validate:routing`, and `git diff --check` before Phase 1 ships.

## First-, Second-, And Third-Order Effects

| Change | Direct effect | Downstream effect | Required protection |
|---|---|---|---|
| BALLDONTLIE becomes live Scores authority when healthy | Faster score/status anchors | An ESPN overlay can no longer overwrite provider identity or an open drilldown | Preserve stable game IDs and label every source transition. |
| Local clock animation | Smooth second-by-second display | Stoppages can drift and accessibility announcements can become noisy | Freeze/correct rules, stale timeout, one shared ticker, no per-second live-region updates. |
| Shared gateway | Fewer duplicate provider calls | A cache-key or authorization bug could leak data or cross phases/credentials | Canonical keys include credential/phase/week; route adapters re-authorize every response. |
| Per-league quota | One league cannot exhaust the key | Low-activity leagues may borrow capacity and create reclaim spikes | Soft borrowing with deterministic P0/P1 preemption and jitter. |
| Tier-driven partial coverage | ALL-STAR gains stats without Plays | Tabs, empty states, and feed derivation must distinguish unsupported from failed | Capability metadata and partial normalized responses. |
| Final long caching | Lower provider cost | A premature final can preserve incomplete fantasy totals | One final reconciliation and explicit finality evidence. |
| Public one-second Scores route | Better live display | Browser traffic and abuse rise even when provider work is cached | Input guard, downstream limiter, concurrency cap, compact responses, and Phase 3 push path. |
| Multiple API replicas | More downstream capacity | Provider polling and quota spend multiply | Unsupported until shared cache and leader leases ship. |

## Documentation Contract

During implementation:

- [[Statistics Scores]] continues to describe shipped score, clock, fallback, and drilldown behavior.
- [[BALLDONTLIE NFL Integration]] owns provider capability/schema facts and links here for operating policy.
- [[Architecture Map]] describes the current runtime only; planned modules are labeled as planned until created.
- [[Where To Edit]] points server/provider changes to this plan and requires an audit of both Scores and Fantasy Live.
- `README.md` documents only configuration that a self-hoster can actually use. BYOK variables, storage, and UI must not be documented as current until Phase 2 ships.

Any change to credential limits, clock rules, tier behavior, route authorization, or cache sharing must update this document and its corresponding tests in the same pass.
