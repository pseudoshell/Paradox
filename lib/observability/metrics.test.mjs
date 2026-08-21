import assert from 'node:assert/strict';
import test from 'node:test';

import { BoundedLatencyHistogram } from './metrics.ts';

test('BoundedLatencyHistogram computes accurate percentiles', () => {
  const histogram = new BoundedLatencyHistogram(100);

  for (let i = 1; i <= 100; i++) {
    histogram.record(i);
  }

  const summary = histogram.getSummary();
  assert.equal(summary.count, 100);
  assert.equal(summary.minMs, 1);
  assert.equal(summary.maxMs, 100);
  assert.equal(summary.p50Ms, 51);
  assert.equal(summary.p95Ms, 96);
  assert.equal(summary.p99Ms, 100);
});

test('BoundedLatencyHistogram handles empty state and invalid numbers', () => {
  const histogram = new BoundedLatencyHistogram();
  const emptySummary = histogram.getSummary();

  assert.equal(emptySummary.count, 0);
  assert.equal(emptySummary.p50Ms, 0);

  histogram.record(-5);
  histogram.record(Number.NaN);
  histogram.record(Number.POSITIVE_INFINITY);

  assert.equal(histogram.getSummary().count, 0);
});
