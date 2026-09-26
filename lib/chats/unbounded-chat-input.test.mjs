import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  MAX_CHAT_JSON_BYTES,
  MAX_CHAT_TURN_JSON_BYTES,
  readBoundedJson,
  readChatJson,
  readChatTurnJson,
} from './bounded-json.ts';
import { ChatApiRequestError } from './pagination.ts';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '../..');

test('Slice 02: readBoundedJson rejects non-application/json content-type with 400', async () => {
  const req = new Request('https://paradox.ai/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: 'hello world',
  });

  await assert.rejects(
    () => readBoundedJson(req, 1024),
    (err) => {
      assert.ok(err instanceof ChatApiRequestError);
      assert.equal(err.code, 'INVALID_CHAT_REQUEST');
      assert.equal(err.status, 400);
      return true;
    },
  );
});

test('Slice 02: readBoundedJson rejects missing body with 400', async () => {
  const req = new Request('https://paradox.ai/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });

  await assert.rejects(
    () => readBoundedJson(req, 1024),
    (err) => {
      assert.ok(err instanceof ChatApiRequestError);
      assert.equal(err.status, 400);
      return true;
    },
  );
});

test('Slice 02: readBoundedJson rejects declared Content-Length exceeding maximumBytes without acquiring reader', async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{}'));
      controller.close();
    },
  });

  const req = new Request('https://paradox.ai/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': '10485760', // 10 MB
    },
    body: stream,
    duplex: 'half',
  });

  let readerAcquired = false;
  const originalGetReader = req.body.getReader.bind(req.body);
  req.body.getReader = () => {
    readerAcquired = true;
    return originalGetReader();
  };

  await assert.rejects(
    () => readBoundedJson(req, MAX_CHAT_JSON_BYTES),
    (err) => {
      assert.ok(err instanceof ChatApiRequestError);
      assert.equal(err.status, 400);
      return true;
    },
  );
  assert.equal(readerAcquired, false, 'Should reject on Content-Length header before stream reader is acquired');
});

test('Slice 02: readBoundedJson counts streaming bytes and cancels reader when exceeding maximumBytes', async () => {
  let streamCancelled = false;
  const chunk = new Uint8Array(2048); // 2KB chunk
  const stream = new ReadableStream({
    pull(controller) {
      controller.enqueue(chunk);
    },
    cancel() {
      streamCancelled = true;
    },
  });

  const req = new Request('https://paradox.ai/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: stream,
    duplex: 'half',
  });

  // Limit to 4KB (MAX_CHAT_JSON_BYTES). 3 chunks = 6KB -> exceeds limit on chunk 3
  await assert.rejects(
    () => readBoundedJson(req, MAX_CHAT_JSON_BYTES),
    (err) => {
      assert.ok(err instanceof ChatApiRequestError);
      assert.equal(err.status, 400);
      return true;
    },
  );
  assert.equal(streamCancelled, true, 'Stream reader must be cancelled on byte overflow');
});

test('Slice 02: readBoundedJson accepts and parses valid JSON within bounds', async () => {
  const payload = {
    chatId: '01900000-0000-7000-8000-000000000001',
    messages: [{ role: 'user', content: 'test message within bounds' }],
  };
  const req = new Request('https://paradox.ai/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const result = await readChatTurnJson(req);
  assert.deepEqual(result, payload);
});

test('Slice 02: chat endpoints strictly enforce bounded JSON reading and ban unbounded req.json()', () => {
  const routesToCheck = [
    {
      file: 'app/api/chat/route.ts',
      expectedReader: 'readChatTurnJson',
    },
    {
      file: 'app/api/chat/research/route.ts',
      expectedReader: 'readChatTurnJson',
    },
    {
      file: 'app/api/chat/title/route.ts',
      expectedReader: 'readChatTurnJson',
    },
    {
      file: 'app/api/chats/[chatId]/messages/route.ts',
      expectedReader: 'readChatTurnJson',
    },
  ];

  for (const { file, expectedReader } of routesToCheck) {
    const fullPath = path.join(repoRoot, file);
    assert.ok(fs.existsSync(fullPath), `${file} must exist`);
    const source = fs.readFileSync(fullPath, 'utf8');

    // Strip comments to verify live code
    const stripped = source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*/g, '');

    // Assert that the route imports and uses the bounded reader
    assert.match(
      stripped,
      new RegExp(`\\b${expectedReader}\\b`),
      `${file} must use ${expectedReader}`,
    );

    // Assert that unbounded req.json() / request.json() is NOT called
    assert.doesNotMatch(
      stripped,
      /\b(?:req|request)\.json\s*\(\s*\)/,
      `${file} must NOT call unbounded req.json() or request.json()`,
    );
  }
});
