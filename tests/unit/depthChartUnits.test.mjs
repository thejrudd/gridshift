import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchDepthChartUnits } from '../../src/utils/playerApi.js';

test('the page names charted players from the roster and never stores a failed chart', async (t) => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  };
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; delete globalThis.localStorage; });
  let chartUp = false;
  let chartReads = 0;
  globalThis.fetch = async (url) => {
    if (url.startsWith('/api/statistics/teams/depth-chart')) {
      chartReads += 1;
      if (!chartUp) return { ok: false, status: 502 };
      return Response.json({ depthchart: [{ name: '3WR 1TE', positions: {
        wr1: { position: { abbreviation: 'WR' }, athletes: [{ id: '10' }, { id: '99' }] },
      } }] });
    }
    if (url.includes('/roster')) return Response.json({ athletes: [{ position: 'offense', items: [{ id: '10', displayName: 'Roster Player' }] }] });
    if (url.includes('/athletes/99')) return Response.json({ id: '99', displayName: 'Unlisted Player' });
    throw new Error(`unexpected request ${url}`);
  };

  await assert.rejects(fetchDepthChartUnits('KC'));
  chartUp = true;
  const units = await fetchDepthChartUnits('KC');
  assert.deepEqual(units[0].slots[0], {
    key: 'wr1', abbr: 'WR1', name: '',
    athletes: [{ id: '10', name: 'Roster Player' }, { id: '99', name: 'Unlisted Player' }],
  });
  await fetchDepthChartUnits('KC');
  assert.equal(chartReads, 2, 'a good chart is stored');
});
