import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildAppPath, parseAppRoute } from '../../src/utils/appRoutes.js';

// Trade proposal rooms moved to GridShift League. Old Core links open Trade Agent.
describe('removed Trade proposal routes', () => {
  for (const [path, search] of [
    ['/trade/inbox', ''],
    ['/trade/share/abc123', ''],
    ['/trade/agent', '?share=abc123'],
  ]) {
    it(`opens Trade Agent for ${path}${search}`, () => {
      const route = parseAppRoute(path, search);
      assert.equal(route.activeTab, 'trade');
      assert.equal(route.tradeView, 'agent');
      assert.equal('tradeShareToken' in route, false);
      assert.equal(buildAppPath(route), '/trade/agent');
    });
  }

  it('keeps other Trade query values when it drops a share token', () => {
    const route = parseAppRoute('/trade/intelligence', '?share=x&partner=4');
    assert.equal(buildAppPath(route), '/trade/intelligence?partner=4');
  });
});
