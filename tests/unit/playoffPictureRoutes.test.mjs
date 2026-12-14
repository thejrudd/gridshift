import test from 'node:test';
import assert from 'node:assert/strict';

import { buildAppPath, normalizeAppRoute, parseAppRoute } from '../../src/utils/appRoutes.js';

test('playoff picture route parses, normalizes, and builds', () => {
  const route = parseAppRoute('/statistics/playoffs', '');
  assert.equal(route.activeTab, 'statistics');
  assert.equal(route.statisticsView, 'playoffs');
  assert.equal(buildAppPath(route), '/statistics/playoffs');
  assert.equal(normalizeAppRoute({ activeTab: 'statistics', statisticsView: 'playoffs', statisticsStandingsSeason: 2010 }).statisticsStandingsSeason, null);
});
