import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TURN_FUNCTION_CEILING_MS,
  TURN_STEP_BUDGET,
  TURN_TIME_BUDGET_MS,
  createTurnDeadline,
  formatTurnLimitMarker,
  isTurnBudgetExhausted,
  parseTurnLimitMarkers,
  resolveTurnStepBudget,
} from './turn-budget.ts';

test('a turn with no tools gets a single step', () => {
  assert.equal(
    resolveTurnStepBudget({ canUseComputer: false, canUseTools: false }),
    TURN_STEP_BUDGET.none,
  );
});

test('a turn with tools runs for as long as it keeps working', () => {
  const budget = resolveTurnStepBudget({ canUseComputer: true, canUseTools: true });

  assert.equal(budget, TURN_STEP_BUDGET.tools);
  assert.ok(budget > 40, 'a real task used to be cut off well before this');
});

test('the step count only stops a loop that never converges', () => {
  const budget = resolveTurnStepBudget({ canUseTools: true });

  assert.ok(budget >= 100, 'the loop is meant to end when the model is done, not at a small number');
});

test('the turn budget leaves room under the function ceiling', () => {
  const margin = TURN_FUNCTION_CEILING_MS - TURN_TIME_BUDGET_MS;

  assert.ok(TURN_TIME_BUDGET_MS >= 120_000, 'a turn needs minutes, not seconds, for real work');
  assert.ok(margin >= 5_000, 'a turn must stop itself before the platform kills it');
});

test('the deadline ends a turn that runs too long', () => {
  const now = Date.now();

  assert.equal(createTurnDeadline(now - TURN_TIME_BUDGET_MS - 1)(), true);
  assert.equal(createTurnDeadline(now - Math.floor(TURN_TIME_BUDGET_MS / 2))(), false);
  assert.equal(createTurnDeadline(now, 0)(), true, 'a zero budget is already spent');
});

test('a turn that runs out of time says so in its marker', () => {
  const marker = formatTurnLimitMarker({ budget: 200, reason: 'time', steps: 41 });

  assert.equal(marker, '<turn-limit steps="41" budget="200" reason="time" />');
  assert.deepEqual(parseTurnLimitMarkers(marker).turnLimit, {
    budget: 200,
    reason: 'time',
    steps: 41,
  });
});

test('only a finish that still wants tools counts as exhausted', () => {
  assert.equal(isTurnBudgetExhausted('tool-calls'), true);
  for (const reason of ['stop', 'length', 'error', 'content-filter', undefined, null]) {
    assert.equal(isTurnBudgetExhausted(reason), false);
  }
});

test('the pause marker round-trips and leaves the text around it', () => {
  const marker = formatTurnLimitMarker({ budget: 30, steps: 30 });
  assert.equal(marker, '<turn-limit steps="30" budget="30" />');

  const parsed = parseTurnLimitMarkers(`Here is where I got to.\n\n${marker}`);
  assert.deepEqual(parsed.turnLimit, { budget: 30, reason: 'steps', steps: 30 });
  assert.equal(parsed.cleanContent.trim(), 'Here is where I got to.');
});

test('a message without the marker is returned unchanged', () => {
  const content = 'All done. <search-loading query="Reading page" />';
  const parsed = parseTurnLimitMarkers(content);

  assert.equal(parsed.turnLimit, null);
  assert.equal(parsed.cleanContent, content);
});
