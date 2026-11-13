import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Leaving a chat is not stopping a turn. The client releases the reader, the
// server keeps generating and buffering, and the session markers stay so the
// chat reattaches on return. These assertions guard that contract, because
// getting it wrong silently truncates an answer that is still being written.

const hookPath = join(
  process.cwd(),
  'app/(main)/chat/[[...chatId]]/_hooks/use-chat-streaming.ts',
);
const hookSource = readFileSync(hookPath, 'utf8');

test('the stream hook distinguishes a detach from a stop', () => {
  assert.ok(
    hookSource.includes('endIntentRef'),
    'the hook must record why the reader was released',
  );
  assert.ok(
    hookSource.includes("releaseStream('detach')"),
    'navigation must release the reader as a detach',
  );
  assert.ok(
    hookSource.includes("releaseStream('stop')"),
    'an explicit stop must be recorded as a stop',
  );
});

test('a detach returns before any partial answer is written', () => {
  const detachIndex = hookSource.indexOf("endIntent === 'detach'");
  assert.ok(detachIndex > 0, 'the abort path must branch on a detach');

  const persistIndex = hookSource.indexOf('persistSettledTurn({', detachIndex);
  const block = hookSource.slice(detachIndex, persistIndex);
  assert.ok(
    block.includes('return;'),
    'the detach branch must return before the stop path persists a partial',
  );
  assert.ok(
    !block.includes('clearSessionMarkers') && !block.includes('sessionStorage.removeItem'),
    'a detach must keep the session markers so the chat can reattach',
  );
});

test('navigation never asks the server to stop the turn', () => {
  const pageSource = readFileSync(
    join(process.cwd(), 'app/(main)/chat/[[...chatId]]/page.tsx'),
    'utf8',
  );

  const selectChat = pageSource.slice(pageSource.indexOf('const selectChat = useCallback'));
  assert.ok(
    selectChat.slice(0, 1200).includes('handleLocalStop()'),
    'selectChat must detach rather than stop',
  );

  const newChat = pageSource.slice(pageSource.indexOf('const handleNewChat = useCallback'));
  assert.ok(
    newChat.slice(0, 1600).includes('handleLocalStop()'),
    'starting a new chat must detach rather than stop',
  );

  assert.ok(
    pageSource.includes('handleStop: handleLocalStop'),
    'the history hook must detach on chat switches',
  );
});

test('a chat open asks the server whether a turn is live', () => {
  const hook = readFileSync(
    join(process.cwd(), 'app/(main)/chat/[[...chatId]]/_hooks/use-paradox-auto-resume.ts'),
    'utf8',
  );
  assert.ok(hook.includes("query.set('probe', '1')"), 'the client must probe when it holds no marker');
  assert.ok(hook.includes('const isProbe = !hasActiveSession;'), 'the probe is the no-marker path');

  const route = readFileSync(
    join(process.cwd(), 'app/api/chat/[chatId]/stream/route.ts'),
    'utf8',
  );
  const probeIndex = route.indexOf('if (isProbe) {');
  const fallbackIndex = route.indexOf('2. If no active stream in Redis');
  assert.ok(probeIndex > 0, 'the route must answer probes');
  assert.ok(
    probeIndex < fallbackIndex,
    'a probe must answer before the completed-turn fallback replays an old answer',
  );
});
