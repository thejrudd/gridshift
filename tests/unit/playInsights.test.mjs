import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlayInsightsService } from '../../server/playInsightsService.js';
import { createTeamSeasonRouter } from '../../server/teamSeasonHandlers.js';
import {
  buildAdjustedRatings,
  buildPlayInsights,
  buildPlayMix,
  classifyGame,
  classifyPlay,
  isSuccess,
  peopleFromBox,
  playStats,
} from '../../src/utils/playTypes/playTypeModel.js';
import {
  adjustedDefenseFor,
  buildPlayProfile,
  buildUsageFacts,
  describeDefenseRank,
  findPlayProfilePlayer,
  rankAdjusted,
} from '../../src/utils/playTypes/playProfile.js';
import { playersInReceiverRole, rankAllowedToReceiverRole, receiverRole } from '../../src/utils/playTypes/receiverRole.js';

const TEAMS = { homeTeam: 'BUF', awayTeam: 'DEN' };
const BUF = { abbreviation: 'BUF' };
const DEN = { abbreviation: 'DEN' };
let nextId = 1;
const play = (text, extra = {}) => ({
  id: nextId++, type_slug: 'pass-reception', text, team: BUF, start_down: 1, start_distance: 10, start_yards_to_endzone: 60, participants: [], ...extra,
});
const classify = (text, extra) => classifyPlay(play(text, extra), TEAMS);

test('classifies passes, sacks, scrambles, and runs from the play text', () => {
  const deep = classify('(No Huddle, Shotgun) J.Allen pass deep middle to K.Shakir to DEN 30 for 30 yards (P.Surtain).');
  assert.deepEqual([deep.type, deep.middle, deep.gun, deep.noHuddle, deep.complete, deep.yards, deep.offense, deep.defense], ['deep', true, true, true, true, 30, 'BUF', 'DEN']);
  assert.equal(classify('J.Allen pass incomplete short right to K.Shakir [N.Bonitto].').hit, true);
  assert.equal(classify('(Shotgun) J.Allen sacked at BUF 33 for -7 yards (N.Bonitto).').type, 'sack');
  const scramble = classify('(Shotgun) J.Allen scrambles left end to DEN 45 for 9 yards.');
  assert.deepEqual([scramble.type, scramble.pass], ['scramble', true]);
  assert.equal(classify('J.Cook up the middle to BUF 45 for 5 yards.').type, 'inside');
  assert.equal(classify('J.Cook right guard to BUF 45 for 5 yards.').type, 'inside');
  assert.equal(classify('J.Cook left tackle to BUF 45 for 5 yards.').type, 'edge');
});

test('leaves out kicks, kneels, spikes, tries, and plays that did not count', () => {
  for (const [text, extra] of [
    ['J.Allen kneels to BUF 40 for -1 yards.'],
    ['J.Allen spiked the ball to stop the clock.'],
    ['J.Allen pass short right to K.Shakir for 8 yards. PENALTY on BUF, Offensive Holding, 10 yards, enforced at BUF 40 - No Play.'],
    ['M.Prater 45 yard field goal is GOOD.', { type_slug: 'field-goal-good' }],
    ['Timeout #1 by BUF.', { type_slug: 'timeout' }],
    ['TWO-POINT CONVERSION ATTEMPT. J.Allen pass to K.Shakir is complete. ATTEMPT SUCCEEDS.', { start_down: 0 }],
  ]) assert.equal(classify(text, extra), null, text);
});

test('a touchdown keeps its own yards and ignores the try in the same text', () => {
  const run = classify('J.Cook right end for 12 yards, TOUCHDOWN. M.Prater extra point is GOOD, Center-R.Ferguson.', { type_slug: 'rushing-touchdown', start_yards_to_endzone: 12 });
  assert.deepEqual([run.type, run.touchdown, run.yards], ['edge', true, 12]);
  const failedTry = classify('J.Cook up the middle for 1 yard, TOUCHDOWN. TWO-POINT CONVERSION ATTEMPT. J.Allen pass to D.Kincaid is incomplete. ATTEMPT FAILS.', { type_slug: 'rushing-touchdown' });
  assert.deepEqual([failedTry.type, failedTry.pass], ['inside', false]);
});

