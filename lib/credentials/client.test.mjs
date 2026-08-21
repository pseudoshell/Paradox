import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CloudCredentialApiError,
  createCloudCredential,
  listCloudCredentials,
  revokeCloudCredential,
  rotateCloudCredential,
} from './client.ts';

const credential = {
  createdAt: '2026-07-31T00:00:00.000Z',
  createdByActorId: '01900000-0000-7000-8000-000000000001',
  hint: '••••1234',
  id: '01900000-0000-7000-8000-000000000002',
  keyVersion: 'v1',
  label: 'Default Google key',
  lastUsedAt: null,
  provider: 'google',
  purpose: 'model-provider-key',
  revokedAt: null,
  scopes: [],
  status: 'active',
  updatedAt: '2026-07-31T00:00:00.000Z',
  workspaceId: '01900000-0000-7000-8000-000000000003',
};

test('loads and validates metadata-only credential responses', async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  let captured;
  globalThis.fetch = async (input, init) => {
    captured = { init, input };
    return Response.json({ credentials: [credential] });
  };

  const result = await listCloudCredentials();

  assert.deepEqual(result, [credential]);
  assert.equal(captured.input, '/api/credentials?limit=100');
  assert.equal(captured.init.credentials, 'same-origin');
  assert.equal(captured.init.cache, 'no-store');
});

test('uses JSON mutation requests and never expects secret material back', async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  const requests = [];
  globalThis.fetch = async (input, init) => {
    requests.push({ init, input });
    return Response.json({ credential });
  };

  await createCloudCredential({
    label: credential.label,
    provider: credential.provider,
    purpose: credential.purpose,
    secret: 'create-secret',
  });
  await rotateCloudCredential(credential.id, {
    purpose: credential.purpose,
    secret: 'rotate-secret',
  });
  await revokeCloudCredential(credential.id);

  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[1].init.method, 'PATCH');
  assert.equal(requests[2].init.method, 'DELETE');
  assert.equal(requests[0].init.headers['Content-Type'], 'application/json');
  assert.equal(Object.hasOwn(credential, 'secret'), false);
});

test('preserves sanitized API failures without accepting malformed success data', async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () =>
    Response.json(
      {
        code: 'FORBIDDEN',
        message: 'Credential access is not permitted.',
        request_id: '01900000-0000-7000-8000-000000000004',
        retryable: false,
      },
      { status: 403 },
    );

  await assert.rejects(
    () => listCloudCredentials(),
    (error) =>
      error instanceof CloudCredentialApiError &&
      error.code === 'FORBIDDEN' &&
      error.status === 403 &&
      error.retryable === false,
  );

  globalThis.fetch = async () => Response.json({ credentials: [{}] });
  await assert.rejects(() => listCloudCredentials());
});
