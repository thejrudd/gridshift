import test from 'node:test';
import assert from 'node:assert/strict';
import { ROOKIES_2026 } from '../../src/data/rookies.js';
import { composeIndex } from '../../src/utils/globalSearch/buildIndex.js';
import { buildProspectRecords } from '../../src/utils/globalSearch/entities/prospects.js';
import { KIND_FANTASY_TEAM, KIND_PLAYER, KIND_PROSPECT } from '../../src/utils/globalSearch/entities/record.js';
import { parseGlobalQuery } from '../../src/utils/globalSearch/parseIntent.js';
import { rankResults } from '../../src/utils/globalSearch/rank.js';
import { buildResultDetail } from '../../src/utils/globalSearch/detail.js';
import {
  resolveLiveMatchupAnswer,
  resolveLivePlayerStatAnswer,
} from '../../src/utils/globalSearch/answers/live.js';
import { resolveAnswer } from '../../src/utils/globalSearch/answers/index.js';

test('buildProspectRecords indexes ROOKIES_2026 with Scout routes and metadata', () => {
  const records = buildProspectRecords(ROOKIES_2026);
  assert.ok(records.length >= 20, 'expected full ROOKIES_2026 board to be indexed');
  const mendoza = records.find((r) => r.label === 'Fernando Mendoza');
  assert.ok(mendoza, 'expected Fernando Mendoza to be indexed');
  assert.equal(mendoza.kind, KIND_PROSPECT);
  assert.equal(mendoza.route?.activeTab, 'scout');
  assert.equal(mendoza.route?.scoutView, 'prospects');
  assert.ok(mendoza.route?.scoutProspectId != null);
  assert.equal(mendoza.meta?.position, 'QB');
  assert.equal(mendoza.meta?.school, 'Indiana');
});

test('Scout prospects are searchable by name, school, and position and expand cleanly', () => {
  const prospectRecords = buildProspectRecords(ROOKIES_2026);
  const index = composeIndex({ prospectRecords });

  const byName = rankResults(index, parseGlobalQuery('fernando mendoza'));
  const prospectGroup = byName.find((g) => g.kind === KIND_PROSPECT);
  assert.ok(prospectGroup, 'expected Scout prospects group');
  assert.equal(prospectGroup.results[0].record.label, 'Fernando Mendoza');

  const detail = buildResultDetail(prospectGroup.results[0].record, { index });
  assert.ok(detail.facts.some((f) => f.key === 'school' && f.value === 'Indiana'));
  assert.ok(detail.actions.some((a) => a.key === 'scout' && a.route?.activeTab === 'scout'));

  const bySchoolPos = rankResults(index, parseGlobalQuery('indiana qb'));
  const schoolGroup = bySchoolPos.find((g) => g.kind === KIND_PROSPECT);
  assert.ok(schoolGroup?.results.some((r) => r.record.label === 'Fernando Mendoza'));
});

test('resolveLiveMatchupAnswer resolves self matchup and includes League Median when enabled', () => {
  const data = {
    currentWeek: 6,
    fantasyLeague: {
      league: { settings: { league_average_match: 1 } },
      myRosterId: 1,
      rosters: [
        { roster_id: 1, owner_id: 'u1' },
        { roster_id: 2, owner_id: 'u2' },
        { roster_id: 3, owner_id: 'u3' },
        { roster_id: 4, owner_id: 'u4' },
      ],
      leagueUsers: [
        { user_id: 'u1', display_name: 'Alice', metadata: { team_name: 'Gridiron Kings' } },
        { user_id: 'u2', display_name: 'Bob', metadata: { team_name: 'Sunday Blitz' } },
        { user_id: 'u3', display_name: 'Cara', metadata: { team_name: 'Blitz Brigade' } },
        { user_id: 'u4', display_name: 'Dan', metadata: { team_name: 'Fourth & Long' } },
      ],
    },
    leagueHistory: {
      snapshots: [{
        season: '2025',
        league: { settings: { league_average_match: 1 } },
        matchupsByWeek: {
          6: [
            { roster_id: 1, matchup_id: 1, points: 128.4 },
            { roster_id: 2, matchup_id: 1, points: 112.2 },
            { roster_id: 3, matchup_id: 2, points: 98.0 },
            { roster_id: 4, matchup_id: 2, points: 140.0 },
          ],
        },
      }],
    },
  };

  const slots = parseGlobalQuery('my live matchup');
  const answer = resolveAnswer(slots, [], data);
  assert.ok(answer, 'expected live matchup answer');
  assert.equal(answer.kind, 'stat');
  assert.equal(answer.title, 'Gridiron Kings vs Sunday Blitz');
  assert.equal(answer.subtitle, 'Week 6 fantasy matchup');
  assert.equal(answer.route?.activeTab, 'fantasy');
  assert.equal(answer.route?.companionView, 'matchup');
  assert.ok(answer.values.some((v) => v.key === 'mine' && v.display === '128.40'));
  assert.ok(answer.values.some((v) => v.key === 'opp' && v.display === '112.20'));
  // Sorted scores: [98.0, 112.2, 128.4, 140.0] -> median = (112.2 + 128.4) / 2 = 120.30
  assert.ok(answer.values.some((v) => v.key === 'median' && v.display === '120.30'));

  // Disconnected league returns null cleanly
  assert.equal(resolveLiveMatchupAnswer(slots, [], {}), null);
});

