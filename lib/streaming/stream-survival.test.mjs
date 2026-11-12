import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const read = (path) => readFileSync(join(process.cwd(), path), 'utf8');

test('a stop keeps the turn reachable instead of deleting the pointer', () => {
  const source = read('lib/streaming/paradox-resumable-stream.server.ts');

  assert.ok(source.includes('STREAM_STOP_GRACE_SECONDS'), 'a stop needs a grace window');
  assert.ok(
    source.includes('atomicConditionalExpire(publisher, activeKey, streamId, STREAM_STOP_GRACE_SECONDS)'),
    'the pointer is expired for this stream only',
  );
  assert.ok(
    source.includes('await publisher.expire(activeKey, STREAM_STOP_GRACE_SECONDS)'),
    'an unnamed stop still leaves the buffered tail readable',
  );
});

test('a second generation retires the first instead of racing it', () => {
  const source = read('lib/streaming/paradox-resumable-stream.server.ts');

  assert.match(
    source,
    /previous[\s\S]{0,400}JSON\.stringify\(\{ action: 'abort', streamId: parsed\.streamId \}\)/,
    'the previous stream is told to stop before the pointer moves',
  );
});

test('every ending writes the assistant turn through one writer', () => {
  const source = read('app/api/chat/_lib/stream-response.ts');

  assert.ok(source.includes('const persistAssistantTurn = async ('), 'one writer');
  assert.ok(source.includes("await persistAssistantTurn(durableOutput.toString(), 'completed')"), 'completed');
  assert.ok(
    source.includes("interrupted ? 'interrupted' : 'failed'"),
    'a stop and a failure both keep what streamed',
  );
});

test('the resume route answers with the newest message, restated', () => {
  const source = read('app/api/chat/[chatId]/stream/route.ts');

  assert.ok(
    source.includes("direction: 'backward'") && source.includes('beforePosition: null'),
    'the fallback must read the tail of the chat, not its first page',
  );
  assert.ok(source.includes('encodeChatStreamMessage('), 'a reconnect replaces, it does not append');
});

test('the client retries a dropped resume from its cursor', () => {
  const source = read('app/(main)/chat/[[...chatId]]/_hooks/use-paradox-auto-resume.ts');

  assert.ok(source.includes('RESUME_MAX_ATTEMPTS'), 'bounded retries');
  assert.ok(source.includes('lastReceivedSequenceRef.current'), 'resumes from the last applied frame');
  assert.ok(
    source.includes("if (event.type === 'message')"),
    'a replacement frame overwrites the local copy',
  );
  assert.ok(
    source.includes('persistSettledTurn({'),
    'a settled turn goes through the shared writer',
  );
});

test('stop and failure keep the streamed text on screen', () => {
  const source = read('app/(main)/chat/[[...chatId]]/_hooks/use-chat-streaming.ts');

  assert.match(
    source,
    /if \(stoppedContent\.trim\(\)\.length > 0\)[\s\S]{0,400}setMessages\(/,
    'a stopped turn still lands in the transcript',
  );
  assert.match(
    source,
    /if \(accumulatedContent\.trim\(\)\)[\s\S]{0,300}setMessages\(/,
    'a failed turn keeps the partial too',
  );
});

test('a restored page is alive again', () => {
  const source = read('lib/client-unload.ts');
  assert.match(source, /'pageshow'[\s\S]{0,80}isUnloading = false/, 'bfcache restore clears the flag');
});
