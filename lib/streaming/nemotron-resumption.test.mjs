import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('Nemotron tools safeguard: modelSupportsCustomTools disallows tools on non-tool reasoning models', () => {
  const filePath = join(process.cwd(), 'app/api/chat/_lib/tools.ts');
  const source = readFileSync(filePath, 'utf8');

  assert.ok(
    source.includes("if (modelConfig.tags.includes('Tool Use')) return true;"),
    'Must check Tool Use tag'
  );
  assert.ok(
    source.includes("modelConfig.id.includes('nemotron-3.5-lightning')"),
    'Must explicitly exclude nemotron-3.5-lightning from custom tools'
  );
  assert.ok(
    /modelSupportsCustomTools\(modelConfig\)\s*&&\s*hasAnySearchKey\(resolvedSearchKeys\)/.test(source),
    'canUseSearchTools must require a tool-capable model and a search key'
  );
  assert.ok(
    !source.includes('searchEnabled'),
    'search tools must never be hidden behind a user toggle'
  );
});

test('NVIDIA provider options: enable_thinking is guarded against conflict with active tools', () => {
  const filePath = join(process.cwd(), 'app/api/chat/_lib/providers.ts');
  const source = readFileSync(filePath, 'utf8');

  assert.ok(
    source.includes('if (!canUseTools) {') &&
    source.includes("if (model === 'nvidia/nemotron-3.5-lightning-30b-a3b') {"),
    'NVIDIA reasoning parameters and enable_thinking must be guarded by !canUseTools'
  );
});

test('Stream response: distinguishes user stop from error and persists partial content on interrupt', () => {
  const filePath = join(process.cwd(), 'app/api/chat/_lib/stream-response.ts');
  const source = readFileSync(filePath, 'utf8');

  assert.ok(
    source.includes('const interrupted = isChatStreamInterruption(error, abortSignal);') &&
    source.includes('isStreamError = !interrupted;'),
    'Stream exception catch block must not treat user interruptions as fatal stream errors'
  );

  assert.ok(
    source.includes('if (interrupted && !isTemporary && isUuidChatId && actorContext && durableOutput) {') &&
    source.includes('Persisted interrupted assistant message'),
    'Must persist partial assistant content to cloud on user interrupt'
  );
});

test('Resumed stream: pre-token padding and heartbeat keep idle connections alive', () => {
  const filePath = join(process.cwd(), 'lib/streaming/paradox-resumable-stream.server.ts');
  const source = readFileSync(filePath, 'utf8');

  assert.ok(
    source.includes(": padding' + ' '.repeat(4096) + '\\n\\n'"),
    'createResumedStreamResponse must emit immediate padding to flush HTTP proxy buffers'
  );

  assert.ok(
    source.includes(": heartbeat\\n\\n'") &&
    source.includes('heartbeatInterval = setInterval('),
    'createResumedStreamResponse must maintain a heartbeat interval'
  );

  assert.ok(
    source.includes('clearInterval(heartbeatInterval)'),
    'createResumedStreamResponse must clear heartbeat interval upon stream end or cancel'
  );
});

test('Auto-resume: recognizes unfinished assistant placeholders and sets status streaming', () => {
  const filePath = join(process.cwd(), 'app/(main)/chat/[[...chatId]]/_hooks/use-paradox-auto-resume.ts');
  const source = readFileSync(filePath, 'utf8');

  assert.ok(
    source.includes('const isUnfinishedAssistant =') &&
    source.includes("lastMessage?.role === 'assistant' &&") &&
    source.includes("(lastMessage.status === 'streaming' || lastMessage.content.trim().length === 0)"),
    'Must identify unfinished assistant placeholder message'
  );

  assert.ok(
    source.includes('!isUnfinishedAssistant && !hasActiveSession'),
    'Must not bail out of auto-resume when an unfinished assistant placeholder is present'
  );

  assert.ok(
    source.includes("status: 'streaming'"),
    'Must set status streaming so UI thinking/loading animation remains active during resumption'
  );
});

test('Thinking indicator resilience: Message.tsx and ChatMessageRow preserve thinking state during pre-token latency', () => {
  const messagePath = join(process.cwd(), 'components/chat/Message.tsx');
  const messageSource = readFileSync(messagePath, 'utf8');

  assert.ok(
    messageSource.includes("model.includes('nemotron')"),
    'isThinkingModel must include all Nemotron models'
  );

  assert.ok(
    messageSource.includes('const effectiveModel = message.model || modelMode;'),
    'MessageComponent must resolve effectiveModel from message.model or modelMode'
  );

  assert.ok(
    messageSource.includes('(isThinkingModel(effectiveModel) || !message.content.trim())'),
    'isThinkingActive must show shimmer during pre-token latency or for reasoning models'
  );

  assert.ok(
    messageSource.includes('previous.message.model === next.message.model'),
    'Message memo comparator must check message.model'
  );

  const rowPath = join(process.cwd(), 'app/(main)/chat/[[...chatId]]/_components/chat-page-content.tsx');
  const rowSource = readFileSync(rowPath, 'utf8');
  assert.ok(
    rowSource.includes('prev.message.model === next.message.model'),
    'ChatMessageRow memo comparator must check message.model'
  );
});

test('Reload and navigation state: page.tsx and auto-resume preserve active turn model', () => {
  const pagePath = join(process.cwd(), 'app/(main)/chat/[[...chatId]]/page.tsx');
  const pageSource = readFileSync(pagePath, 'utf8');

  assert.ok(
    pageSource.includes('paradox:active-turn-model:'),
    'page.tsx must read paradox:active-turn-model on initialization'
  );

  assert.ok(
    pageSource.includes('setSelectedModelId,'),
    'page.tsx must pass setSelectedModelId to useParadoxAutoResume'
  );

  const autoResumePath = join(process.cwd(), 'app/(main)/chat/[[...chatId]]/_hooks/use-paradox-auto-resume.ts');
  const autoResumeSource = readFileSync(autoResumePath, 'utf8');

  assert.ok(
    autoResumeSource.includes("response.headers.get('X-Paradox-Stream-Model')"),
    'useParadoxAutoResume must read X-Paradox-Stream-Model header'
  );

  assert.ok(
    autoResumeSource.includes('setSelectedModelId(streamModel);'),
    'useParadoxAutoResume must update selectedModelId from stream header'
  );

  assert.ok(
    autoResumeSource.includes('model: streamModel'),
    'useParadoxAutoResume must stamp model on streamingMessage'
  );

  const streamResPath = join(process.cwd(), 'lib/streaming/paradox-resumable-stream.server.ts');
  const streamResSource = readFileSync(streamResPath, 'utf8');

  assert.ok(
    streamResSource.includes("'X-Paradox-Stream-Model': metadata.modelId"),
    'createResumedStreamResponse must emit X-Paradox-Stream-Model header'
  );
});

