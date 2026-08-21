import assert from 'node:assert/strict';
import test from 'node:test';

import { EgressPolicyError } from './egress-policy.ts';
import {
  OAuthRegistrationError,
  registerDynamicOAuthClient,
} from './oauth-registration.server.ts';

const metadata = {
  authorizationEndpoint: 'https://auth.example/authorize',
  authorizationServer: 'https://auth.example/',
  clientIdMetadataDocumentSupported: false,
  codeChallengeMethodsSupported: ['S256'],
  grantTypesSupported: ['authorization_code'],
  registrationEndpoint: 'https://auth.example/register',
  resource: 'https://mcp.example/mcp',
  responseTypesSupported: ['code'],
  scopesSupported: ['files:read'],
  tokenEndpoint: 'https://auth.example/token',
};

test('registers a public OAuth client with an exact callback', async () => {
  let requestBody;
  const registration = await registerDynamicOAuthClient(
    metadata,
    'https://paradox.example/auth/connectors/callback',
    {
      postJson: async (_url, body) => {
        requestBody = body;
        return {
          body: { client_id: 'paradox-client', token_endpoint_auth_method: 'none' },
          finalUrl: 'https://auth.example/register',
          status: 201,
        };
      },
    },
  );

  assert.deepEqual(requestBody, {
    client_name: 'Paradox',
    grant_types: ['authorization_code'],
    redirect_uris: ['https://paradox.example/auth/connectors/callback'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  });
  assert.equal(registration.clientId, 'paradox-client');
  assert.equal(registration.clientSecret, null);
});

test('keeps confidential registration material server-side and validates pairs', async () => {
  const registration = await registerDynamicOAuthClient(metadata, 'https://paradox.example/auth/connectors/callback', {
    postJson: async () => ({
      body: {
        client_id: 'confidential-client',
        client_secret: 'client-secret',
        registration_access_token: 'registration-token',
        registration_client_uri: 'https://auth.example/register/confidential-client',
        token_endpoint_auth_method: 'client_secret_basic',
      },
      finalUrl: 'https://auth.example/register',
      status: 201,
    }),
  });
  assert.equal(registration.clientSecret, 'client-secret');
  assert.equal(registration.registrationAccessToken, 'registration-token');

  await assert.rejects(
    registerDynamicOAuthClient(metadata, 'https://paradox.example/auth/connectors/callback', {
      postJson: async () => ({
        body: {
          client_id: 'broken',
          token_endpoint_auth_method: 'client_secret_post',
        },
        finalUrl: 'https://auth.example/register',
        status: 201,
      }),
    }),
    (error) => error instanceof OAuthRegistrationError
      && error.code === 'OAUTH_CLIENT_REGISTRATION_FAILED',
  );
});

test('fails closed when dynamic registration is not advertised', async () => {
  await assert.rejects(
    registerDynamicOAuthClient(
      { ...metadata, registrationEndpoint: null },
      'https://paradox.example/auth/connectors/callback',
    ),
    (error) => error instanceof OAuthRegistrationError
      && error.code === 'OAUTH_CLIENT_REGISTRATION_UNAVAILABLE'
      && error.retryable === false,
  );
});

test('preserves non-retryable egress policy failures', async () => {
  await assert.rejects(
    registerDynamicOAuthClient(metadata, 'https://paradox.example/auth/connectors/callback', {
      postJson: async () => {
        throw new EgressPolicyError(
          'FORBIDDEN_EGRESS_TARGET',
          'blocked',
        );
      },
    }),
    (error) => error instanceof OAuthRegistrationError
      && error.code === 'FORBIDDEN_EGRESS_TARGET'
      && error.retryable === false,
  );
});