test('resolveLiveMatchupAnswer resolves a named fantasy team matchup', () => {
  const data = {
    currentWeek: 4,
    fantasyLeague: {
      league: { settings: { league_average_match: 0 } },
      myRosterId: 1,
      rosters: [
        { roster_id: 1, owner_id: 'u1' },
        { roster_id: 2, owner_id: 'u2' },
        { roster_id: 3, owner_id: 'u3' },
        { roster_id: 4, owner_id: 'u4' },
      ],
      leagueUsers: [
        { user_id: 'u1', display_name: 'Alice', metadata: { team_name: 'Alpha' } },
        { user_id: 'u2', display_name: 'Bob', metadata: { team_name: 'Bravo' } },
        { user_id: 'u3', display_name: 'Cara', metadata: { team_name: 'Charlie' } },
        { user_id: 'u4', display_name: 'Dan', metadata: { team_name: 'Delta' } },
      ],
    },
    currentMatchups: [
      { roster_id: 1, matchup_id: 1, points: 100 },
      { roster_id: 2, matchup_id: 1, points: 95 },
      { roster_id: 3, matchup_id: 2, points: 131.5 },
      { roster_id: 4, matchup_id: 2, points: 118.25 },
    ],
  };

  const groups = [{
    kind: KIND_FANTASY_TEAM,
    results: [{ record: { kind: KIND_FANTASY_TEAM, id: 'ft:3', label: 'Charlie', meta: { rosterId: 3 } } }],
  }];
  const slots = parseGlobalQuery('charlie matchup');
  const answer = resolveLiveMatchupAnswer(slots, groups, data);
  assert.ok(answer);
  assert.equal(answer.title, 'Charlie vs Delta');
  assert.equal(answer.values.some((v) => v.key === 'median'), false);
});

test('resolveLivePlayerStatAnswer formats current-week player live stat line without network fetch', () => {
  const topPlayer = {
    kind: KIND_PLAYER,
    id: '4984',
    label: 'Josh Allen',
    meta: { sleeperId: '4984', position: 'QB', team: 'BUF' },
    route: { activeTab: 'statistics', statisticsView: 'player', statisticsPlayerId: '3918298' },
  };
  const data = {
    currentWeek: 8,
    scoring: { pass_yd: 0.04, pass_td: 4, rush_yd: 0.1, rush_td: 6 },
    weeklyStats: {
      '4984': [
        { week: 7, pass_yd: 210, pass_td: 1 },
        { week: 8, pass_yd: 295, pass_td: 3, rush_yd: 42, rush_td: 1 },
      ],
    },
  };

  const slots = parseGlobalQuery('josh allen live');
  const answer = resolveLivePlayerStatAnswer(slots, topPlayer, data);
  assert.ok(answer);
  assert.equal(answer.kind, 'stat');
  assert.equal(answer.title, 'Josh Allen');
  assert.equal(answer.subtitle, 'Week 8 stat line');
  // 295 * 0.04 + 3 * 4 + 42 * 0.1 + 6 = 11.8 + 12 + 4.2 + 6 = 34.00
  assert.ok(answer.values.some((v) => v.key === 'fpts' && v.display === '34.00'));
  assert.ok(answer.values.some((v) => v.key === 'line' && v.display.includes('295 pass yds, 3 TD')));

  // Cold weeklyStats returns null cleanly
  assert.equal(resolveLivePlayerStatAnswer(slots, topPlayer, { currentWeek: 8, weeklyStats: {} }), null);
});
