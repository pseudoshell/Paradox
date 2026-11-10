import assert from 'node:assert/strict';
import test from 'node:test';

import { MODELS_REGISTRY, contextWindowTokens, findModelConfig } from './models.ts';

test('resolves provider authority from the canonical model registry', () => {
  assert.equal(findModelConfig('gemini-2.5-flash')?.provider, 'google');
  assert.equal(
    findModelConfig('mistralai/mistral-nemotron')?.provider,
    'nvidia',
  );
  assert.equal(findModelConfig('client-invented-model'), undefined);
});

test('Flint is served by OpenRouter and costs nothing', () => {
  const flint = findModelConfig('recursive/flint-v1.0:free');

  assert.ok(flint, 'the free OpenRouter model must resolve from its slug');
  assert.equal(flint.provider, 'openrouter');
  assert.equal(flint.pricing.input, '$0.00 / 1M');
  assert.equal(flint.pricing.output, '$0.00 / 1M');
  assert.equal(flint.contextWindow, '256k tokens');
  assert.ok(flint.tags.includes('Tool Use'), 'it accepts tools, so the chat may bind them');
  assert.deepEqual(flint.modalities, ['text']);
});

test('Flint sits directly under the Mercury models', () => {
  const position = MODELS_REGISTRY.findIndex((model) => model.id === 'recursive/flint-v1.0:free');
  assert.equal(MODELS_REGISTRY[position - 1]?.id, 'mercury-2');
});

test('reads a context window from the label the registry carries', () => {
  assert.equal(contextWindowTokens({ contextWindow: '1M tokens' }), 1_000_000);
  assert.equal(contextWindowTokens({ contextWindow: '128k tokens' }), 128_000);
  assert.equal(contextWindowTokens({ contextWindow: '200,000 tokens' }), 200_000);
  assert.equal(contextWindowTokens({ contextWindow: '32k' }), 32_000);
  assert.equal(contextWindowTokens({ contextWindow: 'unknown' }), null);
  assert.equal(contextWindowTokens(null), null);
  assert.equal(contextWindowTokens(findModelConfig('recursive/flint-v1.0:free')), 256_000);
});
