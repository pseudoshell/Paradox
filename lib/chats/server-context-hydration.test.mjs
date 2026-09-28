import test from 'node:test';
import assert from 'node:assert/strict';

// Pure logic replica for server context hydration matching lib/chats/server-context-hydration.server.ts
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ARTIFACT_REPORT_REGEX = /<artifact-report\s+status="(?:started|completed|failed)"\s*\/>/g;
const RESEARCH_TIME_REGEX = /<researchTime>[\d\.]+<\/researchTime>/g;
const THINKING_TIME_REGEX = /<thinkingTime>[\d\.]+<\/thinkingTime>/g;
const RESEARCH_BLOCKS_REGEX = /```deepresearch[\s\S]*?```/g;
const RESEARCH_STEPS_REGEX = /<research-step[\s\S]*?\/>/g;
const THINK_BLOCK_REGEX = /<think>[\s\S]*?<\/think>/g;

function pruneInternalAssistantTags(content) {
  if (!content) return '';
  let cleaned = content
    .replace(ARTIFACT_REPORT_REGEX, '')
    .replace(RESEARCH_TIME_REGEX, '')
    .replace(THINKING_TIME_REGEX, '')
    .replace(RESEARCH_BLOCKS_REGEX, '')
    .replace(RESEARCH_STEPS_REGEX, '');

  if (cleaned.includes('</think>')) {
    cleaned = cleaned.replace(THINK_BLOCK_REGEX, '').trim();
  }
  return cleaned;
}

async function simulateHydrateConversationContext(options, mockRepository) {
  const {
    chatId,
    incomingMessages = [],
    isTemporary = false,
    context,
    maxHistoricalMessages = 200,
  } = options;

  if (isTemporary || !chatId || !context || !UUID_REGEX.test(chatId)) {
    return incomingMessages;
  }

  try {
    const page = await mockRepository.listMessages(context, {
      chatId,
      direction: 'backward',
      beforePosition: null,
      limit: Math.min(Math.max(maxHistoricalMessages, 1), 200),
    });

    if (!page.items || page.items.length === 0) {
      return incomingMessages;
    }

    const cloudMessages = page.items;
    const mappedCloud = cloudMessages.map((item, index) => {
      const isLastTwoItems = index >= cloudMessages.length - 2;
      const content = item.role === 'assistant' && !isLastTwoItems
        ? pruneInternalAssistantTags(item.content)
        : (item.content || '');

      return {
        id: item.id,
        role: item.role,
        content,
        attachments: item.attachmentDescriptors,
      };
    });

    const latestIncomingUser = [...incomingMessages].reverse().find((m) => m.role === 'user');
    if (!latestIncomingUser) {
      return mappedCloud;
    }

    const lastCloud = mappedCloud[mappedCloud.length - 1];
    const isAlreadyInCloud = Boolean(
      lastCloud &&
      lastCloud.role === 'user' &&
      (
        (lastCloud.id && latestIncomingUser.id && String(lastCloud.id) === String(latestIncomingUser.id)) ||
        (lastCloud.content.trim() === latestIncomingUser.content.trim())
      )
    );

    if (isAlreadyInCloud) {
      if (latestIncomingUser.images?.length && (!lastCloud.images || lastCloud.images.length === 0)) {
        lastCloud.images = latestIncomingUser.images;
      }
      if (latestIncomingUser.pdfs?.length && (!lastCloud.pdfs || lastCloud.pdfs.length === 0)) {
        lastCloud.pdfs = latestIncomingUser.pdfs;
      }
      if (latestIncomingUser.attachments?.length && (!lastCloud.attachments || lastCloud.attachments.length === 0)) {
        lastCloud.attachments = latestIncomingUser.attachments;
      }
      return mappedCloud;
    }

    return [...mappedCloud, latestIncomingUser];
  } catch (error) {
    return incomingMessages;
  }
}

test('hydrateConversationContext: hydrates full history (turns 1..10) even when client only sent turn 10', async () => {
  const validChatId = '01900000-0000-7000-8000-000000000001';
  const mockContext = { actorId: '01900000-0000-7000-8000-000000000002', workspaceId: '01900000-0000-7000-8000-000000000003' };

  // Supabase has 18 messages (turns 1 through 9)
  const cloudItems = [];
  for (let i = 1; i <= 9; i++) {
    cloudItems.push({
      id: `cloud-u-${i}`,
      role: 'user',
      content: `User query ${i}`,
      attachmentDescriptors: [],
    });
    cloudItems.push({
      id: `cloud-a-${i}`,
      role: 'assistant',
      content: `Assistant response ${i}`,
      attachmentDescriptors: [],
    });
  }

  const mockRepo = {
    listMessages: async () => ({ items: cloudItems, nextPosition: null, previousPosition: null }),
  };

  // Client frontend has only loaded the last 2 messages (due to UI pagination limit), plus the new turn 10 prompt
  const incomingMessages = [
    { role: 'user', content: 'User query 9' },
    { role: 'assistant', content: 'Assistant response 9' },
    { id: 'client-u-10', role: 'user', content: 'User query 10: What was my first query?' },
  ];

  const result = await simulateHydrateConversationContext(
    {
      chatId: validChatId,
      incomingMessages,
      context: mockContext,
    },
    mockRepo,
  );

  // Result MUST have all 19 messages (turns 1..9 + turn 10)!
  assert.equal(result.length, 19, 'Should hydrate all past 18 messages plus the active turn');
  assert.equal(result[0].role, 'user');
  assert.equal(result[0].content, 'User query 1', 'Turn 1 MUST be present at index 0');
  assert.equal(result[18].content, 'User query 10: What was my first query?', 'Turn 10 MUST be at the end');
});