test('success needs 45, 60, then 100 percent of the distance, and never a turnover', () => {
  const at = (down, distance, yards, extra = {}) => isSuccess({ down, distance, yards, ...extra });
  assert.deepEqual([at(1, 10, 5), at(1, 10, 4), at(2, 10, 6), at(2, 10, 5), at(3, 4, 4), at(3, 4, 3)], [true, false, true, false, true, false]);
  assert.equal(at(1, 10, 20, { fumbleLost: true }), false);
});

test('one play turns into the scoring engine’s weekly stat keys', () => {
  const td = classify('J.Allen pass deep left to K.Shakir for 52 yards, TOUCHDOWN.', { type_slug: 'passing-touchdown' });
  assert.deepEqual(playStats(td, 'target'), { rec_tgt: 1, rec: 1, rec_yd: 52, rec_fd: 1, rec_40p: 1, rec_td: 1, rec_td_40p: 1, rec_td_50p: 1 });
  assert.deepEqual(playStats(td, 'pass'), { pass_att: 1, pass_cmp: 1, pass_yd: 52, pass_fd: 1, pass_cmp_40p: 1, pass_td: 1, pass_td_40p: 1, pass_td_50p: 1 });
  const short = classify('J.Allen pass short left to K.Shakir for 7 yards.');
  assert.equal(playStats(short, 'target').rec_5_9, 1);
  const picked = classify('J.Allen pass short left intended for K.Shakir INTERCEPTED by P.Surtain at DEN 30. P.Surtain to DEN 45 for 15 yards.', { type_slug: 'pass-interception-return', team: DEN });
  assert.deepEqual([picked.complete, picked.yards, picked.touchdown], [false, 0, false]);
  assert.deepEqual(playStats(picked, 'target'), { rec_tgt: 1 });
  const pickSix = classify('J.Allen pass short left intended for K.Shakir INTERCEPTED by P.Surtain at DEN 30. P.Surtain for 70 yards, TOUCHDOWN.', { type_slug: 'interception-return-touchdown', team: DEN });
  assert.deepEqual(playStats(pickSix, 'pass'), { pass_att: 1, pass_inc: 1, pass_int: 1, pass_int_td: 1 });
});

test('a turnover counts against the offense that lost the ball', () => {
  // The feed lists these rows under the team that gained the ball.
  for (const [text, type_slug] of [
    ['J.Allen pass short left intended for K.Shakir INTERCEPTED by P.Surtain at DEN 30. P.Surtain to DEN 45 for 15 yards.', 'pass-interception-return'],
    ['J.Allen pass short left intended for K.Shakir INTERCEPTED by P.Surtain at DEN 30. P.Surtain for 70 yards, TOUCHDOWN.', 'interception-return-touchdown'],
    ['(Shotgun) J.Allen sacked at BUF 33 for -7 yards (N.Bonitto). FUMBLES (N.Bonitto), RECOVERED by DEN-Z.Allen at BUF 30.', 'sack-opp-fumble-recovery'],
  ]) {
    const turnover = classify(text, { type_slug, team: DEN });
    assert.deepEqual([turnover.offense, turnover.defense, turnover.intercepted || turnover.fumbleLost], ['BUF', 'DEN', true], type_slug);
  }
});

// A round robin where STR stops everyone and WEK stops no one.
const LEAGUE = ['BUF', 'DEN', 'STR', 'WEK'];
function leagueGames() {
  const games = [];
  LEAGUE.forEach((home, i) => LEAGUE.slice(i + 1).forEach((away) => {
    const plays = [];
    for (const [offense, defense] of [[home, away], [away, home]]) {
      const yards = defense === 'STR' ? 1 : defense === 'WEK' ? 12 : 5;
      for (let n = 0; n < 40; n += 1) {
        const pass = n % 2 === 0;
        plays.push(play(pass
          ? `${n % 4 ? '' : '(Shotgun) '}A.Passer pass short ${n % 4 ? 'left' : 'middle'} to B.Catcher for ${yards} yards.`
          : `C.Runner ${n % 4 === 1 ? 'up the middle' : 'left end'} for ${yards} yards.`, {
          team: { abbreviation: offense },
          participants: pass
            ? [{ player_id: `${offense}-qb`, type: 'passer' }, { player_id: `${offense}-wr`, type: 'receiver' }]
            : [{ player_id: `${offense}-rb`, type: 'rusher' }],
        }));
      }
    }
    const playerStats = [home, away].flatMap((team) => [['qb', 'QB', 'Quinn'], ['wr', 'WR', 'Wes'], ['rb', 'RB', 'Ron']].map(([slot, position, first]) => ({
      player: { id: `${team}-${slot}`, first_name: first, last_name: `${team} Jr.`, position_abbreviation: position }, team: { abbreviation: team },
    })));
    const game = { id: games.length + 1, week: 1, status: 'Final', home_team: { abbreviation: home }, visitor_team: { abbreviation: away }, home_team_score: 20, visitor_team_score: 10 };
    games.push({ game, plays, playerStats });
  }));
  return games;
}
const built = () => buildPlayInsights(leagueGames().map((entry) => ({ id: entry.game.id, plays: classifyGame(entry), people: peopleFromBox(entry.playerStats) })));

