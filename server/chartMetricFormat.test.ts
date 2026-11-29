import test from 'node:test';
import assert from 'node:assert/strict';
import { formatExactMetric } from '../src/utils/chartMetricFormat';

test('preserves exact recorded RSI and chart decimal values without rounding 1.35 to 1.4', () => {
  assert.equal(formatExactMetric(1.35), '1.35');
  assert.equal(formatExactMetric(1.35, 2), '1.35');
  assert.equal(formatExactMetric(1.355), '1.355');
  assert.equal(formatExactMetric(1.355, 2), '1.355');
  assert.equal(formatExactMetric(21.3), '21.3');
  assert.equal(formatExactMetric(1.4, 2), '1.40');
  assert.equal(formatExactMetric(2.1 * 10), '21');
  assert.equal(formatExactMetric(0, 2), '0.00');
  assert.equal(formatExactMetric(null), '');
});
