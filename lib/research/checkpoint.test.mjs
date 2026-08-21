import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createResearchCheckpoint,
  parseResearchCheckpoint,
  ResearchCheckpointError,
} from './checkpoint.ts';

test('round-trips strict planned and researched checkpoints', () => {
  const planned = createResearchCheckpoint({
    deltaOrdinal: 2,
    output: '<plan />',
    phase: 'planned',
    plan: { queries: ['topic'] },
  });
  assert.deepEqual(parseResearchCheckpoint(planned), planned);

  const researched = createResearchCheckpoint({
    deltaOrdinal: 4,
    execution: { sources: [{ url: 'https://example.com' }] },
    output: '<plan /><sources />',
    phase: 'researched',
    plan: { queries: ['topic'] },
  });
  assert.deepEqual(parseResearchCheckpoint(researched), researched);
});

test('treats an empty authoritative checkpoint as no resume state', () => {
  assert.equal(parseResearchCheckpoint({}), null);
});

test('rejects malformed, excess, and oversized checkpoint state', () => {
  assert.throws(
    () => parseResearchCheckpoint({
      deltaOrdinal: 1,
      output: '',
      phase: 'planned',
      plan: {},
      unexpected: true,
      version: 1,
    }),
    ResearchCheckpointError,
  );
  assert.throws(
    () => createResearchCheckpoint({
      deltaOrdinal: 1,
      output: 'x'.repeat(512 * 1024 + 1),
      phase: 'planned',
      plan: {},
    }),
    ResearchCheckpointError,
  );
});
