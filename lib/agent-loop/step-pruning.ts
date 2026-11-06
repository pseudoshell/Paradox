import type { ModelMessage, ToolResultPart } from 'ai';

/**
 * Keeps a long tool loop's context from growing without bound.
 *
 * Every step re-sends the whole transcript, and one sandbox command can return
 * tens of thousands of characters, so a turn that runs twenty steps would carry
 * the first command's full output twenty times. The newest results are sent as
 * the tool wrote them; anything older is trimmed to what the model needs to
 * remember the shape of that result. Nothing is dropped from the transcript, so
 * every tool call keeps its result and the provider's message validation still
 * holds.
 */
export interface StepPruningOptions {
  /** Tool results this close to the current step are sent as written. */
  recentResultsKept: number;
  /** The longest a recent tool result may be. */
  recentResultChars: number;
  /** The longest a tool result older than that may be. */
  olderResultChars: number;
}

export const STEP_PRUNING_DEFAULTS: StepPruningOptions = {
  recentResultsKept: 2,
  recentResultChars: 6_000,
  olderResultChars: 1_200,
};

const TRUNCATION_NOTE = (omitted: number) =>
  `\n… [${omitted} characters trimmed to keep this turn's context small]`;

function toolResultText(output: ToolResultPart['output']): string | null {
  switch (output.type) {
    case 'text':
    case 'error-text':
      return output.value;
    case 'json':
    case 'error-json':
      return JSON.stringify(output.value);
    default:
      return null;
  }
}

function truncate(text: string, limit: number): string {
  const head = text.slice(0, limit);
  return `${head}${TRUNCATION_NOTE(text.length - head.length)}`;
}

function pruneLimitFor(
  messages: ModelMessage[],
  options: StepPruningOptions,
): Map<number, number> {
  const toolIndexes: number[] = [];
  messages.forEach((message, index) => {
    if (message.role === 'tool') toolIndexes.push(index);
  });
  const recentFrom = Math.max(0, toolIndexes.length - options.recentResultsKept);
  const limits = new Map<number, number>();
  toolIndexes.forEach((index, order) => {
    limits.set(
      index,
      order >= recentFrom ? options.recentResultChars : options.olderResultChars,
    );
  });
  return limits;
}

/**
 * Returns the messages to send for the next step, with oversized tool results
 * trimmed. A transcript that needs no trimming is returned untouched.
 */
export function pruneStepMessages(
  messages: ModelMessage[],
  options: StepPruningOptions = STEP_PRUNING_DEFAULTS,
): ModelMessage[] {
  const limits = pruneLimitFor(messages, options);
  if (limits.size === 0) return messages;

  let prunedAny = false;
  const pruned = messages.map((message, index) => {
    const limit = limits.get(index);
    if (limit === undefined || message.role !== 'tool') return message;

    let changed = false;
    const content = message.content.map((part) => {
      if (part.type !== 'tool-result') return part;
      const text = toolResultText(part.output);
      if (text === null || text.length <= limit) return part;
      changed = true;
      return {
        ...part,
        output: { type: 'text' as const, value: truncate(text, limit) },
      };
    });

    if (!changed) return message;
    prunedAny = true;
    return { ...message, content };
  });

  return prunedAny ? pruned : messages;
}

/**
 * The `prepareStep` hook for a chat turn: the first step has nothing to prune,
 * every later step sends the transcript through the same policy.
 */
export function createStepPruner(
  options: StepPruningOptions = STEP_PRUNING_DEFAULTS,
): (input: {
  messages: ModelMessage[];
  stepNumber: number;
}) => { messages: ModelMessage[] } {
  return ({ messages, stepNumber }) => ({
    messages: stepNumber < 2 ? messages : pruneStepMessages(messages, options),
  });
}
