// The browser's own scoreboard read, for when the server cannot get scores.
// Returns the same shape as GET /api/lite/scores (server/liteScoresHandlers.js);
// tests/unit/liteScoresHandlers.test.mjs keeps the two equal.
import { request } from './ui.js';

const SCOREBOARD = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';

function readGame({ status, competitions }) {
  const game = competitions?.[0];
  const side = name => game?.competitors?.find(team => team.homeAway === name);
  const home = side('home');
  const away = side('away');
  if (!home || !away) return [];
  const type = status?.type ?? {};
  const paused = /HALFTIME|DELAY/i.test(type.name ?? '') || /delay/i.test(type.description ?? '');
  const state = type.completed || type.state === 'post' ? 'final'
    : type.state === 'in' || paused ? 'live' : 'upcoming';
  const score = team => state === 'upcoming' || !/^\d+$/.test(team.score ?? '') ? null : Number(team.score);
  const play = state === 'live' && !paused && game.situation;
  return [{
    home: home.team?.abbreviation ?? 'TBD',
    away: away.team?.abbreviation ?? 'TBD',
    homeScore: score(home),
    awayScore: score(away),
    state,
    status: /HALFTIME/i.test(type.name ?? '') ? 'Halftime' : type.shortDetail ?? type.detail ?? '',
    detail: (play && (play.shortDownDistanceText ?? play.downDistanceText))
      || (game.broadcasts ?? []).flatMap(item => item.names ?? []).join(' / '),
  }];
}

export function readScoreboard(scoreboard) {
  return {
    week: scoreboard.week?.number ?? null,
    updatedAt: new Date().toISOString(),
    games: scoreboard.events.flatMap(readGame),
  };
}

export const espnScores = async () => readScoreboard(await request(SCOREBOARD, { credentials: 'omit' }));
