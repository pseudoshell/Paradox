import test from 'node:test';
import assert from 'node:assert/strict';

// Helper function to test pure navigation calculation logic
function calculateNextIndex(currentIndex, key, itemCount, ctrlKey = false) {
  if (itemCount === 0) return 0;

  const isEmacsNext = ctrlKey && (key === 'n' || key === 'j');
  const isEmacsPrev = ctrlKey && (key === 'p' || key === 'k');

  if (key === 'ArrowDown' || isEmacsNext) {
    return Math.min(currentIndex + 1, itemCount - 1);
  }
  if (key === 'ArrowUp' || isEmacsPrev) {
    return Math.max(currentIndex - 1, 0);
  }
  if (key === 'Home') {
    return 0;
  }
  if (key === 'End') {
    return itemCount - 1;
  }
  if (key === 'PageDown') {
    return Math.min(currentIndex + 5, itemCount - 1);
  }
  if (key === 'PageUp') {
    return Math.max(currentIndex - 5, 0);
  }
  return currentIndex;
}

// Helper to simulate pointer-keyboard arbitration state machine
class PointerArbitrator {
  constructor() {
    this.isKeyboardNavActive = false;
    this.isPointerNavigationEnabled = false;
    this.lastMousePos = { x: -1, y: -1 };
  }

  onKeyDown() {
    this.isKeyboardNavActive = true;
    this.isPointerNavigationEnabled = false;
  }

  onPointerMove(clientX, clientY) {
    if (clientX === this.lastMousePos.x && clientY === this.lastMousePos.y) {
      // Synthetic event caused by list scrolling underneath stationary cursor
      return false;
    }
    this.lastMousePos = { x: clientX, y: clientY };
    this.isKeyboardNavActive = false;
    this.isPointerNavigationEnabled = true;
    return true;
  }

  shouldHighlightOnPointerHover() {
    return !this.isKeyboardNavActive;
  }
}

test('keyboard navigation clamps within list bounds without wrap-around', () => {
  const itemCount = 5;

  // ArrowDown clamps at bottom
  let index = 0;
  index = calculateNextIndex(index, 'ArrowDown', itemCount);
  assert.equal(index, 1);
  index = calculateNextIndex(index, 'ArrowDown', itemCount);
  assert.equal(index, 2);
  index = calculateNextIndex(4, 'ArrowDown', itemCount);
  assert.equal(index, 4);

  // ArrowUp clamps at top
  index = calculateNextIndex(4, 'ArrowUp', itemCount);
  assert.equal(index, 3);
  index = calculateNextIndex(0, 'ArrowUp', itemCount);
  assert.equal(index, 0);
});

test('supports Home, End, PageUp, and PageDown jumps', () => {
  const itemCount = 20;

  assert.equal(calculateNextIndex(10, 'Home', itemCount), 0);
  assert.equal(calculateNextIndex(10, 'End', itemCount), 19);
  assert.equal(calculateNextIndex(2, 'PageDown', itemCount), 7);
  assert.equal(calculateNextIndex(18, 'PageDown', itemCount), 19); // Clamps at end
  assert.equal(calculateNextIndex(14, 'PageUp', itemCount), 9);
  assert.equal(calculateNextIndex(3, 'PageUp', itemCount), 0); // Clamps at start
});

test('supports standard Emacs navigation keys (Ctrl+N, Ctrl+P, Ctrl+J, Ctrl+K)', () => {
  const itemCount = 10;

  assert.equal(calculateNextIndex(2, 'n', itemCount, true), 3);
  assert.equal(calculateNextIndex(2, 'j', itemCount, true), 3);
  assert.equal(calculateNextIndex(5, 'p', itemCount, true), 4);
  assert.equal(calculateNextIndex(5, 'k', itemCount, true), 4);

  // Without Ctrl, regular letters do not navigate
  assert.equal(calculateNextIndex(2, 'n', itemCount, false), 2);
  assert.equal(calculateNextIndex(5, 'p', itemCount, false), 5);
});

test('pointer arbitration suppresses synthetic scroll-induced mouse hover', () => {
  const arbitrator = new PointerArbitrator();

  // 1. Initial mouse movement over list at position (100, 200)
  assert.equal(arbitrator.onPointerMove(100, 200), true);
  assert.equal(arbitrator.shouldHighlightOnPointerHover(), true);

  // 2. User starts navigating with keyboard
  arbitrator.onKeyDown();
  assert.equal(arbitrator.isKeyboardNavActive, true);
  assert.equal(arbitrator.shouldHighlightOnPointerHover(), false);

  // 3. List scrolls underneath stationary cursor (fires synthetic pointer event with identical clientX, clientY)
  assert.equal(arbitrator.onPointerMove(100, 200), false);
  // Hover must REMAIN suppressed so the stationary cursor does not override arrow key navigation!
  assert.equal(arbitrator.shouldHighlightOnPointerHover(), false);

  // 4. User genuinely moves the physical mouse to (105, 202)
  assert.equal(arbitrator.onPointerMove(105, 202), true);
  assert.equal(arbitrator.isKeyboardNavActive, false);
  assert.equal(arbitrator.shouldHighlightOnPointerHover(), true);
});