test('adjusted ratings order defenses and center on the league', () => {
  const plays = leagueGames().flatMap(classifyGame);
  const { defense } = buildAdjustedRatings(plays);
  assert.ok(defense.STR < defense.BUF && defense.BUF < defense.WEK);
  assert.ok(defense.STR < 0 && defense.WEK > 0);
  assert.deepEqual(buildAdjustedRatings([]), { offense: {}, defense: {} });
});

test('play mix shares and season cells add up to the plays', () => {
  const insights = built();
  assert.equal(insights.league.n, 6 * 80);
  assert.equal(Object.values(insights.league.types).reduce((sum, [n]) => sum + n, 0), insights.league.n);
  assert.equal(insights.league.looks.gun[0] + insights.league.looks.center[0], insights.league.n);
  const receiver = insights.players.find((player) => player.id === 'BUF-wr');
  assert.deepEqual([receiver.games, receiver.n], [3, 60]);
  assert.equal(receiver.cells.shortOutside.n + receiver.cells.shortMiddle.n, receiver.n);
  // Expected totals across a position always equal what it really produced.
  const wideouts = insights.players.filter((player) => player.position === 'WR');
  const total = (pick) => wideouts.reduce((sum, player) => sum + pick(player), 0);
  assert.ok(Math.abs(total((player) => player.expected.rec_yd) - total((player) => player.cells.shortOutside.stats.rec_yd + player.cells.shortMiddle.stats.rec_yd)) < 1);
  assert.deepEqual(buildPlayMix([]).types.short, [0, 0]);
});

test('a play profile follows the league’s scoring and ranks the opponent', () => {
  const insights = built();
  const profile = (scoring, opponent) => buildPlayProfile({ insights, name: 'Wes BUF', team: 'BUF', position: 'WR', opponent, scoring });
  const ppr = profile({ rec: 1, rec_yd: 0.1 }, 'STR');
  const standard = profile({ rec: 0, rec_yd: 0.1 }, 'STR');
  const outside = (result) => result.rows.find((row) => row.id === 'shortOutside');
  assert.ok(Math.abs(outside(ppr).allowed - outside(standard).allowed - 1) < 0.01);
  assert.equal(outside(ppr).rank, 1, 'the fewest points allowed ranks first');
  assert.equal(outside(profile({ rec: 1, rec_yd: 0.1 }, 'WEK')).rank, 4);
  assert.equal(profile({}, 'NYJ'), null, 'no opponent data');
  assert.equal(buildPlayProfile({ insights: null, name: 'Wes BUF', position: 'WR', opponent: 'STR' }), null);
  const back = buildPlayProfile({ insights, name: 'Ron BUF', team: 'BUF', position: 'RB', opponent: 'DEN', scoring: { rush_yd: 0.1 } });
  assert.deepEqual(back.rows.map((row) => row.share), [0.5, 0.5, 0]);
});

test('players match by name without a suffix, and by team when a name repeats', () => {
  const insights = { players: [{ id: 1, name: 'James Cook III', team: 'BUF', position: 'RB' }, { id: 2, name: 'Mike Williams', team: 'NYJ', position: 'WR' }, { id: 3, name: 'Mike Williams', team: 'PIT', position: 'WR' }] };
  assert.equal(findPlayProfilePlayer(insights, { name: 'James Cook', team: 'MIA', position: 'RB' }).id, 1);
  assert.equal(findPlayProfilePlayer(insights, { name: 'Mike Williams', team: 'PIT', position: 'WR' }).id, 3);
  assert.equal(findPlayProfilePlayer(insights, { name: 'Mike Williams', team: 'LAC', position: 'WR' }), null);
});

