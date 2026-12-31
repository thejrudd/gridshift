// What's New feature-tour entries, oldest → newest. FEATURE versions only —
// patch/bug-fix releases get no entry, so users updating across them see nothing.
// A version is treated as a feature version iff it appears here.
//
// Entry shape:
// {
//   version: '8.1.0',            // exact package.json version it shipped in
//   title: 'Release theme',      // shown as the section header in the What's New modal
//   features: [{
//     id: 'kebab-id',            // stable unique id
//     name: 'Feature name',      // modal list label
//     description: '...',        // one sentence shown in the modal
//     supersedes: ['older-id'],   // optional older features omitted when both versions are crossed
//     digestOnly: true,          // optional: list in the modal only; steps must then be []
//     steps: [{                  // interactive tour steps, in walk order
//       route: { activeTab, companionView, ... } | null,  // applyRoute shape; null = stay on current view
//       anchor: '[data-tour="..."]',   // CSS selector; resolver picks the visible match
//       anchorMobile: null,            // optional mobile-only override selector
//       title: 'Tooltip title',
//       body: 'Tooltip body copy.',
//       link: null,               // optional { href, label } link opening in a new tab
//       placement: 'auto',             // 'auto' | 'top' | 'bottom' | 'left' | 'right'
//       contextKey/copyByContext: null, // optional context-sensitive copy
//       demoMode/demoWhen: null,        // optional tour-only presentation state
//       heatmapExample: null,          // optional 'upcoming' or 'completed' visual sample
//     }],
//   }],
// }
//
// Rules (see AGENTS.md commit checklist): append new versions at the END.
// Declare supersedes when a later feature replaces an older toured behavior;
// never rewrite past entries except to repair broken anchors/routes/copy.

