import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8');

test('the chat response hands a vanished reader to the abandon window', () => {
  const source = read('app/api/chat/_lib/stream-response.ts');
  assert.match(source, /onConsumerDetached\?:/, 'the stream takes a detach hook');
  assert.match(source, /cancel\(\)\s*\{\s*onConsumerDetached\?\.\(\);/,
    'the response stream reports a cancelled consumer');
});

test('the chat route arms the stop on disconnect and on stream cancel', () => {
  const source = read('app/api/chat/route.ts');
  assert.match(source, /armStreamAbandon\(\{\s*chatId: effectiveChatId,\s*streamId,\s*abortController: turnAbortController,/,
    'the route arms the stop for the running turn');
  assert.match(source, /isStillGenerating: \(\) => true/, 'a temporary chat, which registers no stream, still stops');
  assert.match(source, /disarmTurnAbandon\?\.\(\);\s*disarmTurnAbandon = armStreamAbandon/, 'a second detach restarts one window');
  assert.match(source, /onStreamFinished: async \(\) => \{\s*disarmTurnAbandon\?\.\(\);/, 'a finished turn disarms the stop');
  assert.match(source, /req\.signal\.addEventListener\('abort', stopTurnIfNoReaderReturns/,
    'a request that disconnects arms the stop');
  assert.match(source, /onConsumerDetached: stopTurnIfNoReaderReturns/,
    'a cancelled response stream arms the stop');
});

test('the running instance stops a turn no reader came back to', () => {
  const source = read('lib/streaming/paradox-resumable-stream.server.ts');
  assert.match(source, /export function armStreamAbandon\(/, 'the registry owns the timer');
  assert.match(source, /scheduleStreamAbandon\(\{/, 'the timer comes from the abandon registry');
  assert.match(source, /localAbortControllers\.get\(key\) === abortController/,
    'a finished turn is never aborted by a stale timer');
  assert.match(source, /data\?\.action === 'attached'[\s\S]{0,200}cancelStreamAbandon/,
    'a reattaching reader cancels the stop');
  assert.match(source, /cancelStreamAbandon\(controllerKey\)/, 'cleanup disarms the stop');
  assert.match(source, /action: 'attached', streamId/, 'a resumed read announces itself');
});

test('pressing stop aborts immediately, without the abandon window', () => {
  const source = read('lib/streaming/paradox-resumable-stream.server.ts');
  const stopBody = source.slice(source.indexOf('export async function stopActiveStream'));
  assert.match(stopBody, /controller\.abort\(\)/, 'stop aborts the running turn directly');
  assert.doesNotMatch(stopBody, /scheduleStreamAbandon/, 'stop does not wait for the grace period');
});

test('web tools stop their provider calls when the turn is aborted', () => {
  const source = read('lib/tools/web-search.ts');
  assert.match(source, /\{ abortSignal \}: ToolExecution/, 'the tools receive the turn signal');
  assert.match(source, /createTimeoutSignal\(\d+, signal\)/, 'provider requests carry the signal');
  assert.match(source, /if \(abortSignal\?\.aborted\) throw error;/, 'an aborted tool rethrows instead of returning a result');
  assert.match(source, /if \(signal\?\.aborted\) throw err;/,
    'an aborted search never falls back to the next provider');
});

test('a stopped turn kills the shell command on the computer', () => {
  const source = read('lib/sandbox/tools.ts');
  assert.match(source, /\{ abortSignal \}: \{ abortSignal\?: AbortSignal \}/, 'run_code receives the turn signal');
  assert.match(source, /\.\.\.\(abortSignal \? \{ signal: abortSignal \} : \{\}\)/, 'the exec request carries the signal');
});
