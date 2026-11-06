import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STEP_PRUNING_DEFAULTS,
  createStepPruner,
  pruneStepMessages,
} from './step-pruning.ts';

function textResult(toolCallId, value) {
  return {
    type: 'tool-result',
    toolCallId,
    toolName: 'run_code',
    output: { type: 'text', value },
  };
}

function toolMessage(toolCallId, value) {
  return { role: 'tool', content: [textResult(toolCallId, value)] };
}

function assistantCall(toolCallId) {
  return {
    role: 'assistant',
    content: [{ type: 'tool-call', toolCallId, toolName: 'run_code', input: {} }],
  };
}

test('a transcript inside the limits is returned untouched', () => {
  const messages = [
    { role: 'user', content: 'run it' },
    assistantCall('a'),
    toolMessage('a', 'short output'),
  ];

  assert.equal(pruneStepMessages(messages), messages);
});

test('an oversized recent result is trimmed but keeps its head', () => {
  const value = 'x'.repeat(STEP_PRUNING_DEFAULTS.recentResultChars + 500);
  const messages = [assistantCall('a'), toolMessage('a', value)];

  const pruned = pruneStepMessages(messages)[1];
  const output = pruned.content[0].output;

  assert.equal(output.type, 'text');
  assert.ok(output.value.length < value.length);
  assert.ok(output.value.startsWith('x'.repeat(64)));
  assert.match(output.value, /characters trimmed to keep this turn's context small/);
});

test('older results are trimmed harder than recent ones', () => {
  const value = 'y'.repeat(STEP_PRUNING_DEFAULTS.recentResultChars - 100);
  const messages = [
    assistantCall('a'),
    toolMessage('a', value),
    assistantCall('b'),
    toolMessage('b', value),
    assistantCall('c'),
    toolMessage('c', 'small'),
  ];

  const pruned = pruneStepMessages(messages);
  const older = pruned[1].content[0].output.value;
  const recent = pruned[3].content[0].output.value;

  assert.ok(older.length < recent.length);
  assert.ok(older.length <= STEP_PRUNING_DEFAULTS.olderResultChars + 200);
  assert.equal(recent, value, 'the newest results are sent as the tool wrote them');
});

test('json results are trimmed as text so the model still reads them', () => {
  const payload = { stdout: 'z'.repeat(STEP_PRUNING_DEFAULTS.recentResultChars) };
  const messages = [
    {
      role: 'assistant',
      content: [{ type: 'tool-call', toolCallId: 'a', toolName: 'run_code', input: {} }],
    },
    {
      role: 'tool',
      content: [{
        type: 'tool-result',
        toolCallId: 'a',
        toolName: 'run_code',
        output: { type: 'json', value: payload },
      }],
    },
  ];

  const pruned = pruneStepMessages(messages)[1];
  const output = pruned.content[0].output;

  assert.equal(output.type, 'text');
  assert.match(output.value, /^\{/);
});

test('every tool call keeps a result, so the transcript stays valid', () => {
  const value = 'q'.repeat(STEP_PRUNING_DEFAULTS.recentResultChars * 2);
  const messages = [
    assistantCall('a'),
    toolMessage('a', value),
    assistantCall('b'),
    toolMessage('b', value),
    assistantCall('c'),
    toolMessage('c', value),
  ];

  const pruned = pruneStepMessages(messages);

  assert.equal(pruned.length, messages.length);
  pruned.forEach((message) => {
    if (message.role !== 'tool') return;
    assert.equal(message.content[0].type, 'tool-result');
    assert.ok(message.content[0].output.value.length > 0);
  });
});

test('the input transcript is not mutated', () => {
  const value = 'w'.repeat(STEP_PRUNING_DEFAULTS.recentResultChars + 10);
  const messages = [assistantCall('a'), toolMessage('a', value)];
  const before = JSON.stringify(messages);

  pruneStepMessages(messages);

  assert.equal(JSON.stringify(messages), before);
});

test('the step pruner leaves the first step alone', () => {
  const pruner = createStepPruner();
  const messages = [assistantCall('a'), toolMessage('a', 'x'.repeat(10_000))];

  assert.equal(pruner({ messages, stepNumber: 1 }).messages, messages);
});

test('a transcript inside the model window is sent untouched on every step', () => {
  const pruner = createStepPruner({ contextTokens: 1_000_000 });
  const messages = [];
  for (let index = 0; index < 20; index += 1) {
    messages.push(assistantCall(`call-${index}`));
    messages.push(toolMessage(`call-${index}`, 'x'.repeat(20_000)));
  }

  for (const stepNumber of [2, 5, 20]) {
    assert.equal(
      pruner({ messages, stepNumber }).messages,
      messages,
      'a stable prompt prefix is what lets a provider cache it',
    );
  }
});

test('the default window keeps an ordinary turn untouched', () => {
  const pruner = createStepPruner();
  const messages = [assistantCall('a'), toolMessage('a', 'x'.repeat(12_000))];

  assert.equal(pruner({ messages, stepNumber: 4 }).messages, messages);
});

test('a turn that outgrows its window is trimmed', () => {
  const pruner = createStepPruner({ contextTokens: 8_000 });
  const messages = [assistantCall('a'), toolMessage('a', 'x'.repeat(40_000))];

  const pruned = pruner({ messages, stepNumber: 3 }).messages;
  assert.notEqual(pruned, messages);
  assert.ok(pruned[1].content[0].output.value.length < 40_000);
});

test('the pruning policy is the caller’s when trimming does start', () => {
  const pruner = createStepPruner({
    contextTokens: 8_000,
    pruning: { recentResultsKept: 1, recentResultChars: 500, olderResultChars: 100 },
  });
  const messages = [assistantCall('a'), toolMessage('a', 'x'.repeat(40_000))];

  const output = pruner({ messages, stepNumber: 2 }).messages[1].content[0].output;
  assert.ok(output.value.length <= 500 + 200);
});