test('adjusted ranks read best and worst from each end', () => {
  const insights = built();
  assert.equal(rankAdjusted(insights)[0].team, 'STR');
  assert.equal(adjustedDefenseFor(insights, 'WEK', 'RB').label, 'run defense');
  assert.equal(adjustedDefenseFor(insights, 'WEK', 'K'), null);
  assert.deepEqual([describeDefenseRank(1, 32), describeDefenseRank(8, 32), describeDefenseRank(30, 32), describeDefenseRank(32, 32)], ['Best', '8th best', '3rd worst', 'Worst']);
});

test('usage facts come from the league’s weekly stats alone', () => {
  const weeklyStats = {
    a: [{ week: 1, team: 'BUF', off_snp: 40, tm_off_snp: 60, rec_tgt: 6, rec_rz_tgt: 2 }, { week: 2, team: 'BUF', off_snp: 50, tm_off_snp: 60, rec_tgt: 9 }, { week: 3, team: 'BUF', off_snp: 60, tm_off_snp: 60, rec_tgt: 30 }],
    TEAM_BUF: [{ week: 1, team: 'BUF', rec_tgt: 30 }, { week: 2, team: 'BUF', rec_tgt: 30 }],
    b: [{ week: 1, team: 'BUF', off_snp: 60, rec_tgt: 24 }, { week: 2, team: 'BUF', off_snp: 60, rec_tgt: 21 }],
  };
  assert.deepEqual(buildUsageFacts({ playerId: 'a', position: 'WR', weeklyStats, beforeWeek: 3 }), { snapShare: 0.75, targetShare: 0.25, redZone: 1 });
  assert.deepEqual(buildUsageFacts({ playerId: 'none', position: 'WR', weeklyStats }), { snapShare: null, targetShare: null, redZone: null });
});

test('receiver roles split the league pool and rank each defense', () => {
  const players = {
    s: { position: 'WR', team: 'BUF', depth_chart_position: 'SWR' }, o: { position: 'WR', team: 'BUF', depth_chart_position: 'LWR' },
    s2: { position: 'WR', team: 'DEN', depth_chart_position: 'SWR' }, n: { position: 'WR', team: 'DEN' }, t: { position: 'TE', team: 'DEN', depth_chart_position: 'TE' },
  };
  assert.deepEqual(Object.values(players).map(receiverRole), ['slot', 'outside', 'slot', null, null]);
  assert.deepEqual(Object.keys(playersInReceiverRole(players, 'slot')), ['s', 's2']);
  assert.equal(playersInReceiverRole(players, 'slot'), playersInReceiverRole(players, 'slot'));
  assert.equal(playersInReceiverRole(players, 'all'), players);
  const final = { completed: true, status: 'final' };
  const scheduleMap = { 1: { BUF: { opp: 'DEN', ...final }, DEN: { opp: 'BUF', ...final } }, 2: { BUF: { opp: 'DEN', status: 'scheduled' }, DEN: { opp: 'BUF', status: 'scheduled' } } };
  const weeklyStats = Object.fromEntries(Object.entries({ s: 100, o: 10, s2: 30, n: 90, t: 50 }).map(([id, yards]) => [id, [{ week: 1, team: players[id].team, rec_yd: yards }]]));
  const ranks = rankAllowedToReceiverRole({ role: 'slot', weeklyStats, players, scheduleMap, scoring: { rec_yd: 0.1 } });
  assert.deepEqual([ranks.get('BUF'), ranks.get('DEN')], [{ average: 3, rank: 1 }, { average: 10, rank: 2 }]);
});

/* ---------- Server ---------- */

