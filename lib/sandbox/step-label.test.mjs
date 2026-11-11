import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_STEP_DETAIL_CHARS,
  describeComputerAction,
  parseComputerStep,
  previewOfDetail,
} from './step-label.ts';

test('Computer steps: a run reads as running code with the command beneath', () => {
  assert.deepEqual(parseComputerStep('Executing run_code: npm test...'), {
    detail: 'npm test',
    label: 'Running code',
    tool: 'run_code',
  });
  assert.deepEqual(parseComputerStep('Executing write_file: /data/home/app.py...'), {
    detail: '/data/home/app.py',
    label: 'Writing file',
    tool: 'write_file',
  });
  assert.deepEqual(parseComputerStep('Executing list_files...'), {
    detail: null,
    label: 'Listing files',
    tool: 'list_files',
  });
});

test('Computer steps: other tools are left to the integration path', () => {
  assert.equal(parseComputerStep('Executing 1_1_notion-ai-search...'), null);
  assert.equal(parseComputerStep('Searching web...'), null);
  assert.equal(parseComputerStep('Executing createArtifactDocument...'), null);
  assert.equal(parseComputerStep(''), null);
});

test('Computer steps: the call detail comes from the tool input', () => {
  assert.equal(
    describeComputerAction('run_code', { command: 'ls -la\nrm -rf /' }),
    'ls -la\nrm -rf /',
    'the whole command is carried, so it can be opened in full',
  );
  assert.equal(describeComputerAction('run_code', { command: '   ' }), null);
  assert.equal(describeComputerAction('run_code', {}), null);
  assert.equal(describeComputerAction('read_file', { path: 'notes.md' }), 'notes.md');
  assert.equal(describeComputerAction('write_file', { path: '  ' }), null);
  assert.equal(describeComputerAction('webSearch', { query: 'x' }), null);
});

test('Computer steps: the one-line preview does not leave a quote dangling', () => {
  const multiLine = describeComputerAction('run_code', { command: 'python3 -c "\nprint(1)\n" ' });
  assert.equal(previewOfDetail(multiLine), 'python3 -c');
  assert.equal(previewOfDetail(describeComputerAction('run_code', { command: "echo 'hi'" })), "echo 'hi'");
  assert.equal(previewOfDetail('ls -la'), 'ls -la');
  assert.equal(previewOfDetail('\n\n  git status  \nmore'), 'git status');
});

test('Computer steps: a command within the limit is kept whole', () => {
  const detail = describeComputerAction('run_code', { command: 'x'.repeat(400) });
  assert.equal(detail, 'x'.repeat(400), 'a readable command is not cut');
});

test('Computer steps: a runaway command is still bounded', () => {
  const detail = describeComputerAction('run_code', { command: 'y'.repeat(MAX_STEP_DETAIL_CHARS + 500) });
  assert.equal(detail.length, MAX_STEP_DETAIL_CHARS + 1);
  assert.ok(detail.endsWith('…'));
});

test('Computer steps: a command that spans lines still reads as running code', () => {
  const step = "Executing run_code: python3 - <<'PY'\nprint('hi')\nPY...";
  assert.deepEqual(parseComputerStep(step), {
    detail: "python3 - <<'PY'\nprint('hi')\nPY",
    label: 'Running code',
    tool: 'run_code',
  });
});

test('Computer steps: a capture of a page reads as a page capture', () => {
  assert.deepEqual(parseComputerStep('Executing screenshot: https://tuningfork.si...'), {
    detail: 'https://tuningfork.si',
    label: 'Capturing page',
    tool: 'screenshot',
  });
  assert.deepEqual(parseComputerStep('Executing screenshot...'), {
    detail: null,
    label: 'Taking screenshot',
    tool: 'screenshot',
  });
});
