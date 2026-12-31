// Push alert classification: game-state changes, play kinds, game windows,
// and starter alerts. See docs/Push Notifications.md.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildGameStateNflEvents,
  buildMatchupSummaryAlert,
  buildPlayNflAlert,
  buildStarterPlayAlert,
  describeGame,
  detectGameStateEvents,
  gameUrl,
  groupGameWindows,
  prepareGamePlays,
} from '../../server/pushEvents.js';

const KICKOFF = Date.parse('2026-12-20T18:00:00.000Z');

function rawGame(overrides = {}) {
  return {
    id: 7001,
    season: 2026,
    week: 16,
    date: new Date(KICKOFF).toISOString(),
    home_team: { abbreviation: 'ATL' },
    visitor_team: { abbreviation: 'NO' },
    home_team_score: 0,
    visitor_team_score: 0,
    status: 'Scheduled',
    ...overrides,
  };
}

function play(id, fields) {
  return { id, period: 1, clock_display: '10:00', home_score: 0, away_score: 0, ...fields };
}

test('kickoff, each watched quarter end, halftime once, and the final', () => {
  const scheduled = describeGame(rawGame());
  const live1 = describeGame(rawGame({ status: '10:00 - 1st', period: 1 }));
  const live2 = describeGame(rawGame({ status: '12:00 - 2nd', period: 2, home_team_score: 7 }));
  const half = describeGame(rawGame({ status: 'Halftime', period: 2, home_team_score: 7 }));
  const live3 = describeGame(rawGame({ status: '14:00 - 3rd', period: 3, home_team_score: 7 }));
  const final = describeGame(rawGame({ status: 'Final', period: 4, home_team_score: 24, visitor_team_score: 17 }));

  let memory = {};
  const steps = [[scheduled, live1], [live1, live2], [live2, half], [half, live3], [live3, final]].map(([prev, next]) => {
    const result = detectGameStateEvents(prev, next, memory);
    memory = result.memory;
    return result.events;
  });

  assert.deepEqual(steps[0], [{ kind: 'kickoff' }]);
  assert.deepEqual(steps[1], [{ kind: 'quarter', period: 1, halftime: false }]);
  assert.deepEqual(steps[2], [{ kind: 'quarter', period: 2, halftime: true }]);
  assert.deepEqual(steps[3], [], 'the 2→3 change after halftime does not announce halftime again');
  assert.deepEqual(steps[4], [{ kind: 'final', overtime: false }]);

  const [finalAlert] = buildGameStateNflEvents(final, steps[4][0]);
  assert.equal(finalAlert.type, 'nfl.final');
  assert.equal(finalAlert.title, 'NO 17, ATL 24 · Final');
  assert.match(finalAlert.line, /ATL win 24–17/);
  assert.match(finalAlert.url, /\/statistics\/scores\?.*game=7001/);
});

test('a first sighting mid-game announces nothing late', () => {
  const live3 = describeGame(rawGame({ status: '14:00 - 3rd', period: 3 }));
  assert.deepEqual(detectGameStateEvents(null, live3, {}).events, []);
});

test('plays classify as scores, turnovers, and big plays from score change and text', () => {
  const game = describeGame(rawGame({ status: '1st', period: 1 }));
  const rows = [
    play('p1', { type_slug: 'rush', team: { abbreviation: 'ATL' }, text: 'B.Robinson right end to NO 30 for 32 yards (D.Davis).', stat_yardage: 32, start_down: 1 }),
    play('p2', { type_slug: 'rushing-touchdown', team: { abbreviation: 'ATL' }, text: 'B.Robinson up the middle for 30 yards, TOUCHDOWN.', stat_yardage: 30, scoring_play: true, home_score: 6 }),
    play('p3', { type_slug: 'extra-point-good', team: { abbreviation: 'ATL' }, text: 'Y.Koo extra point is GOOD.', scoring_play: true, home_score: 7 }),
    play('p4', { type_slug: 'pass-interception', team: { abbreviation: 'ATL' }, text: 'D.Carr pass deep left intended for C.Olave INTERCEPTED by J.Bates at ATL 20. J.Bates to ATL 25 for 5 yards.', start_down: 2, home_score: 7 }),
    play('p5', { type_slug: 'sack', team: { abbreviation: 'NO' }, text: 'M.Penix sacked at ATL 18 for -7 yards (C.Granderson).', stat_yardage: -7, start_down: 3, home_score: 7 }),
    play('p6', { type_slug: 'field-goal-good', team: { abbreviation: 'NO' }, text: 'B.Grupe 52 yard field goal is GOOD, Center-Z.Wood, Holder-M.Dickson.', scoring_play: true, home_score: 7, away_score: 3 }),
    play('p7', { type_slug: 'rush', team: { abbreviation: 'NO' }, text: 'A.Kamara left tackle to ATL 10 for 40 yards. PENALTY on NO-T.Penning, Offensive Holding, 10 yards, NO PLAY.', stat_yardage: 40, home_score: 7, away_score: 3 }),
  ];
  const alerts = prepareGamePlays(rows, game).map((item) => buildPlayNflAlert(game, item).alert);
  const byId = Object.fromEntries(prepareGamePlays(rows, game).map((item, index) => [item.play.id, alerts[index]]));

  assert.deepEqual(byId.p1.types, ['nfl.bigPlay']);
  assert.match(byId.p1.line, /^32-yard run\./);
  assert.deepEqual(byId.p2.types, ['nfl.score', 'nfl.bigPlay']);
  assert.match(byId.p2.line, /^Touchdown, ATL\./);
  assert.equal(byId.p2.title, 'NO 0, ATL 6 · Q1 10:00');
  assert.equal(byId.p3, null, 'an extra point alone is not an alert');
  assert.deepEqual(byId.p4.types, ['nfl.turnover']);
  assert.match(byId.p4.line, /^Interception/);
  assert.deepEqual(byId.p5.types, ['nfl.bigPlay']);
  assert.match(byId.p5.line, /^Sack on 3rd down/);
  assert.deepEqual(byId.p6.types, ['nfl.score', 'nfl.bigPlay']);
  assert.match(byId.p6.line, /^Field goal, NO\./);
  assert.equal(byId.p7, null, 'a play a penalty wiped out is not a big play');
});

