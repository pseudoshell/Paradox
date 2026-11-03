import test from 'node:test';
import assert from 'node:assert/strict';
import { describeComputerAction, parseComputerStep } from './step-label.ts';

test('Computer steps: a run reads as running code with the command beneath', () => {
  assert.deepEqual(parseComputerStep('Executing run_code: npm test...'), {
    detail: 'npm test',
    label: 'Running code',
  });
  assert.deepEqual(parseComputerStep('Executing write_file: /data/home/app.py...'), {
    detail: '/data/home/app.py',
    label: 'Writing file',
  });
  assert.deepEqual(parseComputerStep('Executing list_files...'), {
    detail: null,
    label: 'Listing files',
  });
});

test('Computer steps: other tools are left to the integration path', () => {
  assert.equal(parseComputerStep('Executing 1_1_notion-ai-search...'), null);
  assert.equal(parseComputerStep('Searching web...'), null);
  assert.equal(parseComputerStep('Executing createArtifactDocument...'), null);
  assert.equal(parseComputerStep(''), null);
});

test('Computer steps: the call detail comes from the tool input', () => {
  assert.equal(describeComputerAction('run_code', { command: 'ls -la\nrm -rf /' }), 'ls -la');
  assert.equal(describeComputerAction('run_code', { command: '   ' }), null);
  assert.equal(describeComputerAction('run_code', {}), null);
  assert.equal(describeComputerAction('read_file', { path: 'notes.md' }), 'notes.md');
  assert.equal(describeComputerAction('write_file', { path: '  ' }), null);
  assert.equal(describeComputerAction('webSearch', { query: 'x' }), null);
});

test('Computer steps: a command that opens a quote does not leave it dangling', () => {
  assert.equal(describeComputerAction('run_code', { command: 'python3 -c "\nprint(1)\n" ' }), 'python3 -c');
  assert.equal(describeComputerAction('run_code', { command: "echo 'hi'" }), "echo 'hi'");
});

test('Computer steps: a long command is shortened for the label', () => {
  const detail = describeComputerAction('run_code', { command: 'x'.repeat(400) });
  assert.ok(detail.length <= 101);
  assert.ok(detail.endsWith('…'));
});
