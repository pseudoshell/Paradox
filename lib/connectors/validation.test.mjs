import assert from 'node:assert/strict';
import test from 'node:test';

import { computeCanonicalSha256 } from '../cloud/canonical-hash.ts';
import {
  ConnectorValidationError,
  parseConnectorInstallationId,
  parseInstallConnectorRequest,
  parseListConnectorCatalogQuery,
  parseListConnectorInstallationsQuery,
  parseRegisterCustomConnectorRequest,
} from './validation.ts';

const installationId = '01900000-0000-7000-8000-000000009001';
const credentialId = '01900000-0000-7000-8000-000000009002';
const idempotencyKey = '01900000-0000-7000-8000-000000009003';

test('normalizes connector install input deterministically', () => {
  assert.deepEqual(
    parseInstallConnectorRequest({
      catalogId: 'github',
      configuration: { repositoryAccess: 'selected' },
      credentialId,
      idempotencyKey,
      selectedCapabilities: ['repos.write', 'repos.read'],
    }),
    {
      catalogId: 'github',
      configuration: { repositoryAccess: 'selected' },
      credentialId,
      idempotencyKey,
      selectedCapabilities: ['repos.read', 'repos.write'],
    },
  );
});

test('rejects duplicate, malformed, and excessive connector input', () => {
  assert.throws(
    () => parseInstallConnectorRequest({
      catalogId: 'github',
      idempotencyKey,
      selectedCapabilities: ['repos.read', 'repos.read'],
    }),
    ConnectorValidationError,
  );
  assert.throws(
    () => parseInstallConnectorRequest({
      catalogId: 'GitHub',
      idempotencyKey,
      selectedCapabilities: ['repos/read'],
    }),
    ConnectorValidationError,
  );
  assert.throws(
    () => parseInstallConnectorRequest({
      catalogId: 'github',
      configuration: { value: 'x'.repeat(17 * 1024) },
      idempotencyKey,
    }),
    ConnectorValidationError,
  );
  assert.throws(
    () => parseInstallConnectorRequest({
      catalogId: 'github',
      configuration: { value: 1n },
      idempotencyKey,
    }),
    ConnectorValidationError,
  );
});

test('applies bounded deterministic connector list defaults', () => {
  assert.deepEqual(parseListConnectorCatalogQuery({}), {
    afterId: null,
    limit: 50,
  });
  assert.deepEqual(parseListConnectorInstallationsQuery({}), {
    cursor: null,
    limit: 50,
  });
  assert.throws(
    () => parseListConnectorInstallationsQuery({ limit: 101 }),
    ConnectorValidationError,
  );
});

test('validates catalog cursors and installation identifiers', () => {
  assert.deepEqual(parseListConnectorCatalogQuery({ afterId: 'google_drive', limit: 10 }), {
    afterId: 'google_drive',
    limit: 10,
  });
  assert.equal(parseConnectorInstallationId(installationId), installationId);
  assert.throws(
    () => parseConnectorInstallationId('not-an-id'),
    ConnectorValidationError,
  );
});

test('connector install fingerprints bind credentials, permissions, and config', async () => {
  const request = parseInstallConnectorRequest({
    catalogId: 'github',
    configuration: { repositoryAccess: 'selected' },
    credentialId,
    idempotencyKey,
    selectedCapabilities: ['repos.read'],
  });
  const originalHash = await computeCanonicalSha256(request);
  assert.equal(originalHash.length, 64);
  assert.notEqual(
    originalHash,
    await computeCanonicalSha256({ ...request, credentialId: null }),
  );
  assert.notEqual(
    originalHash,
    await computeCanonicalSha256({ ...request, selectedCapabilities: [] }),
  );
  assert.notEqual(
    originalHash,
    await computeCanonicalSha256({ ...request, configuration: {} }),
  );
});

test('normalizes explicit custom connector authentication input', () => {
  assert.deepEqual(parseRegisterCustomConnectorRequest({
    apiKey: 'secret',
    authType: 'api-key',
    description: '',
    displayName: '  Internal Search  ',
    endpointUrl: 'https://mcp.example.com/mcp',
    idempotencyKey,
    scopes: [],
  }), {
    apiKey: 'secret',
    authType: 'api-key',
    description: 'Custom MCP connector.',
    displayName: 'Internal Search',
    endpointUrl: 'https://mcp.example.com/mcp',
    idempotencyKey,
    scopes: [],
  });
});

test('rejects mismatched custom connector secrets and scopes', () => {
  assert.throws(() => parseRegisterCustomConnectorRequest({
    authType: 'api-key',
    displayName: 'Missing key',
    endpointUrl: 'https://mcp.example.com/mcp',
    idempotencyKey,
  }), ConnectorValidationError);
  assert.throws(() => parseRegisterCustomConnectorRequest({
    apiKey: 'must-not-be-accepted',
    authType: 'none',
    displayName: 'Public',
    endpointUrl: 'https://mcp.example.com/mcp',
    idempotencyKey,
  }), ConnectorValidationError);
  assert.throws(() => parseRegisterCustomConnectorRequest({
    authType: 'none',
    displayName: 'Public',
    endpointUrl: 'https://mcp.example.com/mcp',
    idempotencyKey,
    scopes: ['read'],
  }), ConnectorValidationError);
});
