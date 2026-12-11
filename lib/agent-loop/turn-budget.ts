/**
 * How long one turn's tool loop may run.
 *
 * A turn runs for as long as the model keeps making progress. The step count is
 * not a patience budget any more — it only stops a loop that never converges —
 * and a wall-clock deadline stops the turn itself before the request is cut
 * off. Both are cost guards: every step is a model request that re-sends the
 * transcript, so an unbounded loop is a bill, not a feature.
 *
 * When either guard ends a turn mid-work, the loop stopped because the step
 * count or the clock ran out, not because the model finished, so the message
 * that ends the turn carries a marker saying so and the timeline stops claiming
 * the task completed.
 */

export const TURN_STEP_BUDGET = {
  /** No tools at all: one model response and the turn is over. */
  none: 1,
  /** Any turn that has tools to call: as many steps as it keeps using. */
  tools: 200,
} as const;

/**
 * How long a turn may run before the loop stops itself.
 *
 * The chat functions declare a 60-second ceiling — what this project's Hobby
 * plan allows — and Vercel kills the invocation at that point without telling
 * anyone. Stopping a few seconds earlier means the turn ends with a marker the
 * reader can continue from instead of a silent death mid-answer. The margin
 * covers the step in flight and the write that persists the answer.
 */
export const TURN_TIME_BUDGET_MS = 52_000;

/** The function ceiling these routes declare in `maxDuration`. */
export const TURN_FUNCTION_CEILING_MS = 60_000;

export interface TurnStepBudgetInput {
  canUseTools: boolean;
  /** Kept for callers that decide from the whole tool set. */
  canUseComputer?: boolean;
}

/** The step budget for one turn, from what the turn is able to do. */
export function resolveTurnStepBudget(input: TurnStepBudgetInput): number {
  return input.canUseTools ? TURN_STEP_BUDGET.tools : TURN_STEP_BUDGET.none;
}

/**
 * A stop condition for the wall clock: the loop ends once the turn has run for
 * its whole budget, so a request is never cut off mid-answer by its own
 * timeout.
 */
export function createTurnDeadline(
  startedAt: number = Date.now(),
  budgetMs: number = TURN_TIME_BUDGET_MS,
): () => boolean {
  return () => Date.now() - startedAt >= budgetMs;
}

/**
 * True when the loop stopped while the model still wanted tools: the budget
 * ended the turn, not the model. The step budget is the only stop condition,
 * so this is also the exhaustion signal for the stream.
 */
export function isTurnBudgetExhausted(
  finishReason: string | null | undefined,
): boolean {
  return finishReason === 'tool-calls';
}

/**
 * The marker an assistant message carries when the budget ended the turn.
 *
 * It rides the message text like the step markers, so the timeline can show
 * the pause live and history shows the same record after a reload.
 */
export type TurnLimitReason = 'steps' | 'time';

export function formatTurnLimitMarker(input: {
  budget: number;
  steps: number;
  reason?: TurnLimitReason;
}): string {
  const reason = input.reason && input.reason !== 'steps' ? ` reason="${input.reason}"` : '';
  return `<turn-limit steps="${input.steps}" budget="${input.budget}"${reason} />`;
}

const TURN_LIMIT_MARKER_PATTERN =
  /<turn-limit steps="(\d+)" budget="(\d+)"(?: reason="(\w+)")? \/>/g;

export interface TurnLimitNotice {
  budget: number;
  steps: number;
  reason: TurnLimitReason;
}

/** Splits the pause marker out of a message, leaving the text it surrounded. */
export function parseTurnLimitMarkers(content: string): {
  cleanContent: string;
  turnLimit: TurnLimitNotice | null;
} {
  TURN_LIMIT_MARKER_PATTERN.lastIndex = 0;
  const matches = Array.from(content.matchAll(TURN_LIMIT_MARKER_PATTERN));
  if (matches.length === 0) {
    return { cleanContent: content, turnLimit: null };
  }
  const last = matches[matches.length - 1];
  return {
    cleanContent: content.replace(TURN_LIMIT_MARKER_PATTERN, ''),
    turnLimit: {
      budget: Number(last[2]),
      reason: last[3] === 'time' ? 'time' : 'steps',
      steps: Number(last[1]),
    },
  };
}
