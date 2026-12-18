import assert from 'node:assert/strict';
import test from 'node:test';
import { matchupChartPath } from '../../src/utils/matchupChartPath.js';

test('chart paths handle empty data and a single anchor', () => {
  for (const isLead of [true, false]) {
    assert.equal(matchupChartPath([], isLead), '');
    assert.equal(matchupChartPath([[2, 3]], isLead), 'M2 3');
  }
});

test('lead steps round within the available span and end at each event', () => {
  assert.equal(
    matchupChartPath([[0, 10], [20, 30], [25, 30], [25, 20], [26, 19]], true),
    'M0 10H16Q20 10 20 14V30H25V20H25.62Q26 20 26 19.62V19',
  );
});

test('win chance preserves flat spans and vertical samples at the same time', () => {
  assert.equal(
    matchupChartPath([[0, 10], [3, 10], [3, 30], [9, 18], [12, 18]], false),
    'M0 10C1 10 2 10 3 10V30C5 30 7 18 9 18C10 18 11 18 12 18',
  );
});

test('win chance stays monotone between uneven samples and reaches every anchor', () => {
  const points = [[0, 20], [1, 40], [100, 45], [102, 90], [169, 0], [170, 10]];
  const segments = matchupChartPath(points, false).split('C').slice(1);
  assert.equal(segments.length, points.length - 1);

  segments.forEach((segment, index) => {
    const [, firstY, , secondY, x, y] = segment.split(' ').map(Number);
    const startY = points[index][1];
    assert.deepEqual([x, y], points[index + 1]);
    let previousY = startY;
    for (let sample = 1; sample <= 100; sample += 1) {
      const t = sample / 100;
      const u = 1 - t;
      const currentY = u ** 3 * startY + 3 * u ** 2 * t * firstY
        + 3 * u * t ** 2 * secondY + t ** 3 * y;
      assert.ok(Math.sign(y - startY) * (currentY - previousY) >= 0);
      previousY = currentY;
    }
  });
});
