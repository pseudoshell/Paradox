import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PlatformCredentialError,
  PlatformCredentialStore,
} from './provider-contract.ts';
import {
  MODEL_CREDENTIAL_ID_HEADER,
  MODEL_CREDENTIAL_SOURCE_HEADER,
  parseProviderCredentialSelection,
  ProviderCredentialSelectionError,
  readModelCredentialSelectionHeaders,
} from './provider-selection.ts';

const byokCredentialId = '01900000-0000-7000-8000-000000000001';

test('resolves model and search platform credentials without transforming them', () => {
  const store = new PlatformCredentialStore({
    PARADOX_PLATFORM_GOOGLE_API_KEY: 'google-secret',
    PARADOX_PLATFORM_TAVILY_API_KEY: 'tavily-secret',
  });

  assert.equal(store.resolveModelProvider('google'), 'google-secret');
  assert.equal(store.resolveSearchProvider('tavily'), 'tavily-secret');
});

test('reports only provider availability and never secret material', () => {
  const secret = 'never-expose-this-value';
  const availability = new PlatformCredentialStore({
    PARADOX_PLATFORM_MISTRAL_API_KEY: secret,
  }).availability();

  assert.equal(availability.model.mistral, true);
  assert.equal(availability.model.google, false);
  assert.equal(availability.search.exa, false);
  assert.equal(JSON.stringify(availability).includes(secret), false);
});

test('fails closed for missing, padded, empty, and oversized credentials', () => {
  const invalidValues = [
    undefined,
    '',
    ' padded-secret',
    'padded-secret ',
    'x'.repeat(65_537),
  ];

  for (const value of invalidValues) {
    const store = new PlatformCredentialStore({
      PARADOX_PLATFORM_GOOGLE_API_KEY: value,
    });
    assert.throws(
      () => store.resolveModelProvider('google'),
      PlatformCredentialError,
    );
  }
});

test('accepts only explicit platform or valid BYOK selections', () => {
  assert.deepEqual(parseProviderCredentialSelection({ source: 'platform' }), {
    source: 'platform',
  });
  assert.deepEqual(
    parseProviderCredentialSelection({
      credentialId: byokCredentialId,
      source: 'byok',
    }),
    {
      credentialId: byokCredentialId,
      source: 'byok',
    },
  );

  const invalidSelections = [
    undefined,
    {},
    { source: 'auto' },
    { source: 'byok' },
    { credentialId: 'not-a-uuid', source: 'byok' },
    { credentialId: byokCredentialId, source: 'platform' },
  ];
  for (const selection of invalidSelections) {
    assert.throws(
      () => parseProviderCredentialSelection(selection),
      ProviderCredentialSelectionError,
    );
  }
});

test('reads only explicit credential selections from request headers', () => {
  assert.throws(
    () => readModelCredentialSelectionHeaders(new Headers()),
    ProviderCredentialSelectionError,
  );
  assert.deepEqual(
    readModelCredentialSelectionHeaders(
      new Headers({ [MODEL_CREDENTIAL_SOURCE_HEADER]: 'platform' }),
    ),
    { source: 'platform' },
  );
  assert.deepEqual(
    readModelCredentialSelectionHeaders(
      new Headers({
        [MODEL_CREDENTIAL_ID_HEADER]: byokCredentialId,
        [MODEL_CREDENTIAL_SOURCE_HEADER]: 'byok',
      }),
    ),
    { credentialId: byokCredentialId, source: 'byok' },
  );

  const invalidHeaders = [
    new Headers({ [MODEL_CREDENTIAL_SOURCE_HEADER]: 'byok' }),
    new Headers({ [MODEL_CREDENTIAL_ID_HEADER]: byokCredentialId }),
    new Headers({
      [MODEL_CREDENTIAL_ID_HEADER]: byokCredentialId,
      [MODEL_CREDENTIAL_SOURCE_HEADER]: 'platform',
    }),
  ];
  for (const headers of invalidHeaders) {
    assert.throws(
      () => readModelCredentialSelectionHeaders(headers),
      ProviderCredentialSelectionError,
    );
  }
});

test('OpenRouter is a first-class model credential provider', () => {
  const store = new PlatformCredentialStore({
    PARADOX_PLATFORM_OPENROUTER_API_KEY: 'openrouter-secret',
  });

  assert.equal(store.resolveModelProvider('openrouter'), 'openrouter-secret');
  assert.equal(store.availability().model.openrouter, true);
  assert.equal(store.availability().model.inception, false);
});
