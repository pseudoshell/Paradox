import assert from 'node:assert/strict';
import test from 'node:test';

import {
  cancelCloudRun,
  CloudRunClientError,
  streamCloudRunEvents,
} from './client.ts';

const runId = '01900000-0000-7000-8000-000000004001';

test('streams ordered SSE events and returns a reconnect cursor', async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => { globalThis.fetch = originalFetch; });
  const frames = [
    'retry: 1000\n\n',
    'id: 1\nevent: run.queued\ndata: {"phase":"queued"}\n\n',
    ': heartbeat\n\n',
    'id: 2\nevent: message.delta\ndata: {"delta":"hello"}\n\n',
  ].join('');
  globalThis.fetch = async () => new Response(frames, {
    headers: { 'Content-Type': 'text/event-stream' },
  });
  const events = [];
  const cursor = await streamCloudRunEvents(runId, {
    onEvent: (event) => events.push(event),
  });
  assert.equal(cursor, 2);
  assert.deepEqual(events, [
    { payload: { phase: 'queued' }, sequence: 1, type: 'run.queued' },
    { payload: { delta: 'hello' }, sequence: 2, type: 'message.delta' },
  ]);
});

test('rejects gaps so callers reconnect from the last acknowledged cursor', async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(
    'id: 2\nevent: message.delta\ndata: {"delta":"gap"}\n\n',
  );
  await assert.rejects(
    streamCloudRunEvents(runId, { onEvent: () => undefined }),
    (error) => error instanceof CloudRunClientError && error.retryable,
  );
});

test('uses the authenticated cancellation endpoint', async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => { globalThis.fetch = originalFetch; });
  let request;
  globalThis.fetch = async (input, init) => {
    request = { init, input };
    return Response.json({ status: 'cancelled' });
  };
  await cancelCloudRun(runId);
  assert.equal(request.input, `/api/runs/${runId}/cancel`);
  assert.equal(request.init.method, 'POST');
  assert.equal(request.init.credentials, 'same-origin');
});
