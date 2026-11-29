import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildWhatsNewPlan, capTourEntriesSteps } from '../../src/utils/versionUtils.js';

const MOCK_ENTRIES = [
  {
    version: '8.9',
    title: 'Draft Board',
    features: [{ id: 'f-89', name: 'Draft', steps: [{ id: 's1' }, { id: 's2' }] }],
  },
  {
    version: '9.0',
    title: 'Broadcast Editorial',
    features: [{ id: 'f-90', name: 'Design', steps: [{ id: 's1' }, { id: 's2' }] }],
  },
  {
    version: '9.1',
    title: 'Heatmap',
    features: [{ id: 'f-91', name: 'Heatmap', steps: [{ id: 's1' }, { id: 's2' }] }],
  },
  {
    version: '9.2',
    title: 'Live Replay',
    features: [{ id: 'f-92', name: 'Replay', steps: [{ id: 's1' }, { id: 's2' }] }],
  },
  {
    version: '9.3',
    title: 'Scout',
    features: [{ id: 'f-93', name: 'Scout', steps: [{ id: 's1' }, { id: 's2' }, { id: 's3' }] }],
  },
  {
    version: '9.4',
    title: 'Global Search',
    features: [
      { id: 'f-94a', name: 'Search', steps: [{ id: 's1' }, { id: 's2' }, { id: 's3' }, { id: 's4' }] },
      { id: 'f-94b', name: 'Team Dashboard', steps: [{ id: 's5' }, { id: 's6' }, { id: 's7' }, { id: 's8' }] },
    ],
  },
];

describe('Dynamic What\'s New tour scaling (buildWhatsNewPlan)', () => {
  it('runs the full tour when upgrading across 1 feature version in the same major', () => {
    const plan = buildWhatsNewPlan(MOCK_ENTRIES, '9.3.0', '9.4.16');
    assert.equal(plan.tier, 'full');
    assert.equal(plan.modalEntries.length, 1);
    assert.equal(plan.tourEntries.length, 1);
    assert.equal(plan.tourEntries[0].version, '9.4');
  });

  it('shows all crossed versions in the modal but scopes and caps the tour to the latest release for 2–3 crossed versions', () => {
    const plan = buildWhatsNewPlan(MOCK_ENTRIES, '9.1.0', '9.4.16', { maxTourSteps: 6 });
    assert.equal(plan.tier, 'latest');
    assert.deepEqual(plan.modalEntries.map((e) => e.version), ['9.2', '9.3', '9.4']);
    assert.deepEqual(plan.tourEntries.map((e) => e.version), ['9.4']);
    const totalSteps = plan.tourEntries.flatMap((e) => e.features.flatMap((f) => f.steps)).length;
    assert.equal(totalSteps, 6);
  });

  it('switches to welcome-back digest only (0 forced tour steps) for 4+ crossed versions', () => {
    const plan = buildWhatsNewPlan(MOCK_ENTRIES, '9.0.0', '9.4.16');
    assert.equal(plan.tier, 'digest');
    assert.equal(plan.modalEntries.length, 4);
    assert.deepEqual(plan.tourEntries, []);
  });

  it('switches to welcome-back digest only across a major version jump', () => {
    const plan = buildWhatsNewPlan(MOCK_ENTRIES, '8.9.0', '9.0.1');
    assert.equal(plan.tier, 'digest');
    assert.equal(plan.modalEntries.length, 1);
    assert.deepEqual(plan.tourEntries, []);
  });

  it('caps tour steps cleanly with capTourEntriesSteps', () => {
    const capped = capTourEntriesSteps([MOCK_ENTRIES[5]], 5);
    const totalSteps = capped.flatMap((e) => e.features.flatMap((f) => f.steps)).length;
    assert.equal(totalSteps, 5);
  });
});