test('a fumble recovered by the other team is a turnover', () => {
  const game = describeGame(rawGame({ status: '2nd', period: 2 }));
  const rows = [play('f1', {
    type_slug: 'fumble-recovery-opponent',
    team: { abbreviation: 'NO' },
    text: 'B.Robinson up the middle to ATL 40 for 2 yards. FUMBLES (D.Davis), RECOVERED by NO-P.Werner at ATL 41.',
    start_down: 1,
  })];
  const [item] = prepareGamePlays(rows, game);
  assert.deepEqual(buildPlayNflAlert(game, item).alert.types, ['nfl.turnover']);
});

test('game windows cluster kickoffs within an hour; prime-time games stand alone', () => {
  const at = (iso, id, home, away, status = 'Final') => describeGame({
    id, date: iso, status, home_team: { abbreviation: home }, visitor_team: { abbreviation: away },
  });
  const windows = groupGameWindows([
    at('2026-12-20T18:00:00Z', 1, 'ATL', 'NO'),
    at('2026-12-20T18:00:00Z', 2, 'DAL', 'PHI'),
    at('2026-12-20T21:05:00Z', 3, 'SF', 'SEA'),
    at('2026-12-20T21:25:00Z', 4, 'KC', 'LV', '3rd'),
    at('2026-12-21T01:20:00Z', 5, 'GB', 'CHI', 'Scheduled'),
  ]);
  assert.equal(windows.length, 3);
  assert.deepEqual(windows[0].gameIds, ['1', '2']);
  assert.equal(windows[0].final, true);
  assert.deepEqual(windows[1].gameIds, ['3', '4']);
  assert.equal(windows[1].final, false);
  assert.equal(windows[2].standalone, true);
});

test('starter alerts map to score, turnover, and big-play types, and the opponent type', () => {
  const base = { leagueId: '99', rosterId: '3', week: 16, playerName: 'Bijan Robinson', leagueName: 'Dynasty' };
  const event = { sharedPlayId: 'p2', playerId: '9509', gameId: '7001', kind: 'td', pts: 9.1, desc: 'Bijan Robinson 30-yard touchdown run.' };
  const mine = buildStarterPlayAlert({ ...base, event, classified: { score: { kind: 'Touchdown' } }, side: 'mine' });
  assert.equal(mine.type, 'fantasy.starterScore');
  assert.equal(mine.line, 'Bijan Robinson +9.1 pts: Bijan Robinson 30-yard touchdown run.');
  assert.equal(mine.playKey, '7001:p2');
  const theirs = buildStarterPlayAlert({ ...base, event, classified: { score: { kind: 'Touchdown' } }, side: 'opponent' });
  assert.equal(theirs.type, 'fantasy.opponent');
  const turnover = buildStarterPlayAlert({ ...base, event: { ...event, kind: 'to', pts: -2 }, classified: { turnover: { kind: 'Interception' } }, side: 'mine' });
  assert.equal(turnover.type, 'fantasy.starterTurnover');
  assert.match(turnover.line, /-2 pts/);
  const big = buildStarterPlayAlert({ ...base, event: { ...event, kind: 'rec', pts: 6.4 }, classified: {}, side: 'mine' });
  assert.equal(big.type, 'fantasy.starterBigPlay', 'a single play worth 6+ points is a big play');
  assert.equal(buildStarterPlayAlert({ ...base, event: { ...event, kind: 'rush', pts: 1.2 }, classified: {}, side: 'mine' }), null);
});

test('matchup summaries say leading, trailing, win, or loss', () => {
  const update = buildMatchupSummaryAlert({
    type: 'fantasy.windowUpdate', leagueId: '1', leagueName: 'Home', rosterId: '2', week: 16,
    myPoints: 88.4, opponentPoints: 80, opponentName: 'Rivals', windowId: 'w-1', playersLeft: { mine: 2, theirs: 3 },
  });
  assert.match(update.line, /^Leading 88\.40–80\.00 vs Rivals · Players left: you 2, them 3$/);
  const final = buildMatchupSummaryAlert({ type: 'fantasy.matchupFinal', leagueId: '1', rosterId: '2', week: 16, myPoints: 70, opponentPoints: 99 });
  assert.match(final.line, /^Loss 70\.00–99\.00/);
  assert.equal(final.key, 'fantasy.matchupFinal:1:2:16');
});

test('a playoff alert opens its round, never the regular week with the same number', () => {
  const url = (week, postseason) => gameUrl(describeGame(rawGame({ week, postseason })));
  assert.deepEqual([1, 2, 3, 4, 5].map((week) => url(week, true)), ['wc', 'div', 'conf', 'sb', 'sb']
    .map((round) => `/statistics/scores?season=2026&phase=regular&week=${round}&game=7001`));
  assert.equal(url(1, false), '/statistics/scores?season=2026&phase=regular&week=1&game=7001');
});
