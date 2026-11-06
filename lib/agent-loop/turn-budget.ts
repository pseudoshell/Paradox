/**
 * How long one turn's tool loop may run.
 *
 * Every step is a model request that re-sends the transcript, so the budget is
 * the turn's cost ceiling as much as its patience. A turn that can drive the
 * computer needs room to plan, run, read the result, correct itself and
 * verify; a turn with only search or connector tools finishes in far fewer
 * steps; a turn with no tools never loops at all.
 *
 * When the budget runs out mid-work the loop stops because the step count is
 * spent, not because the model finished, so the message that ends the turn
 * carries a marker saying so and the timeline stops claiming the task
 * completed.
 */

export const TURN_STEP_BUDGET = {
  /** No tools at all: one model response and the turn is over. */
  none: 1,
  /** Search, connectors, artifacts: nothing to iterate against in a sandbox. */
  tools: 16,
  /** The computer is available, so the turn can run, read, fix and verify. */
  computer: 30,
} as const;

/** A ceiling no input can cross, so a bad configuration cannot open a runaway loop. */
export const TURN_STEP_BUDGET_CEILING = 40;

export interface TurnStepBudgetInput {
  canUseComputer: boolean;
  canUseTools: boolean;
}

/** The step budget for one turn, from what the turn is able to do. */
export function resolveTurnStepBudget(input: TurnStepBudgetInput): number {
  if (!input.canUseTools) return TURN_STEP_BUDGET.none;
  const budget = input.canUseComputer
    ? TURN_STEP_BUDGET.computer
    : TURN_STEP_BUDGET.tools;
  return Math.min(budget, TURN_STEP_BUDGET_CEILING);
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
export function formatTurnLimitMarker(input: {
  budget: number;
  steps: number;
}): string {
  return `<turn-limit steps="${input.steps}" budget="${input.budget}" />`;
}

const TURN_LIMIT_MARKER_PATTERN = /<turn-limit steps="(\d+)" budget="(\d+)" \/>/g;

export interface TurnLimitNotice {
  budget: number;
  steps: number;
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
      steps: Number(last[1]),
    },
  };
}
