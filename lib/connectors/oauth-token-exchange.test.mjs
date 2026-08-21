import assert from 'node:assert/strict';
import test from 'node:test';

import {
  OAuthTokenExchangeError,
  exchangeOAuthAuthorizationCode,
  refreshOAuthAccessToken,
} from './oauth-token-exchange.server.ts';

function transaction(overrides = {}) {
  return {
    authorizationEndpoint: 'https://auth.example/authorize',
    authorizationServer: 'https://auth.example/',
    clientId: 'client id',
    clientSecret: null,
    codeVerifier: 'v'.repeat(43),
    installationId: '01900000-0000-7000-8000-000000000001',
    redirectUri: 'https://paradox.example/auth/connectors/callback',
    registrationAccessToken: null,
    registrationClientUri: null,
    resource: 'https://mcp.example/mcp',
    scopes: ['tools:read'],
    tokenEndpoint: 'https://auth.example/token',
    tokenEndpointAuthMethod: 'none',
    transactionId: '01900000-0000-7000-8000-000000000002',
    ...overrides,
  };
}

test('exchanges a public-client code with PKCE and resource binding', async () => {
  let observed;
  const result = await exchangeOAuthAuthorizationCode(
    transaction(),
    'authorization-code',
    {
      postForm: async (url, body, options) => {
        observed = { authorization: options.authorization, body, url };
        return {
          body: {
            access_token: 'access-token',
            expires_in: 3600,
            refresh_token: 'refresh-token',
            scope: 'tools:read',
            token_type: 'Bearer',
          },
          finalUrl: url,
          status: 200,
        };
      },
    },
  );
  assert.equal(observed.url, 'https://auth.example/token');
  assert.equal(observed.authorization, undefined);
  assert.equal(observed.body.get('client_id'), 'client id');
  assert.equal(observed.body.get('code_verifier'), 'v'.repeat(43));
  assert.equal(observed.body.get('resource'), 'https://mcp.example/mcp');
  assert.equal(result.accessToken, 'access-token');
  assert.equal(result.refreshToken, 'refresh-token');
  assert.deepEqual(result.grantedScopes, ['tools:read']);
});

test('uses Basic authentication without putting a client secret in the body', async () => {
  let observed;
  await exchangeOAuthAuthorizationCode(
    transaction({
      clientId: 'client id',
      clientSecret: 'secret value',
      tokenEndpointAuthMethod: 'client_secret_basic',
    }),
    'code',
    {
      postForm: async (_url, body, options) => {
        observed = { authorization: options.authorization, body };
        return {
          body: { access_token: 'access', token_type: 'bearer' },
          finalUrl: 'https://auth.example/token',
          status: 200,
        };
      },
    },
  );
  assert.match(observed.authorization, /^Basic /);
  assert.equal(observed.body.has('client_secret'), false);
  assert.equal(observed.body.has('client_id'), false);
});

test('rejects provider errors and malformed bearer responses without leaking bodies', async () => {
  await assert.rejects(
    exchangeOAuthAuthorizationCode(transaction(), 'code', {
      postForm: async () => ({
        body: { error: 'invalid_grant', error_description: 'sensitive' },
        finalUrl: 'https://auth.example/token',
        status: 400,
      }),
    }),
    (error) => error instanceof OAuthTokenExchangeError
      && error.code === 'OAUTH_PROVIDER_INVALID_GRANT'
      && !error.message.includes('sensitive'),
  );
  await assert.rejects(
    exchangeOAuthAuthorizationCode(transaction(), 'code', {
      postForm: async () => ({
        body: { access_token: 'access', token_type: 'mac' },
        finalUrl: 'https://auth.example/token',
        status: 200,
      }),
    }),
    (error) => error instanceof OAuthTokenExchangeError
      && error.code === 'INVALID_OAUTH_TOKEN_RESPONSE',
  );
});

test('refreshes with the exact resource and preserves scope when omitted', async () => {
  let observed;
  const result = await refreshOAuthAccessToken(
    {
      clientId: 'public-client',
      clientSecret: null,
      grantedScopes: ['tools:read'],
      refreshToken: 'rotating-refresh-token',
      resource: 'https://mcp.example/mcp',
      tokenEndpoint: 'https://auth.example/token',
      tokenEndpointAuthMethod: 'none',
    },
    {
      postForm: async (url, body, options) => {
        observed = { authorization: options.authorization, body, url };
        return {
          body: {
            access_token: 'new-access-token',
            expires_in: 1800,
            token_type: 'Bearer',
          },
          finalUrl: url,
          status: 201,
        };
      },
    },
  );
  assert.equal(observed.body.get('grant_type'), 'refresh_token');
  assert.equal(observed.body.get('refresh_token'), 'rotating-refresh-token');
  assert.equal(observed.body.get('resource'), 'https://mcp.example/mcp');
  assert.equal(observed.body.get('client_id'), 'public-client');
  assert.equal(result.refreshToken, null);
  assert.deepEqual(result.grantedScopes, ['tools:read']);
});
