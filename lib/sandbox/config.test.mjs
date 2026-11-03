import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_COMMAND_TIMEOUT_MS,
  DEFAULT_MAX_OUTPUT_CHARS,
  DEFAULT_SANDBOX_TEMPLATE,
  isSandboxAvailable,
  readSandboxConfig,
} from './config.ts';

test('Sandbox config: off unless the flag is set', () => {
  assert.equal(readSandboxConfig({ INSTABOX_API_KEY: 'ibk_x' }).enabled, false);
  assert.equal(isSandboxAvailable(readSandboxConfig({ INSTABOX_API_KEY: 'ibk_x' })), false);
  assert.equal(readSandboxConfig({ AGENT_COMPUTER_ENABLED: 'true' }).enabled, true);
  assert.equal(readSandboxConfig({ AGENT_COMPUTER_ENABLED: '1' }).enabled, true);
  assert.equal(readSandboxConfig({ AGENT_COMPUTER_ENABLED: 'no' }).enabled, false);
});

test('Sandbox config: a flag without a key is not available', () => {
  const config = readSandboxConfig({ AGENT_COMPUTER_ENABLED: 'true' });
  assert.equal(config.apiKey, null);
  assert.equal(isSandboxAvailable(config), false);
});

test('Sandbox config: defaults are stable', () => {
  const config = readSandboxConfig({ AGENT_COMPUTER_ENABLED: 'true', INSTABOX_API_KEY: 'ibk_x' });
  assert.equal(config.template, DEFAULT_SANDBOX_TEMPLATE);
  assert.equal(config.commandTimeoutMs, DEFAULT_COMMAND_TIMEOUT_MS);
  assert.equal(config.maxOutputChars, DEFAULT_MAX_OUTPUT_CHARS);
  assert.equal(config.maxMachinesPerWorkspace, 1);
  assert.equal(isSandboxAvailable(config), true);
});

test('Sandbox config: an explicit machine puts every chat on that one box', () => {
  const shared = readSandboxConfig({ INSTABOX_MACHINE_ID: ' m_abc ', INSTABOX_API_KEY: 'ibk_x' });
  assert.equal(shared.machineId, 'm_abc');
  assert.equal(readSandboxConfig({ INSTABOX_MACHINE_ID: '   ' }).machineId, null);
  assert.equal(readSandboxConfig({}).machineId, null);
  assert.equal(readSandboxConfig({ INSTABOX_MACHINE_ID: 'x'.repeat(300) }).machineId, null);
});

test('Sandbox config: numbers are clamped to what the provider accepts', () => {
  const config = readSandboxConfig({
    AGENT_COMPUTER_ENABLED: 'true',
    AGENT_COMPUTER_MAX_MACHINES: '500',
    AGENT_COMPUTER_MAX_OUTPUT: '99999999',
    AGENT_COMPUTER_TIMEOUT_MS: '9999999',
    INSTABOX_API_KEY: 'ibk_x',
  });
  assert.equal(config.commandTimeoutMs, 600_000);
  assert.equal(config.maxOutputChars, 200_000);
  assert.equal(config.maxMachinesPerWorkspace, 100);
});

test('Sandbox config: junk values fall back instead of throwing', () => {
  const config = readSandboxConfig({
    AGENT_COMPUTER_ENABLED: 'true',
    AGENT_COMPUTER_MAX_MACHINES: 'many',
    AGENT_COMPUTER_TIMEOUT_MS: '',
    INSTABOX_API_KEY: '   ',
    INSTABOX_TEMPLATE: 'x'.repeat(200),
  });
  assert.equal(config.commandTimeoutMs, DEFAULT_COMMAND_TIMEOUT_MS);
  assert.equal(config.maxMachinesPerWorkspace, 1);
  assert.equal(config.template, DEFAULT_SANDBOX_TEMPLATE);
  assert.equal(config.apiKey, null);
});