test('hydrateConversationContext: deduplicates active turn if already saved to cloud', async () => {
  const validChatId = '01900000-0000-7000-8000-000000000001';
  const mockContext = { actorId: '01900000-0000-7000-8000-000000000002', workspaceId: '01900000-0000-7000-8000-000000000003' };

  // Cloud already saved the user message before /api/chat executed
  const cloudItems = [
    { id: 'cloud-u-1', role: 'user', content: 'First query', attachmentDescriptors: [] },
    { id: 'cloud-a-1', role: 'assistant', content: 'First answer', attachmentDescriptors: [] },
    { id: 'cloud-u-2', role: 'user', content: 'Second query', attachmentDescriptors: [] },
  ];

  const mockRepo = {
    listMessages: async () => ({ items: cloudItems, nextPosition: null, previousPosition: null }),
  };

  const incomingMessages = [
    { role: 'user', content: 'Second query', images: ['data:image/png;base64,aaa'] },
  ];

  const result = await simulateHydrateConversationContext(
    {
      chatId: validChatId,
      incomingMessages,
      context: mockContext,
    },
    mockRepo,
  );

  assert.equal(result.length, 3, 'Must not duplicate Second query');
  assert.equal(result[2].content, 'Second query');
  assert.deepEqual(result[2].images, ['data:image/png;base64,aaa'], 'Should preserve images from in-flight client turn');
});

test('hydrateConversationContext: bypasses database for temporary/incognito chats', async () => {
  let dbQueried = false;
  const mockRepo = {
    listMessages: async () => {
      dbQueried = true;
      return { items: [], nextPosition: null, previousPosition: null };
    },
  };

  const incoming = [
    { role: 'user', content: 'Secret incognito prompt' },
  ];

  const result = await simulateHydrateConversationContext(
    {
      chatId: '01900000-0000-7000-8000-000000000001',
      incomingMessages: incoming,
      isTemporary: true,
      context: { actorId: 'a', workspaceId: 'w' },
    },
    mockRepo,
  );

  assert.equal(dbQueried, false, 'Database must never be queried for temporary chats');
  assert.deepEqual(result, incoming);
});

test('hydrateConversationContext: gracefully falls back to client messages on DB failure', async () => {
  const mockRepo = {
    listMessages: async () => {
      throw new Error('Supabase connection timeout');
    },
  };

  const incoming = [
    { role: 'user', content: 'Query during network hiccup' },
  ];

  const result = await simulateHydrateConversationContext(
    {
      chatId: '01900000-0000-7000-8000-000000000001',
      incomingMessages: incoming,
      isTemporary: false,
      context: { actorId: 'a', workspaceId: 'w' },
    },
    mockRepo,
  );

  assert.deepEqual(result, incoming, 'Must safely fall back to incoming messages if cloud query fails');
});

test('hydrateConversationContext: prunes older assistant internal think tags to save tokens', async () => {
  const validChatId = '01900000-0000-7000-8000-000000000001';
  const mockContext = { actorId: 'a', workspaceId: 'w' };

  const cloudItems = [
    { id: '1', role: 'user', content: 'Solve this puzzle' },
    { id: '2', role: 'assistant', content: '<think>Let me think step 1, 2, 3...</think>Here is the solution.' },
    { id: '3', role: 'user', content: 'Another question' },
    { id: '4', role: 'assistant', content: '<think>Thinking about latest turn</think>Latest answer.' },
  ];

  const mockRepo = {
    listMessages: async () => ({ items: cloudItems }),
  };

  const incoming = [
    { role: 'user', content: 'Third question' },
  ];

  const result = await simulateHydrateConversationContext(
    {
      chatId: validChatId,
      incomingMessages: incoming,
      context: mockContext,
    },
    mockRepo,
  );

  assert.equal(result.length, 5);
  // Turn 1 assistant reply should have <think> tags stripped
  assert.equal(result[1].content, 'Here is the solution.');
  // The latest completed assistant reply preserves think tags if desired
  assert.equal(result[3].content, '<think>Thinking about latest turn</think>Latest answer.');
});
