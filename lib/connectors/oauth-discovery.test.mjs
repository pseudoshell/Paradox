import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildAuthorizationServerMetadataUrls,
  buildProtectedResourceMetadataUrls,
  discoverConnectorOAuthMetadata,
  OAuthDiscoveryError,
  parseResourceMetadataUrlFromChallenge,
} from './oauth-discovery.server.ts';

test('builds RFC 9728 path-specific, endpoint-relative, and root protected-resource URLs', () => {
  assert.deepEqual(
    buildProtectedResourceMetadataUrls('https://mcp.example/public/mcp'),
    [
      'https://mcp.example/.well-known/oauth-protected-resource/public/mcp',
      'https://mcp.example/public/mcp/.well-known/oauth-protected-resource',
      'https://mcp.example/.well-known/oauth-protected-resource',
    ],
  );
  assert.deepEqual(
    buildProtectedResourceMetadataUrls('https://mcp.example'),
    ['https://mcp.example/.well-known/oauth-protected-resource'],
  );
  assert.deepEqual(
    buildAuthorizationServerMetadataUrls('https://auth.example/tenant'),
    [
      'https://auth.example/.well-known/oauth-authorization-server/tenant',
      'https://auth.example/.well-known/openid-configuration/tenant',
      'https://auth.example/tenant/.well-known/openid-configuration',
    ],
  );
});

test('extracts only bounded Bearer resource metadata challenges', () => {
  assert.equal(
    parseResourceMetadataUrlFromChallenge(
      'Bearer realm="mcp", resource_metadata="https://mcp.example/oauth/resource"',
    ),
    'https://mcp.example/oauth/resource',
  );
  assert.equal(
    parseResourceMetadataUrlFromChallenge('Basic realm="mcp"'),
    null,
  );
  assert.equal(
    parseResourceMetadataUrlFromChallenge(
      'Bearer resource_metadata="https://mcp.example/a\\"b"',
    ),
    null,
  );
});

test('discovers and normalizes an RFC-compliant OAuth server', async () => {
  const requested = [];
  const metadata = await discoverConnectorOAuthMetadata(
    'https://mcp.example/public/mcp',
    {
      fetchJson: async (url) => {
        requested.push(url);
        if (url.includes('oauth-protected-resource')) {
          return {
            body: {
              authorization_servers: ['https://auth.example/tenant'],
              resource: 'https://mcp.example/public/mcp',
              scopes_supported: ['files:read', 'files:write'],
            },
            finalUrl: url,
            status: 200,
          };
        }
        return {
          body: {
            authorization_endpoint: 'https://auth.example/authorize',
            code_challenge_methods_supported: ['S256'],
            grant_types_supported: ['authorization_code'],
            issuer: 'https://auth.example/tenant',
            registration_endpoint: 'https://auth.example/register',
            response_types_supported: ['code'],
            scopes_supported: ['files:read'],
            token_endpoint: 'https://auth.example/token',
          },
          finalUrl: url,
          status: 200,
        };
      },
    },
  );

  assert.equal(requested.length, 2);
  assert.equal(metadata.authorizationEndpoint, 'https://auth.example/authorize');
  assert.equal(metadata.clientIdMetadataDocumentSupported, false);
  assert.equal(metadata.tokenEndpoint, 'https://auth.example/token');
  assert.deepEqual(metadata.scopesSupported, ['files:read']);
});

test('falls back to the endpoint-relative metadata document when the RFC path is unreachable', async () => {
  const requested = [];
  const metadata = await discoverConnectorOAuthMetadata(
    'https://mcp.example/food',
    {
      fetchJson: async (url) => {
        requested.push(url);
        if (url === 'https://mcp.example/.well-known/oauth-protected-resource/food') {
          throw new Error('Authentication required');
        }
        if (url === 'https://mcp.example/food/.well-known/oauth-protected-resource') {
          return {
            body: {
              authorization_servers: ['https://mcp.example/auth'],
              resource: 'https://mcp.example/food',
              scopes_supported: ['mcp:tools'],
            },
            finalUrl: url,
            status: 200,
          };
        }
        if (url.includes('oauth-protected-resource')) {
          return {
            body: {
              authorization_servers: ['https://mcp.example/auth'],
              resource: 'https://mcp.example',
              scopes_supported: ['mcp:tools'],
            },
            finalUrl: url,
            status: 200,
          };
        }
        return {
          body: {
            authorization_endpoint: 'https://mcp.example/auth/authorize',
            code_challenge_methods_supported: ['S256'],
            grant_types_supported: ['authorization_code'],
            issuer: 'https://mcp.example/auth',
            registration_endpoint: 'https://mcp.example/auth/register',
            response_types_supported: ['code'],
            token_endpoint: 'https://mcp.example/auth/token',
          },
          finalUrl: url,
          status: 200,
        };
      },
    },
  );

  assert.deepEqual(requested, [
    'https://mcp.example/.well-known/oauth-protected-resource/food',
    'https://mcp.example/food/.well-known/oauth-protected-resource',
    'https://mcp.example/.well-known/oauth-authorization-server/auth',
  ]);
  assert.equal(metadata.resource, 'https://mcp.example/food');
  assert.equal(metadata.authorizationServer, 'https://mcp.example/auth');
  assert.equal(metadata.registrationEndpoint, 'https://mcp.example/auth/register');
  assert.deepEqual(metadata.scopesSupported, ['mcp:tools']);
});

