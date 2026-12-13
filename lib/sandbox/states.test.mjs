import test from 'node:test';
import assert from 'node:assert/strict';
import { machineStateLabel } from './states.ts';

test('Sandbox states: a paused machine reads as sleeping, not suspended', () => {
  assert.equal(machineStateLabel('suspended'), 'sleeping');
  assert.equal(machineStateLabel('stopped'), 'sleeping');
});

test('Sandbox states: the working states read plainly', () => {
  assert.equal(machineStateLabel('running'), 'running');
  assert.equal(machineStateLabel('resuming'), 'starting');
  assert.equal(machineStateLabel('creating'), 'starting');
  assert.equal(machineStateLabel('error'), 'needs attention');
});

test('Sandbox states: an unknown or empty state never renders a blank', () => {
  assert.equal(machineStateLabel(''), 'ready');
  assert.equal(machineStateLabel('  '), 'ready');
  assert.equal(machineStateLabel('hibernating'), 'hibernating');
});
