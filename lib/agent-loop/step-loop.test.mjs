import assert from 'node:assert/strict';
import test from 'node:test';
import { stepCountIs, streamText, tool } from 'ai';
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test';
import { z } from 'zod';
import {
  createTurnDeadline,
  formatTurnLimitMarker,
  isTurnBudgetExhausted,
  parseTurnLimitMarkers,
  resolveTurnStepBudget,
} from './turn-budget.ts';
import { createStepPruner, STEP_PRUNING_DEFAULTS } from './step-pruning.ts';

const TOOL_OUTPUT = 'row, state, population\n'.repeat(2000);

/**
 * A model that asks for one sandbox command per step until `turnCount` steps
 * have passed, then answers. It records the prompt of every request so a test
 * can see exactly what each step would have sent to a provider.
 */
function toolLoopModel(turnCount) {
  const prompts = [];
  let turn = 0;

  const model = new MockLanguageModelV3({
    doStream: async (options) => {
      prompts.push(options.prompt);
      turn += 1;
      const wantsTool = turn <= turnCount;

      return {
        stream: convertArrayToReadableStream([
          { type: 'stream-start', warnings: [] },
          ...(wantsTool
            ? [
                {
                  type: 'tool-call',
                  toolCallId: `call-${turn}`,
                  toolName: 'run_code',
                  input: JSON.stringify({ command: `step ${turn}` }),
                },
              ]
            : [{ type: 'text-start', id: 'text-1' },
               { type: 'text-delta', id: 'text-1', delta: `Finished after ${turn - 1} commands.` },
               { type: 'text-end', id: 'text-1' }]),
          {
            type: 'finish',
            finishReason: {
              unified: wantsTool ? 'tool-calls' : 'stop',
              raw: wantsTool ? 'tool_calls' : 'stop',
            },
            usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
          },
        ]),
        request: { body: '' },
      };
    },
  });

  return { model, prompts };
}

function runCodeTool() {
  return {
    run_code: tool({
      description: 'Runs a shell command.',
      inputSchema: z.object({ command: z.string() }),
      execute: async ({ command }) => ({ stdout: `${command}: ${TOOL_OUTPUT}`, exitCode: 0 }),
    }),
  };
}

test('a turn that spends its budget reports exhaustion instead of finishing', async () => {
  const { model } = toolLoopModel(10);
  const result = streamText({
    model,
    prompt: 'Keep working.',
    tools: runCodeTool(),
    stopWhen: stepCountIs(3),
  });

  for await (const _ of result.textStream) { /* drain */ }
  const [finishReason, steps] = await Promise.all([result.finishReason, result.steps]);

  assert.equal(steps.length, 3);
  assert.equal(finishReason, 'tool-calls');
  assert.equal(isTurnBudgetExhausted(finishReason), true);

  const parsed = parseTurnLimitMarkers(
    `\n\n${formatTurnLimitMarker({ budget: 3, steps: steps.length })}`,
  );
  assert.deepEqual(parsed.turnLimit, { budget: 3, reason: 'steps', steps: 3 });
});

test('a turn that finishes on its own is not marked as paused', async () => {
  const { model } = toolLoopModel(2);
  const result = streamText({
    model,
    prompt: 'Keep working.',
    tools: runCodeTool(),
    stopWhen: stepCountIs(30),
  });

  let text = '';
  for await (const chunk of result.textStream) text += chunk;
  const [finishReason, steps] = await Promise.all([result.finishReason, result.steps]);

  assert.equal(steps.length, 3);
  assert.equal(finishReason, 'stop');
  assert.equal(isTurnBudgetExhausted(finishReason), false);
  assert.match(text, /Finished after 2 commands/);
});

test('later steps send trimmed tool results while keeping every call paired', async () => {
  const { model, prompts } = toolLoopModel(4);
  const result = streamText({
    model,
    prompt: 'Keep working.',
    tools: runCodeTool(),
    stopWhen: stepCountIs(6),
    prepareStep: createStepPruner({ contextTokens: 40_000 }),
  });

  for await (const _ of result.textStream) { /* drain */ }
  await result.steps;

  const toolParts = (prompt) =>
    prompt
      .flatMap((message) => (message.role === 'tool' ? message.content : []))
      .filter((part) => part.type === 'tool-result');

  const firstStep = toolParts(prompts[0]);
  const lastStep = toolParts(prompts[prompts.length - 1]);

  assert.equal(firstStep.length, 0, 'the first step has no results to send');
  assert.equal(lastStep.length, 4, 'every executed command still has its result');
  const untouched = toolParts(prompts[1])[0].output;
  assert.equal(
    untouched.type,
    'json',
    'a step that still fits the window sends the result as the tool wrote it, not rewritten',
  );
  assert.ok(untouched.value.stdout.includes(TOOL_OUTPUT), 'the whole result is still there');
  assert.ok(
    lastStep[0].output.value.length < TOOL_OUTPUT.length,
    'the oldest result is trimmed',
  );
  assert.ok(
    lastStep[0].output.value.length <= STEP_PRUNING_DEFAULTS.olderResultChars + 200,
    'an old result keeps only its head',
  );
  assert.ok(
    lastStep[lastStep.length - 1].output.value.length
      > lastStep[0].output.value.length,
    'a recent result keeps more than an old one',
  );

  const sentChars = lastStep.reduce((total, part) => total + part.output.value.length, 0);
  assert.ok(
    sentChars < TOOL_OUTPUT.length,
    `four results would be ${TOOL_OUTPUT.length * 4} characters unpruned, sent ${sentChars}`,
  );
});

test('a turn keeps working until the model is done, past the old caps', async () => {
  const { model, prompts } = toolLoopModel(60);
  const result = streamText({
    model,
    prompt: 'Keep working.',
    tools: runCodeTool(),
    stopWhen: [
      stepCountIs(resolveTurnStepBudget({ canUseTools: true })),
      createTurnDeadline(),
    ],
  });

  for await (const _ of result.textStream) { /* drain */ }

  const steps = await result.steps;
  assert.equal(steps.length, 61, 'sixty commands ran and the model still answered');
  assert.equal(await result.finishReason, 'stop');
  assert.equal(parseTurnLimitMarkers(steps.at(-1).text).turnLimit, null, 'nothing was cut short');
  assert.equal(prompts.length, 61);
});
