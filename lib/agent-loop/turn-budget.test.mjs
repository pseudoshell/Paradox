import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TURN_STEP_BUDGET,
  TURN_STEP_BUDGET_CEILING,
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

test('a turn that can drive the computer gets room to iterate', () => {
  const computer = resolveTurnStepBudget({ canUseComputer: true, canUseTools: true });
  const toolsOnly = resolveTurnStepBudget({ canUseComputer: false, canUseTools: true });

  assert.equal(computer, TURN_STEP_BUDGET.computer);
  assert.equal(toolsOnly, TURN_STEP_BUDGET.tools);
  assert.ok(computer > 5, 'the old five-step cap could not finish a real task');
  assert.ok(computer > toolsOnly, 'computer turns need more steps than search alone');
});

test('no budget can exceed the ceiling', () => {
  const budget = resolveTurnStepBudget({ canUseComputer: true, canUseTools: true });

  assert.ok(budget <= TURN_STEP_BUDGET_CEILING);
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
  assert.deepEqual(parsed.turnLimit, { budget: 30, steps: 30 });
  assert.equal(parsed.cleanContent.trim(), 'Here is where I got to.');
});

test('a message without the marker is returned unchanged', () => {
  const content = 'All done. <search-loading query="Reading page" />';
  const parsed = parseTurnLimitMarkers(content);

  assert.equal(parsed.turnLimit, null);
  assert.equal(parsed.cleanContent, content);
});
