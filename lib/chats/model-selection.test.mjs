import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isRealModelId,
  resolveChatModelId,
  shouldAdoptMetadataModel,
} from './model-selection.ts';

test('a model picked in this browser outranks every cached source', () => {
  assert.equal(
    resolveChatModelId({
      selection: 'gpt-6-astra',
      activeTurnModel: 'sonar',
      memoryModel: 'sonar',
      sidebarModel: 'sonar',
    }),
    'gpt-6-astra',
    'the pick must survive a chat switch even while metadata still says sonar',
  );
});

test('a running turn keeps its model when nothing was picked', () => {
  assert.equal(
    resolveChatModelId({ activeTurnModel: 'claude-sonnet-5-5', memoryModel: 'sonar' }),
    'claude-sonnet-5-5',
  );
});

test('memory beats stale sidebar metadata', () => {
  assert.equal(
    resolveChatModelId({ memoryModel: 'grok-4.7', sidebarModel: 'sonar' }),
    'grok-4.7',
  );
});

test('sidebar metadata still resolves a chat nobody has configured', () => {
  assert.equal(resolveChatModelId({ sidebarModel: 'sonar' }), 'sonar');
  assert.equal(resolveChatModelId({}), undefined);
});

test('mode strings never pass for a model', () => {
  for (const value of ['chat', 'search', 'research', '', '   ', null, undefined]) {
    assert.equal(isRealModelId(value), false, `${String(value)} is not a model id`);
  }
  assert.equal(
    resolveChatModelId({ selection: 'chat', memoryModel: 'sonar' }),
    'sonar',
    'a mode string must not shadow a real model further down the order',
  );
});

test('metadata may fill a blank chat but never overwrite a pick', () => {
  assert.equal(shouldAdoptMetadataModel(undefined, 'sonar'), true);
  assert.equal(shouldAdoptMetadataModel('chat', 'sonar'), true);
  assert.equal(shouldAdoptMetadataModel('gpt-6-astra', 'sonar'), false);
  assert.equal(shouldAdoptMetadataModel('gpt-6-astra', undefined), false);
});
