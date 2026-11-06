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

test('Crouton Alpha is served by OpenRouter and costs nothing', () => {
  const crouton = findModelConfig('stealth/crouton-alpha');

  assert.ok(crouton, 'the free stealth model must resolve from its slug');
  assert.equal(crouton.provider, 'openrouter');
  assert.equal(crouton.pricing.input, '$0.00 / 1M');
  assert.equal(crouton.pricing.output, '$0.00 / 1M');
  assert.equal(crouton.contextWindow, '1M tokens');
  assert.ok(crouton.tags.includes('Tool Use'), 'it accepts tools, so the chat may bind them');
  assert.deepEqual(crouton.modalities, ['text', 'image', 'pdf']);
});

test('Crouton Alpha sits directly under the Mercury models', () => {
  const position = MODELS_REGISTRY.findIndex((model) => model.id === 'stealth/crouton-alpha');
  assert.equal(MODELS_REGISTRY[position - 1]?.id, 'mercury-2');
});

test('reads a context window from the label the registry carries', () => {
  assert.equal(contextWindowTokens({ contextWindow: '1M tokens' }), 1_000_000);
  assert.equal(contextWindowTokens({ contextWindow: '128k tokens' }), 128_000);
  assert.equal(contextWindowTokens({ contextWindow: '200,000 tokens' }), 200_000);
  assert.equal(contextWindowTokens({ contextWindow: '32k' }), 32_000);
  assert.equal(contextWindowTokens({ contextWindow: 'unknown' }), null);
  assert.equal(contextWindowTokens(null), null);
  assert.equal(contextWindowTokens(findModelConfig('stealth/crouton-alpha')), 1_000_000);
});
