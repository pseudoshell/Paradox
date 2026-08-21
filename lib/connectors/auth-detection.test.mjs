import assert from 'node:assert/strict';
import test from 'node:test';

import { classifyConnectorAuth } from './auth-detection.ts';

test('classifies valid OAuth metadata before probing the endpoint', () => {
  assert.deepEqual(
    classifyConnectorAuth({
      oauthMetadataAvailable: true,
      oauthScopes: ['openid', 'openid', 'mcp:read'],
      probe: { status: 200 },
    }),
    {
      authType: 'oauth',
      confidence: 'high',
      reason: 'oauth-metadata',
      scopes: ['openid', 'mcp:read'],
    },
  );
});

test('classifies a successful unauthenticated MCP handshake as public', () => {
  assert.deepEqual(
    classifyConnectorAuth({ probe: { status: 200 } }),
    {
      authType: 'none',
      confidence: 'high',
      reason: 'public-mcp',
      scopes: [],
    },
  );
});

test('classifies an authentication challenge as bearer/API-key auth', () => {
  assert.deepEqual(
    classifyConnectorAuth({
      probe: {
        status: 401,
        wwwAuthenticate: 'Bearer realm="mcp"',
      },
    }),
    {
      authType: 'api-key',
      confidence: 'medium',
      reason: 'bearer-challenge',
      scopes: [],
    },
  );
});

test('does not silently treat malformed OAuth metadata as a public endpoint', () => {
  assert.deepEqual(
    classifyConnectorAuth({
      oauthMetadataInvalid: true,
      probe: { status: 200 },
    }),
    {
      authType: 'unknown',
      confidence: 'low',
      reason: 'invalid-oauth-metadata',
      scopes: [],
    },
  );
});

test('keeps unsupported responses manual instead of guessing', () => {
  assert.deepEqual(
    classifyConnectorAuth({ probe: { status: 404 } }),
    {
      authType: 'unknown',
      confidence: 'low',
      reason: 'unsupported-response',
      scopes: [],
    },
  );
});

test('does not classify a successful JSON-RPC error as public', () => {
  assert.deepEqual(
    classifyConnectorAuth({ probe: { protocolError: true, status: 200 } }),
    {
      authType: 'unknown',
      confidence: 'low',
      reason: 'unsupported-response',
      scopes: [],
    },
  );
});
