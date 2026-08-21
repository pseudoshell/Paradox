import assert from 'node:assert/strict';
import test from 'node:test';

import { EgressPolicyError } from './egress-policy.ts';
import { createPinnedMcpFetch } from './pinned-mcp-fetch.server.ts';

const endpoint = 'https://mcp.example/tools';
const publicLookup = async () => [{ address: '8.8.8.8', family: 4 }];

test('pins authenticated MCP requests to the exact configured endpoint', async () => {
  let observed;
  const fetch = createPinnedMcpFetch(endpoint, {
    accessToken: 'access-token',
    lookup: publicLookup,
    requestTarget: async (target, request) => {
      observed = { request, target };
      return {
        body: Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} })),
        headers: { 'content-type': 'application/json' },
        status: 200,
      };
    },
  });
  const response = await fetch(endpoint, {
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call' }),
    headers: {
      accept: 'application/json, text/event-stream',
      cookie: 'must-not-cross-boundary',
      'mcp-protocol-version': '2025-11-25',
    },
    method: 'POST',
  });

  assert.equal(response.status, 200);
  assert.equal(observed.target.address, '8.8.8.8');
  assert.equal(observed.target.url.toString(), endpoint);
  assert.equal(observed.request.headers.authorization, 'Bearer access-token');
  assert.equal(observed.request.headers.cookie, undefined);
  assert.equal(
    observed.request.headers['mcp-protocol-version'],
    '2025-11-25',
  );
});

test('keeps public MCP requests credential-free', async () => {
  let observed;
  const fetch = createPinnedMcpFetch(endpoint, {
    accessToken: null,
    lookup: publicLookup,
    requestTarget: async (_target, request) => {
      observed = request;
      return { body: new Uint8Array(), headers: {}, status: 204 };
    },
  });
  await fetch(endpoint, { method: 'POST' });
  assert.equal(observed.headers.authorization, undefined);
});

test('accepts empty MCP acknowledgements without relaxing payload media types', async () => {
  const acknowledgementFetch = createPinnedMcpFetch(endpoint, {
    accessToken: 'access-token',
    lookup: publicLookup,
    requestTarget: async () => ({
      body: new Uint8Array(),
      headers: { 'content-type': 'text/plain' },
      status: 202,
    }),
  });
  const acknowledgement = await acknowledgementFetch(endpoint, { method: 'POST' });
  assert.equal(acknowledgement.status, 202);

  const payloadFetch = createPinnedMcpFetch(endpoint, {
    accessToken: 'access-token',
    lookup: publicLookup,
    requestTarget: async () => ({
      body: Buffer.from('unexpected payload'),
      headers: { 'content-type': 'text/plain' },
      status: 200,
    }),
  });
  await assert.rejects(
    payloadFetch(endpoint, { method: 'POST' }),
    (error) => error instanceof EgressPolicyError
      && error.code === 'EGRESS_RESPONSE_REJECTED',
  );
});

test('exposes bounded authentication challenges only when explicitly requested', async () => {
  const requestTarget = async () => ({
    body: Buffer.from('credentials required'),
    headers: {
      'content-type': 'text/plain',
      'www-authenticate': 'Bearer realm="mcp"',
    },
    status: 401,
  });
  const strictFetch = createPinnedMcpFetch(endpoint, {
    accessToken: null,
    lookup: publicLookup,
    requestTarget,
  });
  await assert.rejects(
    strictFetch(endpoint, { method: 'POST' }),
    (error) => error instanceof EgressPolicyError
      && error.code === 'EGRESS_RESPONSE_REJECTED',
  );

  const detectionFetch = createPinnedMcpFetch(endpoint, {
    acceptAuthChallenge: true,
    accessToken: null,
    lookup: publicLookup,
    requestTarget,
  });
  const response = await detectionFetch(endpoint, { method: 'POST' });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('www-authenticate'), 'Bearer realm="mcp"');
});

test('rejects target and authorization substitution before network access', async () => {
  let requests = 0;
  const fetch = createPinnedMcpFetch(endpoint, {
    accessToken: 'access-token',
    lookup: publicLookup,
    requestTarget: async () => {
      requests += 1;
      return { body: new Uint8Array(), headers: {}, status: 204 };
    },
  });

  await assert.rejects(
    fetch('https://attacker.example/tools', { method: 'POST' }),
    (error) => error instanceof EgressPolicyError
      && error.code === 'MCP_ENDPOINT_SUBSTITUTION_REJECTED',
  );
  await assert.rejects(
    fetch(endpoint, {
      headers: { authorization: 'Bearer attacker-token' },
      method: 'POST',
    }),
    (error) => error instanceof EgressPolicyError
      && error.code === 'MCP_AUTHORIZATION_SUBSTITUTION_REJECTED',
  );
  assert.equal(requests, 0);
});

test('does not open unsolicited GET streams for one-shot execution', async () => {
  let requests = 0;
  const fetch = createPinnedMcpFetch(endpoint, {
    accessToken: 'access-token',
    lookup: publicLookup,
    requestTarget: async () => {
      requests += 1;
      return { body: new Uint8Array(), headers: {}, status: 200 };
    },
  });

  const response = await fetch(endpoint, { method: 'GET' });
  assert.equal(response.status, 405);
  assert.equal(requests, 0);
});

test('rejects private DNS answers and authenticated redirects', async () => {
  const privateFetch = createPinnedMcpFetch(endpoint, {
    accessToken: 'access-token',
    lookup: async () => [{ address: '10.0.0.5', family: 4 }],
  });
  await assert.rejects(
    privateFetch(endpoint, { method: 'POST' }),
    (error) => error instanceof EgressPolicyError
      && error.code === 'FORBIDDEN_EGRESS_TARGET',
  );

  const redirectingFetch = createPinnedMcpFetch(endpoint, {
    accessToken: 'access-token',
    lookup: publicLookup,
    requestTarget: async () => ({
      body: new Uint8Array(),
      headers: {},
      status: 307,
    }),
  });
  await assert.rejects(
    redirectingFetch(endpoint, { method: 'POST' }),
    (error) => error instanceof EgressPolicyError
      && error.code === 'EGRESS_REDIRECT_REJECTED',
  );
});
