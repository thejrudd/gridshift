# GridShift

**Your NFL season and Sleeper fantasy league, in one place.**

Plan the season, follow your matchups, prepare for your draft, and explore the numbers behind every game. GridShift is free, open source, ad-free, and self-hostable.

[Get started](#get-started) · [Features](#what-you-can-do) · [Compatibility](#compatibility-and-data) · [Self-hosting guide](docs/Self-Hosting.md) · [Roadmap](#roadmap)

## What you can do

- **Customize your display.** Choose Classic or Minimal with your preferred spacing, accent and color mode.
- **Save data with [GridShift Lite](https://gridshiftapp.com/lite/).** Read NFL scores, matchups, rosters and standings in a text-only view with manual refresh.

- **Follow your fantasy league.** Connect a Sleeper league to explore rosters, scoring, weekly matchups, schedules, standings with a live playoff bracket, league history, and trade tools.
- **Follow a Playoff League (Beta).** Add a Sleeper Playoff Points or Playoff Chopped league for live scores, the cut line, rosters, rankings, and the draft.
- **See the story behind a matchup.** Compare projections and game context. Fantasy Live (Alpha) adds scoring plays, a replay bar, and win chance for enabled leagues with the required data access.
- **Prepare for draft day.** Use the Draft Assistant (Beta) for rankings, a draft board, and team blueprints; explore prospects and comparisons in Scout (Beta).
- **Plan the NFL season.** Pick game outcomes, project standings and playoff seeds, and share your predictions.
- **Explore football data.** Browse schedules, standings, the playoff picture, player and team profiles, game logs, and scores, with seasons back to 2002 and retired player careers. Statistics Scores (Beta) includes additional game detail when the required data is available.
- **Get push notifications.** Follow NFL teams, single games, and your Sleeper matchups with alerts for scores, big plays, and results, on the hosted app.
- **Make it yours.** Choose a favorite-team theme, dark mode, and display size; install the app as a PWA or export and restore predictions.

## Get started

To run GridShift locally, install [Node.js](https://nodejs.org/) 20.19+ or 22.12+ (excluding Node 21), and Git, then run:

```bash
git clone https://github.com/thejrudd/gridshift.git
cd gridshift
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The development command starts the app and its local API sidecar. Some features use external data sources and need an internet connection.

For a production build, run `npm run build`; the output is written to `dist/`. For Docker, optional data providers, and server configuration, see the [self-hosting guide](docs/Self-Hosting.md). The included Compose file is configured for a Cloudflare tunnel and requires deployment secrets.

## Compatibility and data

GridShift connects to Sleeper; support varies by feature and league format. Auction drafts are not yet supported by Draft Assistant, and extra matchups against the league median are not yet included in weekly results, standings, or playoff seeding. FAAB transfers are recognized in trade and history flows, but FAAB does not have a numeric trade value.

BALLDONTLIE is optional. Core predictions and many Sleeper league tools work without its key, while Fantasy Live, push notifications, and some statistics and play-by-play features require appropriate data access. Without it, some player and team dashboard tabs can incorrectly report that there are no finished games. Availability depends on data coverage and account capabilities. See the [feature availability matrix](docs/Self-Hosting.md#self-hosting-without-balldontlie) for details.

## Roadmap

- **Next — Opponent injuries** — In Fantasy Injuries, see who each rostered player faces this week and how the opposing unit's injuries change that matchup.
- Bug fixes continue alongside every release.

## What's New

- **v9.9.0 — Playoff Leagues.** Follow a Sleeper Playoff League (Beta) with live scores and the Chopped cut line. Players get play type and role insights, and teams get offensive line grades and an Adjusted defense rating. Scores, alerts, and fantasy weeks now work through the NFL playoffs. See the [changelog](CHANGELOG.md) for details and history.

## Privacy, license, and more

GridShift is available under the [MIT License](LICENSE). See the [Privacy Policy](PRIVACY.md) for browser storage, connected services, and optional hosted features.

- [Self-hosting and configuration](docs/Self-Hosting.md)
- [Changelog](CHANGELOG.md)
- [Project principles, technology, and structure](docs/Project%20Reference.md)
- [Report an issue](https://github.com/thejrudd/gridshift/issues)
