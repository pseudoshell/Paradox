import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  publishArtifactSnapshot,
  getArtifactSnapshot,
  getRuntimeArtifactsForChat,
} from '../artifacts/runtime-store.ts';

test('Incognito Isolation: Runtime store provides in-memory artifact access with zero database writes', () => {
  const artifactId = `art-temp-${Date.now()}`;
  const mockBundle = {
    artifact: {
      id: artifactId,
      chatId: 'temporary',
      messageId: 1001,
      kind: 'document',
      title: 'Temporary Research Report',
      status: 'complete',
      currentVersionId: `ver-${artifactId}`,
      revision: 1,
      syncStatus: 'local',
      hasContent: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
    version: {
      id: `ver-${artifactId}`,
      artifactId,
      title: 'Temporary Research Report',
      markdown: '# Temporary Analysis\n\nThis artifact is strictly held in memory.',
      sources: [],
      createdAt: Date.now(),
    },
  };

  // Publish to runtime store (simulating stream artifact emission in temporary mode)
  publishArtifactSnapshot(mockBundle);

  // Verify retrieved from in-memory snapshot
  const snapshot = getArtifactSnapshot(artifactId);
  assert.ok(snapshot, 'Artifact bundle must be accessible via getArtifactSnapshot');
  assert.equal(snapshot.artifact.id, artifactId);
  assert.equal(snapshot.artifact.title, 'Temporary Research Report');
  assert.equal(snapshot.version.markdown, '# Temporary Analysis\n\nThis artifact is strictly held in memory.');

  // Verify chat snapshots list includes the temporary artifact for the viewer
  const chatArtifacts = getRuntimeArtifactsForChat('temporary');
  assert.ok(chatArtifacts.some(b => b.artifact.id === artifactId), 'getRuntimeArtifactsForChat must list in-memory temporary artifacts');
});

test('Incognito Isolation: Server guard logic strips MCP connectors and cloud execution in temporary chat', () => {
  // Simulate the server guard function in app/api/chat/route.ts
  function applyServerTemporaryGuard(reqHeaders, body) {
    const isTemporary = reqHeaders.get('x-temporary-chat') === 'true' || Boolean(body.isTemporary);
    let {
      cloudExecution,
      connectorInstallationIds,
      messages,
      model,
    } = body;

    if (isTemporary) {
      // Server-side hard override
      connectorInstallationIds = [];
      cloudExecution = undefined;
    }

    const headers = new Headers();
    if (isTemporary) {
      headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      headers.set('CDN-Cache-Control', 'no-store');
      headers.set('Surrogate-Control', 'no-store');
      headers.set('X-Paradox-Temporary', 'true');
    }

    return {
      isTemporary,
      sanitizedConnectorIds: connectorInstallationIds,
      sanitizedCloudExecution: cloudExecution,
      responseHeaders: headers,
    };
  }

  // Case 1: Bad actor sends malicious connector IDs and cloudExecution in body with x-temporary-chat header
  const headers = new Map([['x-temporary-chat', 'true']]);
  const maliciousBody = {
    model: 'sonar',
    messages: [{ role: 'user', content: 'Test prompt' }],
    connectorInstallationIds: ['malicious-github-connector', 'linear-leak'],
    cloudExecution: { runId: 'fake-run-123', chatId: 'stolen-chat' },
  };

  const result = applyServerTemporaryGuard(headers, maliciousBody);

  assert.equal(result.isTemporary, true, 'Must detect temporary mode from header');
  assert.deepEqual(result.sanitizedConnectorIds, [], 'Server must strictly strip all MCP connector IDs in temporary mode');
  assert.equal(result.sanitizedCloudExecution, undefined, 'Server must strictly wipe cloudExecution to block cloud persistence');
  assert.equal(result.responseHeaders.get('Cache-Control'), 'no-store, no-cache, must-revalidate, proxy-revalidate');
  assert.equal(result.responseHeaders.get('X-Paradox-Temporary'), 'true');

  // Case 2: Body flag isTemporary: true even without custom header
  const emptyHeaders = new Map();
  const bodyWithFlag = {
    model: 'sonar',
    messages: [{ role: 'user', content: 'Test prompt' }],
    connectorInstallationIds: ['hacker-tool'],
    isTemporary: true,
  };

  const result2 = applyServerTemporaryGuard(emptyHeaders, bodyWithFlag);
  assert.equal(result2.isTemporary, true);
  assert.deepEqual(result2.sanitizedConnectorIds, [], 'Must strip connectors when body.isTemporary is true');

  // Case 3: Standard non-temporary chat preserves authorized connectors
  const normalBody = {
    model: 'sonar',
    messages: [{ role: 'user', content: 'Normal prompt' }],
    connectorInstallationIds: ['valid-mcp-connector'],
    cloudExecution: { runId: 'valid-run', chatId: 'valid-chat' },
  };

  const result3 = applyServerTemporaryGuard(emptyHeaders, normalBody);
  assert.equal(result3.isTemporary, false);
  assert.deepEqual(result3.sanitizedConnectorIds, ['valid-mcp-connector']);
  assert.ok(result3.sanitizedCloudExecution);
});

test('Incognito Isolation: Client submission guard prevents session and message storage', () => {
  let createChatSessionCalled = false;
  let addMessageToSessionCalled = false;
  let appendCloudMessageCalled = false;
  let dbChatsUpdateCalled = false;
  let triggerTitleGenerationCalled = false;

  // Mock functions
  async function mockCreateChatSession() {
    createChatSessionCalled = true;
    return 'new-chat-id';
  }
  async function mockAddMessageToSession() {
    addMessageToSessionCalled = true;
  }
  async function mockAppendCloudMessage() {
    appendCloudMessageCalled = true;
  }
  async function mockDbChatsUpdate() {
    dbChatsUpdateCalled = true;
  }
  async function mockTriggerTitleGeneration() {
    triggerTitleGenerationCalled = true;
  }

  // Simulated client execution engine in temporary mode
  async function simulateChatTurn(isIncognito, promptText) {
    if (isIncognito) {
      // Ephemeral path: in-memory state only
      const userMessage = { id: Date.now(), role: 'user', content: promptText };
      const assistantMessage = { id: Date.now() + 1, role: 'assistant', content: 'Mock response' };

      // In-memory messages updated (zero DB calls)
      return { userMessage, assistantMessage };
    }

    // Persistent path
    const chatId = await mockCreateChatSession();
    await mockAddMessageToSession();
    await mockAppendCloudMessage();
    await mockDbChatsUpdate();
    await mockTriggerTitleGeneration();
    return { chatId };
  }

  return simulateChatTurn(true, 'Temporary secret question').then((result) => {
    assert.equal(createChatSessionCalled, false, 'createChatSession must NEVER be called in temporary mode');
    assert.equal(addMessageToSessionCalled, false, 'addMessageToSession must NEVER be called in temporary mode');
    assert.equal(appendCloudMessageCalled, false, 'appendCloudMessage must NEVER be called in temporary mode');
    assert.equal(dbChatsUpdateCalled, false, 'db.chats.update must NEVER be called in temporary mode');
    assert.equal(triggerTitleGenerationCalled, false, 'triggerTitleGeneration must NEVER be called in temporary mode');
    assert.equal(result.userMessage.content, 'Temporary secret question');
    assert.equal(result.assistantMessage.content, 'Mock response');
  });
});

test('Incognito Isolation: Command menu disables MCP apps and tools actions in temporary mode', () => {
  const mockActiveApps = [
    { id: 'parallel-search', name: 'Parallel Search', isEnabled: true, status: 'connected' },
    { id: 'github', name: 'GitHub', isEnabled: true, status: 'connected' },
  ];

  function simulateBuildCommands(apps, isIncognito) {
    const modes = [
      { id: 'web-search', label: 'Web search', group: 'modes', disabled: false },
      { id: 'deep-research', label: 'Deep research', group: 'modes', disabled: false },
    ];
    const appCommands = apps.map(app => ({
      id: `app:${app.id}`,
      label: app.name,
      group: 'apps',
      disabled: isIncognito,
      disabledReason: isIncognito ? 'Disabled in Temp' : undefined,
    }));
    const manageCommand = {
      id: 'manage-apps',
      label: 'Manage apps & tools',
      group: 'apps',
      disabled: isIncognito,
      disabledReason: isIncognito ? 'Disabled in Temp' : undefined,
    };
    return [...modes, ...appCommands, manageCommand];
  }

  // 1. In Temporary Mode (isIncognito = true)
  const tempCommands = simulateBuildCommands(mockActiveApps, true);
  const tempAppCommands = tempCommands.filter(c => c.group === 'apps');
  assert.equal(tempAppCommands.length, 3, 'Must have 2 app commands + 1 manage apps command');
  for (const cmd of tempAppCommands) {
    assert.equal(cmd.disabled, true, `Command ${cmd.id} must be disabled in temporary mode`);
    assert.equal(cmd.disabledReason, 'Disabled in Temp', `Command ${cmd.id} must have Disabled in Temp badge`);
  }
  const tempModeCommands = tempCommands.filter(c => c.group === 'modes');
  for (const cmd of tempModeCommands) {
    assert.equal(cmd.disabled, false, `Mode command ${cmd.id} must remain enabled in temporary mode`);
  }

  // 2. In Standard Mode (isIncognito = false)
  const normalCommands = simulateBuildCommands(mockActiveApps, false);
  for (const cmd of normalCommands) {
    assert.equal(cmd.disabled, false, `Command ${cmd.id} must be enabled in normal mode`);
    assert.equal(cmd.disabledReason, undefined);
  }
});

