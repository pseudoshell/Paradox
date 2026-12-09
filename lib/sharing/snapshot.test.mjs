import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSharedChatSnapshot,
  parseSharedChatSnapshot,
  scrubSharedContent,
} from './snapshot.ts';

const chat = {
  archivedAt: null,
  branchAtPosition: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  createdByActorId: 'actor-1',
  deletedAt: null,
  id: 'chat-1',
  mode: 'chat',
  modelId: 'mercury-3',
  parentChatId: null,
  title: 'Quarterly planning',
  updatedAt: '2026-12-01T00:05:00.000Z',
  workspaceId: 'workspace-1',
};

function message(overrides = {}) {
  return {
    attachmentDescriptors: [],
    authorActorId: 'actor-1',
    chatId: 'chat-1',
    completedAt: '2026-12-01T00:01:00.000Z',
    content: 'Hello',
    createdAt: '2026-12-01T00:01:00.000Z',
    errorCode: null,
    errorMessage: null,
    id: `message-${overrides.position ?? 0}`,
    modelId: null,
    position: 0,
    role: 'user',
    sourceDescriptors: [],
    status: 'accepted',
    updatedAt: '2026-12-01T00:01:00.000Z',
    workspaceId: 'workspace-1',
    ...overrides,
  };
}

test('captures finished turns in order and freezes the chat metadata', () => {
  const { messageIds, snapshot } = createSharedChatSnapshot({
    capturedAt: '2026-12-02T10:00:00.000Z',
    chat,
    messages: [
      message({ position: 2, role: 'assistant', status: 'streaming', id: 'm2' }),
      message({ position: 0, id: 'm0' }),
      message({
        position: 1,
        role: 'assistant',
        status: 'completed',
        id: 'm1',
        modelId: 'mercury-3',
        content: 'Hi there',
        sourceDescriptors: [{ title: 'Source', url: 'https://example.com' }],
      }),
    ],
  });

  assert.deepEqual(messageIds, ['m0', 'm1']);
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.chat.title, 'Quarterly planning');
  assert.deepEqual(
    snapshot.messages.map(entry => entry.id),
    ['m0', 'm1'],
  );
  assert.equal(snapshot.messages[1].content, 'Hi there');
  assert.equal(snapshot.messages[1].sources.length, 1);
});

test('refuses to freeze a half-written assistant turn', () => {
  const { snapshot } = createSharedChatSnapshot({
    capturedAt: '2026-12-02T10:00:00.000Z',
    chat,
    messages: [message({ position: 0, role: 'assistant', status: 'streaming' })],
  });
  assert.equal(snapshot.messages.length, 0);
});

test('keeps the accepted assistant turns the app actually persists', () => {
  const { snapshot } = createSharedChatSnapshot({
    capturedAt: '2026-12-02T10:00:00.000Z',
    chat,
    messages: [
      message({ position: 0, role: 'assistant', status: 'accepted', content: 'Answer' }),
      message({ position: 1, role: 'assistant', status: 'cancelled', content: 'Gone' }),
    ],
  });
  assert.deepEqual(snapshot.messages.map(entry => entry.content), ['Answer']);
});

test('freezes the files a turn carried', () => {
  const { snapshot } = createSharedChatSnapshot({
    capturedAt: '2026-12-02T10:00:00.000Z',
    chat,
    files: [
      { fileId: 'file-1', messageId: 'message-0', mimeType: 'image/png', name: 'shot.png', size: 2048 },
      { fileId: 'file-2', messageId: 'message-9', mimeType: 'application/pdf', name: 'report.pdf', size: 4096 },
    ],
    messages: [message({ position: 0, id: 'message-0' })],
  });
  assert.deepEqual(snapshot.messages[0].attachments, [
    { fileId: 'file-1', kind: 'image', mimeType: 'image/png', name: 'shot.png', size: 2048 },
  ]);
});

test('caps captured content so a single turn cannot bloat the snapshot', () => {
  const { snapshot } = createSharedChatSnapshot({
    capturedAt: '2026-12-02T10:00:00.000Z',
    chat,
    messages: [message({ content: 'x'.repeat(200_000) })],
  });
  assert.equal(snapshot.messages[0].content.length, 100_000);
});

test('round-trips through the stored snapshot parser', () => {
  const { snapshot } = createSharedChatSnapshot({
    capturedAt: '2026-12-02T10:00:00.000Z',
    chat,
    messages: [message({ id: 'm0' })],
  });
  assert.deepEqual(parseSharedChatSnapshot(JSON.parse(JSON.stringify(snapshot))), snapshot);
});

test('rejects a snapshot from an unknown version or a malformed shape', () => {
  assert.equal(parseSharedChatSnapshot(null), null);
  assert.equal(parseSharedChatSnapshot({ version: 2 }), null);
  assert.equal(
    parseSharedChatSnapshot({
      capturedAt: '2026-12-02T10:00:00.000Z',
      chat: {},
      messages: [],
      version: 1,
    }),
    null,
  );
});

test('strips task and research markers and keeps only the step count', () => {
  const content = [
    '<search-loading query="Perplexity Search" />',
    'Here is the answer.',
    '<search-loading query="Executing notion_1_20_notion-get-tool-access..." />',
    '<research-step type="search" status="started" id="s1" />',
    '<search-results>{"query":"x","results":[{"url":"https://example.com","title":"t","content":"secret"}]}</search-results>',
  ].join('');

  const { content: scrubbed, taskActions } = scrubSharedContent(content);

  assert.equal(taskActions, 2);
  assert.equal(scrubbed.includes('search-loading'), false);
  assert.equal(scrubbed.includes('research-step'), false);
  assert.equal(scrubbed.includes('secret'), false);
  assert.equal(scrubbed.includes('Here is the answer.'), true);
});

test('leaves ordinary content untouched', () => {
  const { content, taskActions } = scrubSharedContent('Just a normal answer with `code`.');
  assert.equal(taskActions, 0);
  assert.equal(content, 'Just a normal answer with `code`.');
});

test('never stores step labels in the snapshot', () => {
  const { snapshot } = createSharedChatSnapshot({
    capturedAt: '2026-12-02T10:00:00.000Z',
    chat,
    messages: [
      message({
        content: 'Answer<search-loading query="Executing secret-tool..." />',
        position: 0,
        role: 'assistant',
        status: 'accepted',
      }),
    ],
  });

  assert.equal(snapshot.messages[0].taskActions, 1);
  assert.equal(JSON.stringify(snapshot).includes('secret-tool'), false);
});