const NOW = Date.parse('2026-12-24T00:00:00Z');
function fakeService({ missing = 0, supports = true, total = 40, now = () => NOW } = {}) {
  const league = leagueGames();
  const details = Array.from({ length: total }, (_, index) => ({ ...league[index % league.length], id: index + 1 }));
  const pending = new Set();
  const reads = [];
  const archive = {
    get(key) {
      reads.push(key);
      const id = Number(String(key).replace('scores-detail:2:', '').split(':')[0]);
      const detail = details[id - 1];
      if (id <= missing || pending.has(id)) return null;
      return { payload: String(key).startsWith('scores-detail') ? { data: detail.game, playerStats: detail.playerStats } : { data: detail.plays } };
    },
  };
  const snapshots = new Map();
  const statsStore = {
    getSnapshot: (kind, scope) => snapshots.get(`${kind}:${scope}`) ?? null,
    putSnapshot(kind, scope, { version, payload, verified }) {
      const row = { version, payload, verified, bodyGz: Buffer.from('x'), etag: '"x"', createdAt: now() };
      snapshots.set(`${kind}:${scope}`, row);
      return row;
    },
  };
  let gameLists = 0;
  const service = createPlayInsightsService({
    gateway: { supports: () => supports },
    archive,
    statsStore,
    now,
    fetchGames: async () => { gameLists += 1; return { games: details.map((detail) => ({ ...detail.game, id: detail.id })) }; },
  });
  const addFinals = (count) => {
    for (let n = 0; n < count; n += 1) {
      const id = details.length + 1;
      details.push({ ...league[id % league.length], id });
      pending.add(id);
    }
  };
  return { service, reads, gameLists: () => gameLists, snapshots, addFinals, archiveAll: () => pending.clear() };
}

test('the service builds from the archive once and stores the snapshot', async () => {
  const { service, reads, snapshots } = fakeService();
  const [first, second] = await Promise.all([service.seasonWithMeta({ season: 2026 }), service.seasonWithMeta({ season: '2026' })]);
  assert.equal(first, second, 'concurrent requests share one build');
  assert.equal(first.payload.available, true);
  assert.equal(first.complete, true);
  assert.equal(snapshots.size, 1);
  const before = reads.length;
  const again = await service.seasonWithMeta({ season: 2026 });
  assert.ok(again.snapshot);
  assert.equal(reads.length, before, 'the stored snapshot is served without reading games');
});

test('a thin archive or a server with no play feed reports unavailable', async () => {
  const thin = await fakeService({ missing: 8 }).service.seasonWithMeta({ season: 2026 });
  assert.deepEqual(thin.payload, { ok: true, season: 2026, available: false });
  const partial = fakeService({ missing: 2 });
  const result = await partial.service.seasonWithMeta({ season: 2026 });
  assert.deepEqual([result.payload.available, result.complete, partial.snapshots.size], [true, false, 0]);
  const noKey = fakeService({ supports: false });
  assert.equal((await noKey.service.seasonWithMeta({ season: 2026 })).payload.available, false);
  assert.equal(noKey.gameLists(), 0);
  await assert.rejects(noKey.service.seasonWithMeta({ season: 'abc' }), (error) => error.statusCode === 400);
});

test('new finals keep the last full build until they are archived', async () => {
  let clock = NOW;
  const fake = fakeService({ total: 40, now: () => clock });
  assert.equal((await fake.service.seasonWithMeta({ season: 2026 })).complete, true);
  fake.addFinals(12);
  const during = await fake.service.seasonWithMeta({ season: 2026 });
  assert.ok(during.snapshot, 'the stored build is served');
  assert.equal(during.complete, false, 'and is not cached as final');
  clock += 61_000;
  assert.equal(await fake.service.seasonWithMeta({ season: 2026 }), during, 'nothing new was archived, so nothing is rebuilt');
  fake.archiveAll();
  clock += 61_000;
  assert.equal((await fake.service.seasonWithMeta({ season: 2026 })).complete, true);
});

test('the route answers a missing feed as unavailable, never as an error', async () => {
  const router = createTeamSeasonRouter({ service: {}, playInsights: fakeService({ supports: false }).service });
  const handler = router.stack.find((layer) => layer.route?.path === '/plays').route.stack.at(-1).handle;
  const out = { status: 200, headers: {}, body: null };
  const res = {
    status(code) { out.status = code; return this; },
    set(name, value) { if (typeof name === 'object') Object.assign(out.headers, name); else out.headers[name] = value; return this; },
    json(body) { out.body = body; return this; },
    send(body) { out.body = body; return this; },
    end(body) { if (body) out.body = body; return this; },
  };
  await handler({ query: { season: '2026' }, headers: {}, get: () => undefined, acceptsEncodings: () => false }, res);
  const body = typeof out.body === 'object' && !Buffer.isBuffer(out.body) ? out.body : JSON.parse(String(out.body));
  assert.deepEqual([out.status, body.available], [200, false]);
});
