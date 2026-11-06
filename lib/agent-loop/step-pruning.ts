import type { ModelMessage, ToolResultPart } from 'ai';

/**
 * Keeps a tool loop's context inside the model it is talking to.
 *
 * The policy used to trim every tool result on every step, which made the
 * prompt a different byte string each time: on any model that caches a prompt
 * prefix, that turns a warm cache into a cold one on every step. A model with a
 * million-token window does not need the help either — thirty commands at the
 * twenty-thousand-character command cap are a sixth of it.
 *
 * So the transcript is left exactly as written while it fits, which keeps the
 * prefix stable and lets caching work, and is only trimmed once the turn would
 * fill most of the window. Trimming never drops a result, so the provider's
 * message validation still holds at that point.
 */
export interface StepPruningOptions {
  /** Tool results this close to the current step are sent as written. */
  recentResultsKept: number;
  /** The longest a recent tool result may be. */
  recentResultChars: number;
  /** The longest a tool result older than that may be. */
  olderResultChars: number;
}

export interface StepPrunerOptions {
  /** The model's context window. Defaults to a conservative window. */
  contextTokens?: number;
  /** The trimming policy, used only when the turn outgrows the window. */
  pruning?: StepPruningOptions;
}

export const STEP_PRUNING_DEFAULTS: StepPruningOptions = {
  recentResultsKept: 2,
  recentResultChars: 6_000,
  olderResultChars: 1_200,
};

/** What to assume when a model does not say how much it can hold. */
export const DEFAULT_CONTEXT_TOKENS = 128_000;

/** The share of the window a turn may fill before trimming starts. */
export const PROMPT_FILL_RATIO = 0.6;

/** Rough characters per token, for deciding whether a prompt is getting big. */
const CHARS_PER_TOKEN = 4;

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

/**
 * How much of the window a transcript would take, from its characters. An
 * estimate is enough here: the decision is a fraction of a window, not a bill.
 */
export function estimatePromptTokens(messages: ModelMessage[]): number {
  let chars = 0;
  for (const message of messages) {
    if (typeof message.content === 'string') {
      chars += message.content.length;
      continue;
    }
    for (const part of message.content) {
      switch (part.type) {
        case 'text':
          chars += part.text.length;
          break;
        case 'tool-call':
          chars += part.toolName.length + JSON.stringify(part.input ?? {}).length;
          break;
        case 'tool-result': {
          const text = toolResultText(part.output);
          chars += text?.length ?? 0;
          break;
        }
        default:
          break;
      }
    }
  }
  return Math.ceil(chars / CHARS_PER_TOKEN);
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
 * Returns the messages to send, with oversized tool results trimmed. A
 * transcript that needs no trimming is returned untouched.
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
 * The `prepareStep` hook for a chat turn. The first step has nothing to decide,
 * and every later step sends the transcript exactly as it stands unless the
 * turn would fill more than {@link PROMPT_FILL_RATIO} of the model's window.
 */
export function createStepPruner(
  options: StepPrunerOptions = {},
): (input: {
  messages: ModelMessage[];
  stepNumber: number;
}) => { messages: ModelMessage[] } {
  const contextTokens = options.contextTokens ?? DEFAULT_CONTEXT_TOKENS;
  const pruning = options.pruning ?? STEP_PRUNING_DEFAULTS;
  const budget = Math.max(1, Math.floor(contextTokens * PROMPT_FILL_RATIO));

  return ({ messages, stepNumber }) => {
    if (stepNumber < 2) return { messages };
    if (estimatePromptTokens(messages) <= budget) return { messages };
    return { messages: pruneStepMessages(messages, pruning) };
  };
}
