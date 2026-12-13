import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getLiveGameLineParts,
  getLiveTeamScore,
  getMatchupDetailSegments,
  getMatchupGameLabel,
} from '../../src/utils/matchupGameLine.js';

const awayPlayer = { team: 'NO', oppTeam: 'CAR', isHome: false };
const homePlayer = { team: 'CIN', oppTeam: 'KC', isHome: true };
const finalPlayer = {
  team: 'MIN', oppTeam: 'NE', isHome: false,
  scheduleEntry: { completed: true, ptsFor: 10, ptsAgainst: 9 },
};

test('a pregame card names both teams', () => {
  assert.equal(getMatchupGameLabel(awayPlayer), 'NO @ CAR');
  assert.equal(getMatchupGameLabel(homePlayer, { includeTeam: true }), 'CIN v. KC');
});

test('a final card leads with the result', () => {
  assert.equal(getMatchupGameLabel(finalPlayer), 'MIN W 10-9 @ NE');
  assert.equal(getMatchupGameLabel(finalPlayer, { includeTeam: false }), 'W 10-9 @ NE');
});

test('a live card shows the score and opponent, never its own team', () => {
  const liveScore = { teamScore: 0, oppScore: 7 };
  assert.equal(getMatchupGameLabel(awayPlayer, { state: 'live', liveScore }), '0-7 @ CAR');
  assert.equal(getMatchupGameLabel(homePlayer, { state: 'live', liveScore: { teamScore: 3, oppScore: 3 } }), '3-3 v. KC');
});

test('a phone live card drops @ and v. so the score fits', () => {
  assert.equal(getMatchupGameLabel(awayPlayer, { state: 'live', liveScore: { teamScore: 0, oppScore: 7 }, compact: true }), '0-7 CAR');
});

test('without a live score (no live data key, or a replay moment) the card keeps the opponent', () => {
  assert.equal(getMatchupGameLabel(awayPlayer, { state: 'live' }), '@ CAR');
  assert.equal(getMatchupGameLabel(awayPlayer, { state: 'live', compact: true }), '@ CAR');
});

test('rank, weather and range show only before kickoff', () => {
  const details = { rankText: 'WR18 Overall', weatherText: '53°F', rangeText: '8.1-14.2 range' };
  assert.deepEqual(getMatchupDetailSegments({ state: 'pre', ...details }), ['WR18 Overall', '53°F', '8.1-14.2 range']);
  assert.deepEqual(getMatchupDetailSegments({ state: 'live', ...details }), []);
  assert.deepEqual(getMatchupDetailSegments({ state: 'final', ...details }), []);
  assert.deepEqual(getMatchupDetailSegments({ state: 'pre', rankText: null, weatherText: '41°F' }), ['41°F']);
});

test('the live score is oriented by team, not by home or away', () => {
  const game = { home_team: { abbreviation: 'CAR' }, visitor_team: { abbreviation: 'NO' }, home_team_score: 7, visitor_team_score: 0 };
  const abbr = (team) => (typeof team === 'string' ? team : team?.abbreviation) ?? null;
  assert.deepEqual(getLiveTeamScore(game, 'NO', abbr), { teamScore: 0, oppScore: 7 });
  assert.deepEqual(getLiveTeamScore(game, 'CAR', abbr), { teamScore: 7, oppScore: 0 });
  assert.equal(getLiveTeamScore(game, 'KC', abbr), null);
  assert.equal(getLiveTeamScore({ ...game, home_team_score: null }, 'NO', abbr), null);
  assert.equal(getLiveTeamScore(null, 'NO', abbr), null);
});

test('a live line splits into score and opponent so a narrow card can drop the opponent whole', () => {
  assert.deepEqual(getLiveGameLineParts(awayPlayer, { liveScore: { teamScore: 14, oppScore: 10 }, compact: true }), ['14-10', 'CAR']);
  assert.deepEqual(getLiveGameLineParts(homePlayer, { liveScore: { teamScore: 3, oppScore: 3 } }), ['3-3', 'v. KC']);
  assert.deepEqual(getLiveGameLineParts(awayPlayer), [null, '@ CAR']);
});
