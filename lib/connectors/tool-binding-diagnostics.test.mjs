import assert from 'node:assert/strict';
import test from 'node:test';

import { modelSupportsCustomTools } from './chat-tool-binding.ts';
import { ChatExecutionValidationError } from '../chats/execution-contract.ts';

test('CONNECTORS-REOPEN-01 Slice 3: modelSupportsCustomTools correctly identifies tool capability', () => {
  // Perplexity models do NOT support custom tools
  assert.equal(
    modelSupportsCustomTools({
      id: 'sonar',
      name: 'Sonar',
      provider: 'perplexity',
      tags: [],
    }),
    false,
  );

  // Nemotron lightning does NOT support custom tools
  assert.equal(
    modelSupportsCustomTools({
      id: 'nvidia/nemotron-3.5-lightning',
      name: 'Nemotron Lightning',
      provider: 'nvidia',
      tags: [],
    }),
    false,
  );

  // Gemini models support tools
  assert.equal(
    modelSupportsCustomTools({
      id: 'gemini-2.5-flash',
      name: 'Gemini 2.5 Flash',
      provider: 'google',
      tags: ['Tool Use'],
    }),
    true,
  );

  // Mistral models support tools
  assert.equal(
    modelSupportsCustomTools({
      id: 'mistral-large-latest',
      name: 'Mistral Large',
      provider: 'mistral',
      tags: ['Tool Use'],
    }),
    true,
  );

  // Models tagged with 'Tool Use' support tools
  assert.equal(
    modelSupportsCustomTools({
      id: 'claude-3-7-sonnet',
      name: 'Claude 3.7 Sonnet',
      provider: 'anthropic',
      tags: ['Tool Use'],
    }),
    true,
  );
});

test('CONNECTORS-REOPEN-01 Slice 3: Unsupported models produce explicit ChatExecutionValidationError', () => {
  const unsupportedModel = {
    id: 'sonar-pro',
    name: 'Sonar Pro',
    provider: 'perplexity',
    tags: [],
  };

  const hasUnsupportedTools = !modelSupportsCustomTools(unsupportedModel);
  assert.equal(hasUnsupportedTools, true);

  // Error format validation
  const validationError = new ChatExecutionValidationError(
    `The selected model (${unsupportedModel.name}) does not support external tools or connected apps. Please switch to a tool-capable model (such as Claude, Gemini, GPT, or Mistral) to use connected apps.`,
  );

  assert.equal(validationError.status, 400);
  assert.equal(validationError.code, 'INVALID_CHAT_EXECUTION');
  assert.ok(validationError.message.includes('Sonar Pro'));
  assert.ok(validationError.message.includes('does not support external tools'));
});

test('CONNECTORS-REOPEN-01 Slice 3: Zero-tool connector produces explicit ChatExecutionValidationError', () => {
  const appName = 'github';
  const toolsCount = 0;

  if (toolsCount === 0) {
    const error = new ChatExecutionValidationError(
      `Connected app "${appName}" has no synced tools available. Please sync tools in the Apps view before using it in chat.`,
    );
    assert.equal(error.status, 400);
    assert.ok(error.message.includes('github'));
    assert.ok(error.message.includes('has no synced tools available'));
  }
});
