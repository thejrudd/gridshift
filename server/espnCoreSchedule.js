import { ESPN_NFL_TEAM_IDS } from './nflTeamStatsHandlers.js';
import { createUpstreamClient } from './playerDataUpstream.js';
import { ESPN_CORE } from '../src/utils/espnPlayerFetch.js';

// Kickoff times and broadcasters from ESPN's core API. The scoreboard host can
// refuse the server's network while this host still answers it. There is no
// list with the details in it, so each game takes one request, plus one for its
// broadcasters once its time is set. The upstream client spaces the requests and
// stops them if this host refuses too.

const TEAM_BY_ESPN_ID = new Map(Object.entries(ESPN_NFL_TEAM_IDS).map(([team, id]) => [String(id), team]));

async function readJson(request, url) {
  const response = await request(url, { background: true });
  if (!response.ok) throw new Error(`ESPN schedule returned ${response.status}.`);
  return response.json();
}

/**
 * One game in the scoreboard's event shape, so the schedule merge can read it.
 * A kickoff time still counts when its broadcasters fail to load, but the game
 * is then not confirmed and is asked for again.
 */
async function loadEvent(request, eventId) {
  const event = await readJson(request, `${ESPN_CORE}/events/${eventId}?lang=en&region=us`);
  const competition = event?.competitions?.[0];
  if (!competition) throw new Error(`ESPN has no details for game ${eventId}.`);
  const timeValid = (competition.timeValid ?? event.timeValid) !== false;
  let confirmed = true;
  let broadcasts = null;
  if (timeValid) {
    try {
      broadcasts = await readJson(request, `${ESPN_CORE}/events/${eventId}/competitions/${eventId}/broadcasts?lang=en&region=us`);
    } catch {
      confirmed = false;
    }
  }
  const names = (broadcasts?.items ?? [])
    .filter((item) => !item?.market?.type || item.market.type === 'National')
    .map((item) => item?.media?.shortName ?? item?.media?.name)
    .filter(Boolean);
  return {
    confirmed,
    event: {
      id: String(event.id),
      date: event.date,
      competitions: [{
        timeValid,
        broadcasts: [{ names }],
        competitors: (competition.competitors ?? []).map(({ id, homeAway }) => ({
          id,
          homeAway,
          team: { abbreviation: TEAM_BY_ESPN_ID.get(String(id)) },
        })),
      }],
    },
  };
}

/** Resolves to the games that answered and the ESPN ids that are confirmed. */
export function createEspnCoreScheduleLoader({ request = createUpstreamClient().request } = {}) {
  return async function loadGames(games) {
    const results = await Promise.allSettled(games.map(({ espnEventId }) => loadEvent(request, espnEventId)));
    const answers = results.flatMap(({ value }) => (value ? [value] : []));
    if (!answers.length) throw results[0].reason;
    return {
      scoreboard: { events: answers.map(({ event }) => event) },
      confirmedIds: answers.filter(({ confirmed }) => confirmed).map(({ event }) => event.id),
    };
  };
}