export const WHATS_NEW = [
  {
    version: '8.1.0',
    title: 'Draft & Defense Insights',
    features: [
      {
        id: 'draft-outcome-insights',
        name: 'Draft outcome insights',
        description: 'Review historical draft picks against their positional season finish with clear outcome grades.',
        steps: [
          {
            route: { activeTab: 'draft', draftView: 'results' },
            anchor: '[data-tour="draft-view-results"]',
            anchorMobile: null,
            title: 'Draft Results',
            body: 'Draft Results now compares historical draft rank with the player\'s season finish and explains the outcome grade.',
            placement: 'auto',
          },
        ],
      },
      {
        id: 'companion-defense',
        name: 'Defense rankings',
        description: 'Compare NFL defenses by fantasy points allowed and defensive production with clearer drilldowns.',
        steps: [
          {
            route: { activeTab: 'fantasy', companionView: 'defenses' },
            anchor: '[data-tour="companion-view-defense"]',
            anchorMobile: null,
            title: 'Defense rankings',
            body: 'Defense is now a full Companion view with position filters, sortable rankings, and team-level scoring details.',
            placement: 'auto',
          },
        ],
      },
    ],
  },
  {
    version: '8.2.0',
    title: 'Trade History & Draft Clarity',
    features: [
      {
        id: 'trade-history',
        name: 'Trade history',
        description: 'Review finalized league trades from the selected season and every linked season before it.',
        steps: [
          {
            route: { activeTab: 'trade', tradeView: 'history' },
            anchor: '[data-tour="trade-view-history"]',
            anchorMobile: null,
            title: 'Trade History',
            body: 'History collects finalized league trades in one place, including players, draft picks, and waiver budget exchanged.',
            placement: 'auto',
          },
          {
            route: { activeTab: 'trade', tradeView: 'history' },
            anchor: '[data-tour="trade-history-content"]',
            anchorMobile: null,
            title: 'Browse Every Linked Season',
            body: 'Start with the selected league year, then expand earlier seasons, filter by manager, or search for a team, player, pick, or waiver budget.',
            placement: 'auto',
          },
        ],
      },
      {
        id: 'draft-picks-results',
        name: 'Draft Picks and Results',
        description: 'Follow the upcoming draft order before the draft, then review completed selections after it starts.',
        supersedes: ['draft-outcome-insights'],
        steps: [
          {
            route: { activeTab: 'draft', draftView: 'results' },
            anchor: '[data-tour="draft-view-results"]',
            anchorMobile: null,
            contextKey: 'draftTourState',
            copyByContext: {
              current_pre_draft: {
                title: '{{selectedLeagueSeason}} Current Draft Picks',
                body: 'You are viewing the current {{selectedLeagueSeason}} league year. Sleeper reports that this draft has not started, so Picks shows the upcoming order and will become Results when drafting begins.',
              },
              current_results: {
                title: '{{selectedLeagueSeason}} Current Draft Results',
                body: 'You are viewing the current {{selectedLeagueSeason}} league year. Sleeper reports that this draft has started, so Results shows the selections recorded for this season.',
              },
              historical_pre_draft: {
                title: '{{selectedLeagueSeason}} Historical Draft Picks',
                body: 'You are viewing {{selectedLeagueSeason}} league history, not the current {{currentLeagueSeason}} league year. Sleeper still reports this selected season as pre-draft, so Picks shows its upcoming order.',
              },
              historical_results: {
                title: '{{selectedLeagueSeason}} Historical Draft Results',
                body: 'You are viewing {{selectedLeagueSeason}} league history, not the current {{currentLeagueSeason}} league year. Results shows the selections recorded for this past season.',
              },
            },
            placement: 'auto',
          },
          {
            route: { activeTab: 'draft', draftView: 'results' },
            anchor: '[data-tour="draft-results-content"]',
            anchorMobile: null,
            contextKey: 'draftTourState',
            copyByContext: {
              current_pre_draft: {
                title: 'Preview {{selectedLeagueSeason}} Draft Results',
                body: 'These placeholder picks preview the Results board for your current {{selectedLeagueSeason}} league year. Select an earlier year at the top of the page to review a completed draft instead.',
              },
              current_results: {
                title: 'Review {{selectedLeagueSeason}} Draft Results',
                body: 'These are the recorded selections for your current {{selectedLeagueSeason}} league year. Select an earlier year at the top of the page to review historical results.',
              },
              historical_pre_draft: {
                title: 'Preview {{selectedLeagueSeason}} Draft Results',
                body: 'These placeholder picks preview Results for the selected {{selectedLeagueSeason}} historical league year. Switch to {{currentLeagueSeason}} at the top of the page to return to your current league year.',
              },
              historical_results: {
                title: 'Review {{selectedLeagueSeason}} Draft History',
                body: 'These are the recorded selections for the historical {{selectedLeagueSeason}} league year. Switch to {{currentLeagueSeason}} at the top of the page to return to your current league year.',
              },
            },
            demoMode: 'draft-results',
            demoWhen: { draftPhase: 'pre_draft' },
            placement: 'auto',
          },
        ],
      },
    ],
  },
  {
    version: '8.3.0',
    title: 'League History, Draft Blueprint & Display',
    features: [
      {
        id: 'league-workspace',
        name: 'League workspace',
        description: 'Explore Fantasy tools and League records through a clearer top-level workspace structure.',
        steps: [
          {
            route: { activeTab: 'fantasy', companionView: 'rosters' },
            anchor: '[data-tour="tab-companion"]',
            anchorMobile: null,
            title: 'Companion is now Fantasy',
            body: 'Your former Companion home is now Fantasy. Rosters, Rankings, Matchups, Defenses, and league scoring tools remain here. Rankings includes unrostered players and their projections.',
            placement: 'auto',
          },
          {
            route: { activeTab: 'league', leagueView: 'standings' },
            anchor: '[data-tour="league-view-standings"]',
            anchorMobile: null,
            title: 'A dedicated League workspace',
            body: 'Standings, History, and Activity now live together in the League workspace, while Fantasy keeps rosters, matchups, and league tools close at hand.',
            placement: 'auto',
          },
        ],
      },
      {
        id: 'league-history-record-book',
        name: 'League History record book',
        description: 'See linked-season champions, lifetime standings, rivalries, and core league records in one view.',
        steps: [
          {
            route: { activeTab: 'league', leagueView: 'history' },
            anchor: '[data-tour="league-view-history"]',
            anchorMobile: null,
            title: 'League History',
            body: 'Open the record book for champions, lifetime standings, most-played rivalries, and evidence-backed league records across linked seasons.',
            placement: 'auto',
          },
          {
            route: { activeTab: 'league', leagueView: 'history' },
            anchor: '[data-tour="league-history-content"]',
            anchorMobile: null,
            title: 'Your league record book',
            body: 'History connects prior seasons and surfaces champions, team identities, head-to-head rivalries, scoring marks, streaks, trades, and waiver activity.',
            placement: 'auto',
          },
        ],
      },
      {
        id: 'league-standings-activity',
        name: 'League Standings and Activity',
        description: 'Follow finalized standings and completed transactions for the selected league year.',
        steps: [
          {
            route: { activeTab: 'league', leagueView: 'standings' },
            anchor: '[data-tour="league-standings-content"]',
            anchorMobile: null,
            title: 'Finalized standings',
            body: 'Standings use completed matchups, show playoff seeding, and preserve the selected league year as it develops.',
            placement: 'auto',
          },
          {
            route: { activeTab: 'league', leagueView: 'activity' },
            anchor: '[data-tour="league-view-activity"]',
            anchorMobile: null,
            title: 'Completed league activity',
            body: 'Activity turns completed trades, waivers, free-agent moves, draft capital, and commissioner changes into a season ledger.',
            placement: 'auto',
          },
        ],
      },
      {
        id: 'draft-blueprint',
        name: 'Draft Blueprint',
        description: 'Start Draft Results with a team-by-team view of roster construction, then drill into the Pick List.',
        steps: [{
          route: { activeTab: 'draft', draftView: 'results' },
          anchor: '[data-tour="draft-blueprint-content"]',
          anchorMobile: null,
          title: 'Draft Blueprint',
          body: 'Draft Results now opens with each team\'s pick count, position construction, first-round selection, and a direct path into the chronological Pick List.',
          demoMode: 'draft-results',
          demoWhen: { draftPhase: 'pre_draft' },
          placement: 'auto',
        }],
      },
      {
        id: 'responsive-display-settings',
        name: 'Display settings',
        description: 'Choose Compact, Comfortable, or Large sizing while keeping browser zoom and system scaling available.',
        steps: [{
          route: null,
          anchor: '[data-tour="display-settings"]',
          anchorMobile: '[data-tour="app-menu"]',
          title: 'Choose your display size',
          body: 'Open Display to choose Compact, Comfortable, or Large type, controls, and spacing. Your preference stays on this device, and browser zoom still works normally.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '8.4.0',
    title: 'Live Scoring & NFL Scores',
    features: [
      {
        id: 'statistics-scores-beta',
        name: 'Statistics Scores (Beta)',
        description: 'Follow provider-backed NFL scores while regular-season archive coverage continues to expand.',
        steps: [{
          route: { activeTab: 'statistics', statisticsView: 'scores' },
          anchor: '[data-tour="statistics-view-scores"]',
          anchorMobile: null,
          title: 'Statistics Scores · Beta',
          body: 'Real preseason scores are available now, with more game and season coverage on the way.',
          placement: 'auto',
        }],
      },
      {
        id: 'fantasy-live-alpha',
        name: 'Fantasy Live (Alpha)',
        description: 'Replay Sleeper matchups with live scoring, win probability, scoring plays, and player context.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'matchups' },
          anchor: '[data-tour="matchup-live-layer"]',
          anchorMobile: null,
          title: 'Fantasy Live · Alpha',
          body: 'Follow live fantasy matchups with scores from Sleeper. This early preview will keep improving as more in-season data becomes available.',
          placement: 'auto',
        }],
      },
      {
        id: 'fantasy-scoring-blueprint',
        name: 'Fantasy Scoring Blueprint',
        description: 'Understand your league rules through an accurate summary, position strengths, and real-game scoring examples.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'scoring' },
          anchor: '[data-tour="companion-view-scoring"]',
          anchorMobile: null,
          title: 'Your Scoring Blueprint',
          body: 'Scoring now separates offense, kicking, team defense, and special teams, surfaces reception premiums, and itemizes how your league rules score real performances.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '8.5.0',
    title: 'Fantasy & Draft Context',
    features: [
      {
        id: 'fantasy-draft-context',
        name: 'Fantasy and Draft context',
        description: 'See injury availability and roster context while preparing your team, with keeper labels when your league uses keepers and managers have set them.',
        steps: [
          {
            route: { activeTab: 'fantasy', companionView: 'rosters' },
            anchor: '[data-tour="companion-view-roster"]',
            anchorMobile: null,
            title: 'More context in Fantasy',
            body: 'Roster rows keep platform-provided injury availability visible. If your league is a keeper league, keepers are marked here once the respective manager sets them.',
            placement: 'auto',
          },
          {
            route: { activeTab: 'draft', draftView: 'war-room' },
            anchor: '[data-tour="tab-draft"]',
            anchorMobile: null,
            title: 'More context for Draft decisions',
            body: 'Draft tools keep injury status and roster eligibility close to the decisions you are making. Keeper labels appear only when your league and managers have provided them.',
            placement: 'auto',
          },
        ],
      },
    ],
  },
  {
    version: '8.6.0',
    title: 'Live Play-by-Play',
    features: [
      {
        id: 'fantasy-live-alpha-playback',
        name: 'Fantasy Live (Alpha)',
        description: 'Follow each fantasy matchup through a clearer scoring feed, focused filters, and animated play replays.',
        supersedes: ['fantasy-live-alpha'],
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'matchups' },
          anchor: '[data-tour="matchup-live-layer"]',
          anchorMobile: null,
          title: 'Fantasy Live · Alpha',
          body: 'Follow your matchup as it happens, filter the scoring feed, and expand a play to replay the action with your team\'s fantasy impact and every rostered contributor.',
          placement: 'auto',
        }],
      },
      {
        id: 'statistics-scores-beta-current',
        name: 'Statistics Scores (Beta)',
        description: 'Track provider-backed NFL scores, live game context, and expanding game-detail coverage in one season board.',
        supersedes: ['statistics-scores-beta'],
        steps: [{
          route: { activeTab: 'statistics', statisticsView: 'scores' },
          anchor: '[data-tour="statistics-view-scores"]',
          anchorMobile: null,
          title: 'Statistics Scores · Beta',
          body: 'Open Scores for provider-backed NFL results, live possession and latest-play context, plus game drilldowns when detailed coverage is available.',
          placement: 'auto',
        }],
      },
      {
        id: 'statistics-scores-play-by-play',
        name: 'Statistics Scores play-by-play',
        description: 'Open a game drilldown to read its drives, inspect each play, and replay a drive snap by snap.',
        steps: [{
          route: { activeTab: 'statistics', statisticsView: 'scores' },
          anchor: '[data-tour="statistics-scores-play-by-play"]',
          anchorMobile: null,
          title: 'Play-by-play, drive by drive',
          body: 'This tour preview opens Play-by-Play with normalized descriptions and field position. Expand the drive, then choose Play drive to replay every snap in sequence.',
          demoMode: 'statistics-scores-play-by-play',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '8.7.0',
    title: 'Draft Sync Across Devices',
    features: [
      {
        id: 'draft-sync-across-devices',
        name: 'Draft Sync across devices',
        description: 'Pair your devices to keep War Room and Draft Board plans available wherever you draft.',
        requiresCapability: 'draftSync',
        steps: [{
          route: { activeTab: 'draft', draftView: 'war-room' },
          anchor: '[data-tour="draft-sync"]',
          anchorMobile: '[data-tour="app-menu"]',
          title: 'Keep your draft plan in sync',
          body: 'Open Draft Sync from Draft tools to pair another device with a one-time code. Your War Room and Draft Board plan stays available across devices, while local work remains available if the server is offline.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '8.8.0',
    title: 'Prediction Sharing & Device Sync',
    features: [
      {
        id: 'prediction-share-cards',
        name: 'Prediction Share Cards',
        description: 'Turn your season call into a polished Standings, Division Winners, Playoff Seeding, or Full Bracket card.',
        steps: [{
          route: { activeTab: 'predictions', seasonView: 'predictions' },
          anchor: '[data-tour="prediction-share-card"]',
          anchorMobile: '[data-tour="prediction-share-card"]',
          title: 'Create a share card',
          body: 'Open Create Share Card anytime. Choose the card first, then its title, canvas, and theme; the studio explains any picks still needed.',
          placement: 'auto',
        }],
      },
      {
        id: 'prediction-share-links',
        name: 'Shareable links and QR codes',
        description: 'Send a validated prediction snapshot without requiring recipients to sign in.',
        steps: [{
          route: { activeTab: 'predictions', seasonView: 'predictions' },
          anchor: '[data-tour="prediction-share-card"]',
          anchorMobile: '[data-tour="prediction-share-card"]',
          title: 'Share a portable snapshot',
          body: 'Open a share card to copy a compact link or QR code. Recipients can inspect it before choosing whether to apply the picks locally.',
          placement: 'auto',
        }],
      },
      {
        id: 'prediction-device-sync',
        name: 'Device Sync for Predictions',
        description: 'Optionally pair devices to keep one prediction plan current across them.',
        requiresCapability: 'draftSync',
        steps: [{
          route: { activeTab: 'predictions', seasonView: 'predictions' },
          anchor: '[data-tour="prediction-device-sync"]',
          anchorMobile: '[data-tour="app-menu"]',
          title: 'Keep predictions in sync',
          body: 'Open Device Sync to pair another device with a one-time code. Your local picks stay responsive while paired devices receive updates.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.0.0',
    title: 'Fantasy Intelligence & Visual Overhaul',
    features: [
      {
        id: 'fantasy-injuries',
        name: 'Fantasy Injuries',
        description: 'Review rostered availability concerns with optional weekly designation evidence and filters that keep fantasy and NFL context together.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'injuries' },
          anchor: '[data-tour="companion-view-injuries"]',
          anchorMobile: null,
          title: 'Open Fantasy Injuries',
          body: 'Injuries collects your rostered availability concerns in one place. Filter by fantasy team, position, NFL team, or player, then expand a row for the evidence available for that week.',
          placement: 'auto',
        }],
      },
      {
        id: 'fantasy-matchup-drilldowns',
        name: 'Fantasy Matchup drilldowns',
        description: 'Move from a weekly matchup into player comparisons, scoring detail, projections, opponent difficulty, and manager rivalry context.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'matchups' },
          anchor: '[data-tour="companion-view-matchup"]',
          anchorMobile: null,
          title: 'Explore Matchup detail',
          body: 'Open Matchups to compare the weekly slate, inspect a player for scoring and opponent context, and use the matchup preview for a deeper read on the rivalry and forecast.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.0.2',
    title: 'Fantasy Schedule',
    features: [
      {
        id: 'fantasy-schedule',
        name: 'Fantasy Schedule (Beta)',
        description: 'See every league pairing for the season by week or by team, with byes, upcoming weeks, and rematches, and jump into any week\'s Matchup.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'schedule' },
          anchor: '[data-tour="companion-view-schedule"]',
          anchorMobile: null,
          title: 'Open Fantasy Schedule',
          body: 'Schedule lays out the whole season. View every league pairing week by week, or pick one team to follow its path, then open any week to jump straight into that Matchup.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.1.0',
    title: 'Global Search & NFL Matchup Intelligence',
    features: [
      {
        id: 'global-search',
        name: 'Global Search',
        description: 'Find players, teams, games, fantasy rosters, app views, and commands from anywhere, with supported questions answered inline.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'matchups' },
          anchor: '[data-tour="global-search"]',
          anchorMobile: null,
          title: 'Search GridShift',
          body: 'Press Cmd/Ctrl+K or open Search to find players, NFL teams, games, fantasy rosters, app views, and commands. Try a supported stats or standings question for an inline answer.',
          placement: 'auto',
        }],
      },
      {
        id: 'fantasy-stat-accuracy',
        name: 'Fantasy stat accuracy',
        description: 'Keep Heatmap stat views and team-wide Defense totals consistent with the selected stats and underlying game production.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'heatmap' },
          anchor: '[data-tour="companion-view-heatmap"]',
          anchorMobile: null,
          title: 'Keep Fantasy stat totals consistent',
          body: 'QB Sacks Taken and INTs Thrown now stay selected in the Heatmap route and shared links. Defense and Heatmap team totals also count passing production once.',
          placement: 'auto',
        }],
      },
      {
        id: 'nfl-matchup-drilldown',
        name: 'NFL matchup drill-in',
        description: 'Open a scheduled game for pregame comparison, live context, and a final review of the matchup.',
        steps: [{
          route: { activeTab: 'statistics', statisticsView: 'schedule', statisticsScheduleMode: 'week' },
          anchor: '[data-tour="statistics-view-schedule"]',
          anchorMobile: null,
          title: 'Open an NFL matchup',
          body: 'In Statistics Schedule, view games by week or by team and open a regular-season matchup to compare the teams, follow the game, or review the final result.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.2.0',
    title: 'Heatmap Matchups & Rankings Filters',
    features: [
      {
        id: 'heatmap-future-matchups',
        name: 'Heatmap future matchups',
        description: 'See upcoming opponents and open matchup details with active players measured by the selected stat.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'heatmap' },
          anchor: '[data-tour="heatmap-future-opponents-filters"]',
          anchorMobile: null,
          title: 'Explore upcoming matchups',
          body: 'Open Heatmap filters to show upcoming opponents across the season. Select a future matchup to review active players and their totals or per-game averages for the chosen stat.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.2.1',
    title: 'Heatmap Sorting & Rankings Waivers',
    features: [
      {
        id: 'rankings-waivers',
        name: 'Waivers in Rankings',
        description: 'Find free agents with projected points and the unrostered-only filter in Rankings.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'rankings', rankingsSort: 'projected', rankingsUnrosteredOnly: true },
          anchor: '[data-tour="rankings-waiver-filters"]',
          anchorMobile: null,
          title: 'Waiver tools are in Rankings',
          body: 'Your waiver tools are still here. Open Filters, then choose Unrostered Only to see free agents. Projected Points helps sort them for waiver decisions.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.3.0',
    title: 'Dashboards & Live Matchups',
    features: [
      {
        id: 'statistics-player-dashboard',
        name: 'Player dashboard',
        description: 'Open any player for a play-by-play dashboard built for their position, with fantasy points under your league scoring.',
        steps: [{
          route: { activeTab: 'statistics', statisticsView: 'player', statisticsPlayerId: '3139477', statisticsPlayerSlug: 'patrick-mahomes' },
          anchor: '[data-tour="statistics-player-dashboard-tabs"]',
          anchorMobile: null,
          title: 'Explore a player season',
          body: 'Each player opens on an Overview, with tabs for their position and Every play. Seasons keeps the season-by-season stats and career rows.',
          placement: 'auto',
        }],
      },
      {
        id: 'statistics-team-dashboard',
        name: 'Team dashboard',
        description: 'See a team\'s results, scoring, leaders, depth chart, standings, and league ranks in one place.',
        steps: [{
          route: { activeTab: 'statistics', statisticsView: 'team', statisticsTeamId: 'KC' },
          anchor: '[data-tour="statistics-team-dashboard-tabs"]',
          anchorMobile: null,
          title: 'Dive into a team season',
          body: 'Pick a season, then switch between Season, Players, Depth, and League. Players opens with the position leaders; Depth holds the current depth chart.',
          placement: 'auto',
        }],
      },
      {
        id: 'matchups-live-layer',
        name: 'Fantasy Live in Matchups',
        description: 'Replay your matchup, follow win chance, and browse scoring plays right in Matchups.',
        supersedes: ['fantasy-live-alpha', 'fantasy-live-alpha-playback'],
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'matchups' },
          anchor: '[data-tour="matchup-live-layer"]',
          anchorMobile: null,
          title: 'Fantasy Live is in Matchups',
          body: 'When live scoring is on for your league, a replay bar, a win chance chart, and a Scoring plays tab appear here once your starters kick off. Drag the replay bar or choose a play to see the matchup at that moment.',
          placement: 'auto',
        }],
      },
      {
        id: 'matchups-team-scoring-drilldown',
        name: 'Team scoring drilldown',
        description: 'Open a team score to see where its points come from.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'matchups' },
          anchor: '[data-tour="matchup-team-scoring"]',
          anchorMobile: null,
          title: 'See where the points come from',
          body: 'Choose a team score to break it down by lineup spot and scoring category. Before kickoff it shows the projection, during games the points so far, and once final what beat or missed the projection.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.4.0',
    title: 'Smarter Search',
    features: [
      {
        id: 'search-does-more',
        name: 'Search does more',
        description: 'Search remembers what you looked for, compares two players or teams, shows live scores, acts on results, and answers questions about your league\'s history.',
        supersedes: ['global-search'],
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'matchups' },
          anchor: '[data-tour="global-search"]',
          anchorMobile: null,
          title: 'Search does more',
          body: 'Press Cmd/Ctrl+K or open Search. Your recent searches and starters wait before you type. Try "jsn vs kupp", "bills score", or "champions", and press → on a result for Trade, Roster, or Matchup.',
          placement: 'auto',
        }],
      },
      {
        id: 'matchup-player-cards',
        name: 'Matchup player cards',
        description: 'Every matchup card shows the player\'s position, game, and stat line, or kickoff before the game starts.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'matchups' },
          anchor: '[data-tour="matchup-player-card"]',
          anchorMobile: null,
          title: 'Matchup player cards',
          body: 'Each starter shows their position, their game with the live clock or final score, and their stat line once it kicks off.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.4.6',
    title: 'Heatmap Player Details',
    features: [
      {
        id: 'heatmap-player-details',
        name: 'Heatmap player details',
        description: 'Open a Heatmap matchup to see season game logs or how a player scored in a completed game.',
        steps: [
          {
            route: { activeTab: 'fantasy', companionView: 'heatmap', heatmapFutureOpponents: '1' },
            anchor: '[data-tour="heatmap-drilldown-example"]',
            heatmapExample: 'upcoming',
            title: 'Scout an upcoming matchup',
            body: 'Select an upcoming opponent and expand a player to see season points, snap percentages, weekly stats, and inactive weeks.',
            placement: 'auto',
          },
          {
            route: { activeTab: 'fantasy', companionView: 'heatmap', heatmapFutureOpponents: '0' },
            anchor: '[data-tour="heatmap-drilldown-example"]',
            heatmapExample: 'completed',
            title: 'Review a completed matchup',
            body: 'Select a completed week and expand a player to see which stats earned their fantasy points in that game.',
            placement: 'auto',
          },
        ],
      },
    ],
  },
  {
    version: '9.4.7',
    title: 'Report a Bug',
    features: [
      {
        id: 'report-a-bug',
        name: 'Report a bug',
        description: 'Open GridShift\'s GitHub issue form straight from the sidebar.',
        steps: [{
          route: null,
          anchor: '[data-tour="report-bug"]',
          anchorMobile: '[data-tour="app-menu"]',
          title: 'Report a bug',
          body: 'Spot something wrong? Use the bug icon in the sidebar, or in the app menu on a phone, to file it on GitHub.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.5.0',
    title: 'NFL History',
    features: [
      {
        id: 'nfl-history-2002',
        name: 'NFL history back to 2002',
        description: 'Scores and Standings go back to 2002, and team and player play-by-play pages go back to 2022.',
        steps: [{
          route: { activeTab: 'statistics', statisticsView: 'scores' },
          anchor: '[data-tour="scores-season-history"]',
          anchorMobile: null,
          title: 'NFL history back to 2002',
          body: 'Use the Season menu to see scores and standings from past seasons back to 2002. Team and player pages go back to 2022.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.6.0',
    title: 'Playoff Picture',
    features: [
      {
        id: 'statistics-playoff-picture',
        name: 'Playoff Picture',
        description: 'See the playoff seeds and bracket as if the regular season ended today.',
        steps: [{
          route: { activeTab: 'statistics', statisticsView: 'playoffs' },
          anchor: '[data-tour="statistics-playoffs"]',
          anchorMobile: null,
          title: 'Playoff Picture',
          body: 'See each conference\'s seven seeds and the bracket as if the season ended today. A lock marks a clinched seed, and teams still in the race are listed below.',
          placement: 'auto',
        }],
      },
      {
        id: 'standings-playoff-marks',
        name: 'Seeds and clinch marks in Standings',
        description: 'The division standings show playoff seeds and clinch marks once a team clinches or is eliminated.',
        steps: [{
          route: { activeTab: 'statistics', statisticsView: 'standings' },
          anchor: '[data-tour="standings-division"]',
          anchorMobile: null,
          title: 'Seeds and clinch marks',
          body: 'Once a team clinches or is eliminated, each division shows playoff seeds and marks such as z for a division title. The key below the table explains each mark.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.7.0',
    title: 'Appearance & GridShift Lite',
    features: [
      {
        id: 'display-customization',
        name: 'Display customization',
        description: 'Choose GridShift Classic or Minimal, adjust spacing, and set an accent color.',
        supersedes: ['responsive-display-settings'],
        steps: [{
          route: null,
          anchor: '[data-tour="display-settings"]',
          anchorMobile: '[data-tour="app-menu"]',
          title: 'Customize your display',
          body: 'Open Display from the sidebar or the app menu on a phone. Choose GridShift Classic or Minimal, pick Compact, Comfortable, or Large spacing, and select a preset, team, or custom accent.',
          placement: 'auto',
        }],
      },
      {
        id: 'gridshift-lite',
        name: 'GridShift Lite',
        description: 'Use a text-only scoreboard and read-only league views for rosters, matchups, and standings.',
        steps: [{
          route: { activeTab: 'statistics', statisticsView: 'scores' },
          anchor: '[data-tour="tab-statistics"]',
          title: 'Open GridShift Lite',
          body: 'Lite shows NFL scores and Sleeper league rosters, matchups, and standings in a text-only layout. Use Refresh to fetch fresh data when you need it.',
          link: { href: '/lite/', label: 'Open Lite in a new tab' },
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.8.0',
    title: 'Push Notifications',
    features: [
      {
        id: 'push-notifications',
        name: 'Push notifications',
        description: 'Get alerts for scores, turnovers, big plays, and results in the NFL games you follow and in your Sleeper matchups.',
        requiresCapability: 'push',
        steps: [{
          route: null,
          anchor: '[data-tour="notifications"]',
          anchorMobile: '[data-tour="app-menu"]',
          title: 'Turn on notifications',
          body: 'Open Notifications to choose your teams, Sleeper leagues, alert types, and quiet hours. To follow one game, tap the bell in its box score.',
          placement: 'auto',
        }],
      },
    ],
  },
  {
    version: '9.9.0',
    title: 'Playoff Leagues',
    features: [
      {
        id: 'playoff-leagues',
        name: 'Playoff Leagues (Beta)',
        description: 'Follow a Sleeper Playoff League with live round scores, the Chopped cut line, rosters, rankings, and the draft.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'matchups' },
          anchor: '[data-tour="league-switcher"]',
          anchorMobile: '[data-tour="app-menu"]',
          title: 'Add a Playoff League',
          body: 'Open Switch League, find Playoff Leagues, and paste the league ID or link from Sleeper.',
          placement: 'auto',
        }],
      },
      {
        id: 'play-insights',
        name: 'Play insights',
        description: 'See which play types each player gets, what the opponent allows on them, how receivers do in the slot and outside, and what each offense calls.',
        steps: [{
          route: { activeTab: 'fantasy', companionView: 'matchups' },
          anchor: '[data-tour="matchup-player-insights"]',
          anchorMobile: null,
          title: 'See how a player is used',
          body: 'Open a starter. When play data is available, the details show the play types they get, their role, and what this week\'s opponent allows.',
          placement: 'auto',
        }],
      },
      {
        id: 'offensive-line-grades',
        name: 'Offensive line',
        description: 'Compare pass and run blocking on team pages, in the Heatmap, and beside the opposing defense in the player details.',
        steps: [{
          route: { activeTab: 'statistics', statisticsView: 'team', statisticsTeamId: 'KC' },
          anchor: '[data-tour="statistics-team-tab-line"]',
          anchorMobile: null,
          title: 'Grade the offensive line',
          body: 'Open O-line for pass and run blocking grades, league ranks, and the usual starters with their injury status.',
          placement: 'auto',
        }],
      },
      {
        id: 'adjusted-defense',
        name: 'Adjusted defense',
        description: 'Rank all 32 defenses with a rating that corrects for the opponents they faced.',
        digestOnly: true,
        steps: [],
      },
      {
        id: 'defense-idp-charts',
        name: 'Defense and IDP charts',
        description: 'See how team defenses and IDP players score each week, and how this week\'s opponent compares.',
        digestOnly: true,
        steps: [],
      },
    ],
  },
];
