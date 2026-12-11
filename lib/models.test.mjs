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

test('the free OpenRouter routes are free and bind tools', () => {
  for (const id of [
    'nvidia/nemotron-3.5-super-vl:free',
    'nvidia/nemotron-3.5-lightning:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    'openrouter/free',
  ]) {
    const model = findModelConfig(id);

    assert.ok(model, `${id} must resolve from its slug`);
    assert.equal(model.provider, 'openrouter');
    assert.equal(model.pricing.input, '$0.00 / 1M');
    assert.equal(model.pricing.output, '$0.00 / 1M');
    assert.ok(model.contextWindow.length > 0);
    assert.ok(model.tags.includes('Tool Use'), 'it accepts tools, so the chat may bind them');
  }
});

test('the free routes sit directly under the Mercury models', () => {
  const position = MODELS_REGISTRY.findIndex(
    (model) => model.id === 'nvidia/nemotron-3.5-super-vl:free',
  );
  assert.equal(MODELS_REGISTRY[position - 1]?.id, 'mercury-2');
});

test('reads a context window from the label the registry carries', () => {
  assert.equal(contextWindowTokens({ contextWindow: '1M tokens' }), 1_000_000);
  assert.equal(contextWindowTokens({ contextWindow: '128k tokens' }), 128_000);
  assert.equal(contextWindowTokens({ contextWindow: '200,000 tokens' }), 200_000);
  assert.equal(contextWindowTokens({ contextWindow: '32k' }), 32_000);
  assert.equal(contextWindowTokens({ contextWindow: 'unknown' }), null);
  assert.equal(contextWindowTokens(null), null);
  assert.equal(contextWindowTokens(findModelConfig('nvidia/nemotron-3.5-lightning:free')), 1_000_000);
});
