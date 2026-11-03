import test from 'node:test';
import assert from 'node:assert/strict';
import { decideProvision } from './provisioning.ts';

test('Sandbox provisioning: an existing machine is always reused', () => {
  assert.equal(decideProvision({ activeMachineCount: 5, existingMachineId: 'm_1', maxMachinesPerWorkspace: 1 }), 'reuse');
});

test('Sandbox provisioning: a new chat creates a machine while there is room', () => {
  assert.equal(decideProvision({ activeMachineCount: 0, existingMachineId: null, maxMachinesPerWorkspace: 1 }), 'create');
  assert.equal(decideProvision({ activeMachineCount: 1, existingMachineId: null, maxMachinesPerWorkspace: 2 }), 'create');
});

test('Sandbox provisioning: the cap blocks rather than over-provisions', () => {
  assert.equal(decideProvision({ activeMachineCount: 1, existingMachineId: null, maxMachinesPerWorkspace: 1 }), 'blocked');
  assert.equal(decideProvision({ activeMachineCount: 40, existingMachineId: null, maxMachinesPerWorkspace: 40 }), 'blocked');
});
