import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('Auto-resume: use-paradox-auto-resume guards against parallel runs during fresh turns', () => {
  const filePath = join(process.cwd(), 'app/(main)/chat/[[...chatId]]/_hooks/use-paradox-auto-resume.ts');
  const source = readFileSync(filePath, 'utf8');

  // Verify isLoadingRef and isNewChatCreatedRef are in the interface and checked
  assert.ok(source.includes('isLoadingRef?: MutableRefObject<boolean>;'), 'Options must accept isLoadingRef');
  assert.ok(source.includes('isNewChatCreatedRef?: MutableRefObject<boolean>;'), 'Options must accept isNewChatCreatedRef');
  assert.ok(source.includes('if (isLoadingRef?.current || isNewChatCreatedRef?.current)'), 'Must bail early when turn is already actively driven locally');
});

test('Auto-resume: cleans up attempted tracking on chat unmount/switch', () => {
  const filePath = join(process.cwd(), 'app/(main)/chat/[[...chatId]]/_hooks/use-paradox-auto-resume.ts');
  const source = readFileSync(filePath, 'utf8');

  assert.ok(
    source.includes('const attemptedChatIds = attemptedChatIdsRef.current') &&
    source.includes('attemptedChatIds.delete(chatId)'),
    'Cleanup must delete chatId from the tracked set when navigating away'
  );
});

test('Auto-resume: avoids blanking completed assistant response on reload or return', () => {
  const filePath = join(process.cwd(), 'app/(main)/chat/[[...chatId]]/_hooks/use-paradox-auto-resume.ts');
  const source = readFileSync(filePath, 'utf8');

  // Must check if last message is already a complete assistant message before attempting fetch
  assert.ok(
    source.includes("lastMessage.role === 'assistant' &&") &&
    source.includes("lastMessage.content.trim().length > 0 &&") &&
    source.includes("lastMessage.status !== 'streaming'"),
    'Must check if last message is already a complete assistant response'
  );

  // Must check again before blanking setStreamingMessage in case history resolved while connecting
  assert.ok(
    source.includes("tail?.role === 'assistant' &&") &&
    source.includes("tail.content.trim().length > 0 &&") &&
    source.includes("tail.status !== 'streaming'"),
    'Must guard against blanking streamingMessage when tail message is already complete'
  );
});

test('Auto-resume: updates chat memory cache upon stream completion', () => {
  const filePath = join(process.cwd(), 'app/(main)/chat/[[...chatId]]/_hooks/use-paradox-auto-resume.ts');
  const source = readFileSync(filePath, 'utf8');

  assert.ok(source.includes('setChatMemoryCache(chatId,'), 'Must call setChatMemoryCache upon completing auto-resumption');
});

test('Dexie Protection: use-chat-history-state protects Dexie and memory cache when shouldPreserveLocalAssistant is true', () => {
  const filePath = join(process.cwd(), 'app/(main)/chat/[[...chatId]]/_hooks/use-chat-history-state.ts');
  const source = readFileSync(filePath, 'utf8');

  assert.ok(source.includes('if (!shouldPreserveLocalAssistant) {'), 'Must check !shouldPreserveLocalAssistant before deleting Dexie messages');
  assert.ok(
    source.includes('setChatMemoryCache(chatId,'),
    'Must update setChatMemoryCache'
  );
});

test('Page integration: page.tsx passes isLoadingRef and isNewChatCreatedRef to useParadoxAutoResume', () => {
  const filePath = join(process.cwd(), 'app/(main)/chat/[[...chatId]]/page.tsx');
  const source = readFileSync(filePath, 'utf8');

  const match = source.match(/useParadoxAutoResume\(\{([\s\S]*?)\}\);/);
  assert.ok(match, 'useParadoxAutoResume call must exist in page.tsx');
  const callArgs = match[1];
  assert.ok(callArgs.includes('isLoadingRef'), 'page.tsx must pass isLoadingRef');
  assert.ok(callArgs.includes('isNewChatCreatedRef'), 'page.tsx must pass isNewChatCreatedRef');
});
