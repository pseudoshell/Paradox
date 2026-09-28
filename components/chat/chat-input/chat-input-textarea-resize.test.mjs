import test from 'node:test';
import assert from 'node:assert/strict';

// Test simulation of textarea auto-resize and submit reset mechanics
test('ComposerTextarea resize: expanded mode with empty query resets to auto/single-line height', () => {
  // Simulate textarea element state
  const textareaMock = {
    value: 'This is a long multi-line search query\nwith multiple lines of text\nthat expanded the input bar to 160px.',
    style: { height: '160px' },
    scrollHeight: 160,
  };

  const expanded = true; // Search mode is ON
  let previousLength = textareaMock.value.length;

  function adjustTextareaHeight(forceShrink = false) {
    if (!expanded) {
      if (textareaMock.style.height !== '24px') {
        textareaMock.style.height = '24px';
      }
      return;
    }
    const currentLen = textareaMock.value.length;
    if (currentLen === 0) {
      textareaMock.style.height = 'auto';
      previousLength = 0;
      return;
    }

    const isShrinking = forceShrink || currentLen < previousLength;
    previousLength = currentLen;

    if (isShrinking) {
      textareaMock.style.height = 'auto';
    }
    const maxHeight = 160;
    const newHeight = Math.min(textareaMock.scrollHeight, maxHeight);
    textareaMock.style.height = `${newHeight}px`;
  }

  // Verify before submit: height is 160px
  assert.equal(textareaMock.style.height, '160px');

  // Simulate submit action (e.g. pressing Enter in search mode)
  // 1. Text is cleared
  textareaMock.value = '';
  // 2. submit handler resets DOM node
  textareaMock.style.height = expanded ? 'auto' : '24px';
  previousLength = 0;

  // 3. Layout effect executes adjustTextareaHeight(true)
  adjustTextareaHeight(true);

  // The textarea height MUST be 'auto' (natural 1-line height) and NOT 160px
  assert.equal(textareaMock.style.height, 'auto');
  assert.equal(previousLength, 0);
});

test('ComposerTextarea style prop: correctly yields auto when value is empty and expanded is true', () => {
  function getStyle(expanded, value) {
    return {
      height: expanded ? (Boolean(value) ? undefined : 'auto') : '24px',
      fieldSizing: 'content',
    };
  }

  // When search mode is ON and value is empty:
  const emptySearchStyle = getStyle(true, '');
  assert.equal(emptySearchStyle.height, 'auto', 'Empty search input should have height: auto to avoid lingering expanded height');

  // When search mode is ON and value has text:
  const textSearchStyle = getStyle(true, 'hello world');
  assert.equal(textSearchStyle.height, undefined, 'Input with text leaves height to JS controller');

  // When search mode is OFF:
  const collapsedStyle = getStyle(false, '');
  assert.equal(collapsedStyle.height, '24px', 'Collapsed input has fixed 24px height');
});