test('uses a Bearer challenge when protected-resource metadata is not conventional', async () => {
  const requested = [];
  const metadata = await discoverConnectorOAuthMetadata(
    'https://mcp.example/custom/mcp',
    {
      fetchAuthChallenge: async () =>
        'Bearer resource_metadata="https://metadata.example/resources/paradox"',
      fetchJson: async (url) => {
        requested.push(url);
        if (url === 'https://metadata.example/resources/paradox') {
          return {
            body: {
              authorization_servers: ['https://auth.example'],
              resource: 'https://mcp.example/custom/mcp',
            },
            finalUrl: url,
            status: 200,
          };
        }
        if (url.includes('oauth-protected-resource')) {
          throw new Error('not found');
        }
        return {
          body: {
            authorization_endpoint: 'https://auth.example/authorize',
            code_challenge_methods_supported: ['S256'],
            issuer: 'https://auth.example/',
            token_endpoint: 'https://auth.example/token',
          },
          finalUrl: url,
          status: 200,
        };
      },
    },
  );

  assert.equal(metadata.authorizationEndpoint, 'https://auth.example/authorize');
  assert.ok(requested.includes('https://metadata.example/resources/paradox'));
});

test('rejects resource substitution and authorization servers without S256', async () => {
  await assert.rejects(
    discoverConnectorOAuthMetadata('https://mcp.example/mcp', {
      fetchJson: async (url) => ({
        body: {
          authorization_servers: ['https://auth.example'],
          resource: 'https://attacker.example/mcp',
        },
        finalUrl: url,
        status: 200,
      }),
    }),
    (error) => error instanceof OAuthDiscoveryError
      && error.code === 'INVALID_PROTECTED_RESOURCE_METADATA',
  );

  await assert.rejects(
    discoverConnectorOAuthMetadata('https://mcp.example/mcp', {
      fetchJson: async (url) => ({
        body: url.includes('oauth-protected-resource')
          ? {
            authorization_servers: ['https://auth.example'],
            resource: 'https://mcp.example/mcp',
          }
          : {
            authorization_endpoint: 'https://auth.example/authorize',
            code_challenge_methods_supported: ['plain'],
            issuer: 'https://auth.example/',
            token_endpoint: 'https://auth.example/token',
          },
        finalUrl: url,
        status: 200,
      }),
    }),
    (error) => error instanceof OAuthDiscoveryError
      && error.code === 'OAUTH_METADATA_UNAVAILABLE',
  );
});

test('CONNECTORS-REOPEN-01 Slice 5: enforces exact normalized OAuth issuer and rejects prefix/path mismatches', async () => {
  // Test 1: exact normalized match with trailing slash difference passes
  const valid = await discoverConnectorOAuthMetadata('https://mcp.example/mcp', {
    fetchJson: async (url) => ({
      body: url.includes('oauth-protected-resource')
        ? {
          authorization_servers: ['https://auth.example/tenant'],
          resource: 'https://mcp.example/mcp',
        }
        : {
          authorization_endpoint: 'https://auth.example/authorize',
          code_challenge_methods_supported: ['S256'],
          grant_types_supported: ['authorization_code'],
          issuer: 'https://auth.example/tenant/',
          response_types_supported: ['code'],
          token_endpoint: 'https://auth.example/token',
        },
      finalUrl: url,
      status: 200,
    }),
  });
  assert.equal(valid.authorizationServer, 'https://auth.example/tenant');

  // Test 2: prefix match (e.g. attacker-subdomain or tenant-phish) is strictly rejected
  for (const mismatchedIssuer of [
    'https://auth.example/tenant-phish',
    'https://auth.example/tenant/sub',
    'https://auth.example',
  ]) {
    await assert.rejects(
      discoverConnectorOAuthMetadata('https://mcp.example/mcp', {
        fetchJson: async (url) => ({
          body: url.includes('oauth-protected-resource')
            ? {
              authorization_servers: ['https://auth.example/tenant'],
              resource: 'https://mcp.example/mcp',
            }
            : {
              authorization_endpoint: 'https://auth.example/authorize',
              code_challenge_methods_supported: ['S256'],
              grant_types_supported: ['authorization_code'],
              issuer: mismatchedIssuer,
              response_types_supported: ['code'],
              token_endpoint: 'https://auth.example/token',
            },
          finalUrl: url,
          status: 200,
        }),
      }),
      (error) => error instanceof OAuthDiscoveryError
        && error.code === 'OAUTH_METADATA_UNAVAILABLE',
    );
  }
});

