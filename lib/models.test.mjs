import assert from 'node:assert/strict';
import test from 'node:test';

import { findModelConfig } from './models.ts';

test('resolves provider authority from the canonical model registry', () => {
  assert.equal(findModelConfig('gemini-2.5-flash')?.provider, 'google');
  assert.equal(
    findModelConfig('mistralai/mistral-nemotron')?.provider,
    'nvidia',
  );
  assert.equal(findModelConfig('client-invented-model'), undefined);
});
