import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isSameAppRoute, parseAppRoute } from '../../src/utils/appRoutes.js';

describe('history season routes', () => {
  it('treats a Standings season change as a new route', () => {
    const current = parseAppRoute('/statistics/standings', '');
    const past = parseAppRoute('/statistics/standings', '?season=2010');
    assert.equal(past.statisticsStandingsSeason, 2010);
    assert.equal(isSameAppRoute(current, past), false);
  });

  it('treats a team page season change as a new route', () => {
    const current = parseAppRoute('/statistics/team/kc', '');
    const past = parseAppRoute('/statistics/team/kc', '?season=2022');
    assert.equal(past.statisticsSeason, 2022);
    assert.equal(isSameAppRoute(current, past), false);
  });
});
