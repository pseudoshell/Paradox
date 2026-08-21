import assert from 'node:assert/strict';
import test from 'node:test';

import { buildOAuthAuthorizationUrl } from './oauth-authorization.ts';

test('builds an audience-bound PKCE authorization request without secrets', () => {
  const authorizationUrl = buildOAuthAuthorizationUrl(
    {
      authorizationEndpoint: 'https://auth.example/authorize?tenant=one',
      authorizationServer: 'https://auth.example/',
      clientIdMetadataDocumentSupported: false,
      codeChallengeMethodsSupported: ['S256'],
      grantTypesSupported: ['authorization_code'],
      registrationEndpoint: 'https://auth.example/register',
      resource: 'https://mcp.example/mcp',
      responseTypesSupported: ['code'],
      scopesSupported: ['files:read', 'files:write'],
      tokenEndpoint: 'https://auth.example/token',
    },
    {
      clientId: 'paradox-client',
      clientSecret: 'must-not-leak',
      registrationAccessToken: 'must-not-leak-either',
      registrationClientUri: null,
      tokenEndpointAuthMethod: 'client_secret_basic',
    },
    {
      codeChallenge: 'challenge',
      codeChallengeMethod: 'S256',
      expiresAt: '2026-08-09T00:10:00.000Z',
      installationId: '01900000-0000-7000-8000-000000000001',
      redirectUri: 'https://paradox.example/auth/connectors/callback',
      state: 'x'.repeat(43),
      transactionId: '01900000-0000-7000-8000-000000000002',
    },
  );
  const url = new URL(authorizationUrl);
  assert.equal(url.searchParams.get('tenant'), 'one');
  assert.equal(url.searchParams.get('resource'), 'https://mcp.example/mcp');
  assert.equal(url.searchParams.get('scope'), 'files:read files:write');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authorizationUrl.includes('must-not-leak'), false);
});
