import assert from 'node:assert/strict';
import test from 'node:test';

import { buildAppPath, isSameAppRoute, parseAppRoute } from '../../src/utils/appRoutes.js';

test('legacy Fantasy Waivers URLs open projected unrostered Rankings', () => {
  const route = parseAppRoute('/fantasy/waivers', '?position=RB');

  assert.equal(route.companionView, 'rankings');
  assert.equal(route.rankingsPosition, 'RB');
  assert.equal(route.rankingsSort, 'projected');
  assert.equal(route.rankingsUnrosteredOnly, true);
  assert.equal(buildAppPath(route), '/fantasy/rankings?pos=RB&sort=projected&unrostered=1');
});

test('legacy Companion Waiver aliases preserve the selected position', () => {
  const route = parseAppRoute('/companion/waiver', '?position=DL');

  assert.equal(route.companionView, 'rankings');
  assert.equal(route.rankingsPosition, 'DL');
  assert.equal(route.rankingsSort, 'projected');
  assert.equal(route.rankingsUnrosteredOnly, true);
  assert.equal(buildAppPath(route), '/fantasy/rankings?pos=DL&sort=projected&unrostered=1');
});

test('projected sort is valid Rankings state and distinct from season rankings', () => {
  const projected = parseAppRoute('/fantasy/rankings', '?sort=projected&unrostered=1');
  const season = parseAppRoute('/fantasy/rankings');

  assert.equal(projected.rankingsSort, 'projected');
  assert.equal(projected.rankingsUnrosteredOnly, true);
  assert.equal(buildAppPath(projected), '/fantasy/rankings?sort=projected&unrostered=1');
  assert.equal(isSameAppRoute(projected, season), false);
});

test('kicker Rankings sorts round-trip with pos=K and sort direction', () => {
  for (const sort of ['fg_long', 'overall_pct', 'xp_pct', 'fg_pct']) {
    const descRoute = parseAppRoute('/fantasy/rankings', `?pos=K&sort=${sort}`);
    assert.equal(descRoute.companionView, 'rankings');
    assert.equal(descRoute.rankingsPosition, 'K');
    assert.equal(descRoute.rankingsSort, sort);
    assert.equal(descRoute.rankingsSortDir, 'desc');
    assert.equal(buildAppPath(descRoute), `/fantasy/rankings?pos=K&sort=${sort}`);

    const ascRoute = parseAppRoute('/fantasy/rankings', `?pos=K&sort=${sort}&dir=asc`);
    assert.equal(ascRoute.rankingsSort, sort);
    assert.equal(ascRoute.rankingsSortDir, 'asc');
    assert.equal(buildAppPath(ascRoute), `/fantasy/rankings?pos=K&sort=${sort}&dir=asc`);
  }
});
