import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ChatStreamDecoder,
  encodeChatStreamArtifact,
  encodeChatStreamAttachment,
  encodeChatStreamComment,
  encodeChatStreamContent,
  encodeChatStreamMessage,
} from './chat-stream-protocol.ts';

const content = value => ({ type: 'content', content: value });

test('preserves whitespace-only content frames', () => {
  const decoder = new ChatStreamDecoder();
  const wire = [
    encodeChatStreamComment('padding', 4096),
    encodeChatStreamContent('Hello'),
    encodeChatStreamContent(' '),
    encodeChatStreamContent('world'),
    encodeChatStreamContent('\n\n  indented'),
  ].join('');

  assert.deepEqual(decoder.push(wire), [
    content('Hello'),
    content(' '),
    content('world'),
    content('\n\n  indented'),
  ]);
  assert.deepEqual(decoder.finish(), []);
});

test('handles frames split and coalesced across arbitrary network chunks', () => {
  const decoder = new ChatStreamDecoder();
  const wire = [
    encodeChatStreamComment('padding', 2048),
    encodeChatStreamContent('first'),
    encodeChatStreamComment('heartbeat'),
    encodeChatStreamContent('\n'),
    encodeChatStreamContent(': heartbeat'),
  ].join('');
  const splitPoints = [1, 7, 31, 105, 1024, wire.length - 3, wire.length];
  const output = [];
  let start = 0;

  for (const end of splitPoints) {
    output.push(...decoder.push(wire.slice(start, end)));
    start = end;
  }

  assert.deepEqual(output, [content('first'), content('\n'), content(': heartbeat')]);
  assert.deepEqual(decoder.finish(), []);
});

test('accepts CRLF-delimited frames', () => {
  const decoder = new ChatStreamDecoder();
  const wire = [
    encodeChatStreamComment('heartbeat'),
    encodeChatStreamContent('preserved content'),
  ].join('').replaceAll('\n', '\r\n');

  assert.deepEqual(decoder.push(wire), [content('preserved content')]);
  assert.deepEqual(decoder.finish(), []);
});

test('round-trips typed artifact frames without mixing them into assistant text', () => {
  const decoder = new ChatStreamDecoder();
  const events = [
    {
      type: 'start',
      artifactId: 'artifact-1',
      kind: 'markdown-document',
      title: 'Architecture notes',
    },
    { type: 'delta', artifactId: 'artifact-1', delta: '# Notes\n' },
    { type: 'complete', artifactId: 'artifact-1' },
  ];
  const wire = events.map(encodeChatStreamArtifact).join('');

  assert.deepEqual(
    decoder.push(wire),
    events.map(artifact => ({ type: 'artifact', artifact })),
  );
  assert.deepEqual(decoder.finish(), []);
});

test('carries a shared file as its own frame', () => {
  const decoder = new ChatStreamDecoder();
  const attachment = {
    category: 'image',
    fileId: '11111111-1111-4111-8111-111111111111',
    id: '11111111-1111-4111-8111-111111111111',
    mimeType: 'image/png',
    name: 'screenshot.png',
    size: 59028,
    source: 'computer',
  };

  const events = decoder.push(
    encodeChatStreamContent('Here it is:')
    + encodeChatStreamAttachment(attachment)
    + encodeChatStreamContent(' done'),
  );

  assert.deepEqual(events, [
    content('Here it is:'),
    { type: 'attachment', attachment },
    content(' done'),
  ]);
});

test('rejects an attachment frame without a file identity', () => {
  const decoder = new ChatStreamDecoder();
  const wire = 'event: attachment\ndata: {"name":"x.png"}\n\n';
  assert.throws(() => decoder.push(wire), /Invalid chat stream attachment frame/);
});

test('a replacement frame states the whole answer and keeps its sequence', () => {
  const decoder = new ChatStreamDecoder();
  const wire = [
    encodeChatStreamContent('Half an ans'),
    encodeChatStreamMessage('Half an answer, restated.', { id: 7 }),
    encodeChatStreamContent(' then more.'),
  ].join('');

  assert.deepEqual(decoder.push(wire), [
    content('Half an ans'),
    { type: 'message', content: 'Half an answer, restated.', id: 7 },
    content(' then more.'),
  ]);
  assert.deepEqual(decoder.finish(), []);
});

test('a replacement frame cannot be mistaken for a delta', () => {
  const frame = encodeChatStreamMessage('whole', { id: 1 });
  assert.match(frame, /^id: 1\nevent: message\ndata: "whole"\n\n$/);
});
