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

  // Reopening a chat asks the server whether a turn is live instead of trusting
  // the local tail: a partial saved by an earlier visit is indistinguishable
  // from a finished answer, and markers only exist in one tab.
  assert.ok(
    source.includes('const isProbe = !hasActiveSession;') &&
    source.includes("query.set('probe', '1')"),
    'Must ask the server whether this chat has a live turn'
  );

  // A probe that finds nothing must leave the transcript exactly as it was.
  const endStart = source.indexOf('const endWithoutStream = async () => {');
  const endBlock = source.slice(endStart, source.indexOf('};', endStart));
  assert.ok(endStart > 0, 'A 204 probe must have a handler');
  assert.ok(
    !endBlock.includes('setMessages('),
    'A probe that finds nothing must not blank the loaded conversation',
  );

  // Once the server answers with a live stream, that stream is the authority:
  // the local tail can be a partial a previous visit saved by mistake, so the
  // replay must be applied from its first frame rather than abandoned because
  // the tail happens to look complete.
  const liveStart = source.indexOf('const reader = response.body.getReader();');
  const beginIndex = source.indexOf('beginStreaming(tail);', liveStart);
  assert.ok(liveStart > 0 && beginIndex > liveStart, 'The live path must begin streaming the replay');
  assert.ok(
    !source.slice(liveStart, beginIndex).includes("return 'settled'"),
    'A live response must not be abandoned because the local tail looks complete',
  );
  assert.ok(
    source.includes("if (event.type === 'message')") &&
    source.includes('accumulatedContent = event.content;'),
    'The replay restates the whole answer, so a replace frame must overwrite the partial',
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
