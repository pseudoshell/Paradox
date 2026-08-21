import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseInstallConnectorRequest,
  parseListConnectorCatalogQuery,
  parseListConnectorInstallationsQuery,
} from './validation.ts';

const idempotencyKey = '01900000-0000-7000-8000-000000009999';

test('Connector service input parser validates installation input', () => {
  const req = parseInstallConnectorRequest({
    catalogId: 'tavily',
    configuration: { locale: 'en-US' },
    idempotencyKey,
    selectedCapabilities: ['search'],
  });

  assert.equal(req.catalogId, 'tavily');
  assert.equal(req.selectedCapabilities.length, 1);
});

test('Connector service input parser keeps secrets out of public configuration metadata', () => {
  for (const configuration of [
    { apiKey: 'secret' },
    { nested: { access_token: 'secret' } },
    { entries: [{ clientSecret: 'secret' }] },
  ]) {
    assert.throws(
      () => parseInstallConnectorRequest({
        catalogId: 'tavily',
        configuration,
        idempotencyKey,
        selectedCapabilities: ['search'],
      }),
      (error) => error?.code === 'INVALID_CONNECTOR_REQUEST',
    );
  }
});

test('Connector service list queries apply pagination defaults', () => {
  const catalogQuery = parseListConnectorCatalogQuery({});
  assert.equal(catalogQuery.limit, 50);

  const installQuery = parseListConnectorInstallationsQuery({});
  assert.equal(installQuery.limit, 50);
});
