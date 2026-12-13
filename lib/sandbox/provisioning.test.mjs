import test from 'node:test';
import assert from 'node:assert/strict';
import { decideProvision } from './provisioning.ts';

const base = {
  hasWorkspaceCredential: false,
  platformMachineId: null,
  chatMachineId: null,
  workspaceMachineId: null,
  activeMachineCount: 0,
  maxMachinesPerWorkspace: 1,
};

test('Sandbox provisioning: the platform machine serves every chat without a key', () => {
  assert.equal(
    decideProvision({ ...base, platformMachineId: 'm_shared', chatMachineId: 'm_chat' }),
    'platform',
  );
});

test('Sandbox provisioning: a workspace with its own key never touches the platform machine', () => {
  assert.equal(
    decideProvision({
      ...base,
      hasWorkspaceCredential: true,
      platformMachineId: 'm_shared',
      chatMachineId: 'm_chat',
      workspaceMachineId: 'm_theirs',
    }),
    'workspace-reuse',
  );
  assert.equal(
    decideProvision({ ...base, hasWorkspaceCredential: true, platformMachineId: 'm_shared' }),
    'workspace-create',
  );
});

test('Sandbox provisioning: a workspace on one machine shares it across its chats', () => {
  // The chat has no row of its own yet, but the workspace already runs a machine.
  assert.equal(
    decideProvision({ ...base, hasWorkspaceCredential: true, workspaceMachineId: 'm_theirs' }),
    'workspace-reuse',
  );
});

test('Sandbox provisioning: an existing machine is always reused', () => {
  assert.equal(
    decideProvision({ ...base, chatMachineId: 'm_1', activeMachineCount: 5 }),
    'reuse',
  );
});

test('Sandbox provisioning: a new chat creates a machine while there is room', () => {
  assert.equal(decideProvision({ ...base, activeMachineCount: 0 }), 'create');
  assert.equal(
    decideProvision({ ...base, activeMachineCount: 1, maxMachinesPerWorkspace: 2 }),
    'create',
  );
});

test('Sandbox provisioning: the cap blocks rather than over-provisions', () => {
  assert.equal(decideProvision({ ...base, activeMachineCount: 1 }), 'blocked');
  assert.equal(
    decideProvision({ ...base, activeMachineCount: 40, maxMachinesPerWorkspace: 40 }),
    'blocked',
  );
});
