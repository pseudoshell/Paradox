import assert from 'node:assert/strict';
import test from 'node:test';

import {
  allowsDevelopmentOAuthLoopback,
  buildOAuthClientMetadataDocument,
  OAuthClientConfigurationError,
  parseOAuthClientRuntimeConfig,
  resolveConfiguredOAuthClient,
} from './oauth-client-config.ts';

test('permits loopback OAuth callbacks only in development', () => {
  assert.equal(allowsDevelopmentOAuthLoopback('development'), true);
  assert.equal(allowsDevelopmentOAuthLoopback('production'), false);
  assert.equal(allowsDevelopmentOAuthLoopback(undefined), false);
});

const metadata = {
  authorizationEndpoint: 'https://auth.example/authorize',
  authorizationServer: 'https://auth.example/',
  clientIdMetadataDocumentSupported: true,
  codeChallengeMethodsSupported: ['S256'],
  grantTypesSupported: ['authorization_code'],
  registrationEndpoint: 'https://auth.example/register',
  resource: 'https://mcp.example/mcp',
  responseTypesSupported: ['code'],
  scopesSupported: ['mcp:read'],
  tokenEndpoint: 'https://auth.example/token',
};

test('derives an exact callback and self-identifying CIMD document', () => {
  const config = parseOAuthClientRuntimeConfig({
    PARADOX_PUBLIC_ORIGIN: 'https://paradox.example',
  });
  assert.equal(
    config.redirectUri,
    'https://paradox.example/auth/connectors/callback',
  );
  assert.deepEqual(buildOAuthClientMetadataDocument(config), {
    client_id: 'https://paradox.example/oauth/client-metadata',
    client_name: 'Paradox',
    client_uri: 'https://paradox.example',
    grant_types: ['authorization_code'],
    redirect_uris: ['https://paradox.example/auth/connectors/callback'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  });
});

test('prioritizes an exact pre-registered client over CIMD', () => {
  const config = parseOAuthClientRuntimeConfig({
    PARADOX_PUBLIC_ORIGIN: 'https://paradox.example',
    PARADOX_OAUTH_PRE_REGISTERED_CLIENTS: JSON.stringify({
      'https://auth.example/': {
        clientId: 'registered-paradox',
        clientSecret: 'server-only-secret',
        tokenEndpointAuthMethod: 'client_secret_basic',
      },
    }),
  });
  assert.deepEqual(resolveConfiguredOAuthClient(metadata, config), {
    clientId: 'registered-paradox',
    clientSecret: 'server-only-secret',
    registrationAccessToken: null,
    registrationClientUri: null,
    tokenEndpointAuthMethod: 'client_secret_basic',
  });
});

test('selects CIMD only when advertised and HTTPS-hosted', () => {
  const config = parseOAuthClientRuntimeConfig({
    PARADOX_PUBLIC_ORIGIN: 'https://paradox.example',
  });
  assert.equal(
    resolveConfiguredOAuthClient(metadata, config)?.clientId,
    'https://paradox.example/oauth/client-metadata',
  );
  assert.equal(
    resolveConfiguredOAuthClient(
      { ...metadata, clientIdMetadataDocumentSupported: false },
      config,
    ),
    null,
  );

  const localConfig = parseOAuthClientRuntimeConfig(
    { PARADOX_PUBLIC_ORIGIN: 'http://localhost:3000' },
    true,
  );
  assert.equal(localConfig.clientMetadataUrl, null);
  assert.equal(resolveConfiguredOAuthClient(metadata, localConfig), null);
});

test('rejects untrusted origins and malformed confidential clients', () => {
  for (const environment of [
    { PARADOX_PUBLIC_ORIGIN: 'https://paradox.example/attacker-callback' },
    { PARADOX_PUBLIC_ORIGIN: 'https://user:secret@paradox.example' },
    {
      PARADOX_PUBLIC_ORIGIN: 'https://paradox.example',
      PARADOX_OAUTH_PRE_REGISTERED_CLIENTS: JSON.stringify({
        'https://auth.example/': {
          clientId: 'broken-client',
          tokenEndpointAuthMethod: 'client_secret_post',
        },
      }),
    },
    {
      PARADOX_PUBLIC_ORIGIN: 'https://paradox.example',
      PARADOX_OAUTH_PRE_REGISTERED_CLIENTS: JSON.stringify({
        'https://auth.example': {
          clientId: 'non-canonical-key',
        },
      }),
    },
  ]) {
    assert.throws(
      () => parseOAuthClientRuntimeConfig(environment),
      (error) => error instanceof OAuthClientConfigurationError,
    );
  }
});
