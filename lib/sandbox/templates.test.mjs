import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPUTER_TEMPLATES,
  DEFAULT_COMPUTER_TEMPLATE,
  isComputerTemplate,
  templateOfScopes,
} from './templates.ts';

test('Sandbox templates: a key with no choice runs the tested Linux image', () => {
  assert.equal(DEFAULT_COMPUTER_TEMPLATE, 'agent-browser');
  assert.equal(templateOfScopes([]), 'agent-browser');
  assert.equal(templateOfScopes(null), 'agent-browser');
  assert.equal(templateOfScopes(undefined), 'agent-browser');
});

test('Sandbox templates: a saved choice is honoured', () => {
  assert.equal(templateOfScopes(['template:android']), 'android');
  assert.equal(templateOfScopes(['template:omarchy']), 'omarchy');
  assert.equal(templateOfScopes(['other', 'template:android']), 'android');
});

test('Sandbox templates: anything unrecognised falls back rather than failing', () => {
  assert.equal(templateOfScopes(['template:']), 'agent-browser');
  assert.equal(templateOfScopes(['template:universal']), 'agent-browser');
  assert.equal(templateOfScopes(['template:ci']), 'agent-browser');
  assert.equal(isComputerTemplate('ci'), false);
});

test('Sandbox templates: only images with a desktop are offered', () => {
  assert.deepEqual([...COMPUTER_TEMPLATES], ['agent-browser', 'android', 'omarchy']);
  for (const template of COMPUTER_TEMPLATES) assert.equal(isComputerTemplate(template), true);
});
