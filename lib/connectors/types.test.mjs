import assert from 'node:assert/strict';
import test from 'node:test';

import { validateConnectorCatalogItem } from './types.ts';

const connectorId = 'tavily-search';

test('validateConnectorCatalogItem validates valid catalog items', () => {
  const item = validateConnectorCatalogItem({
    allowedCapabilities: ['tavily_search', 'tavily_extract'],
    authType: 'api-key',
    category: 'search',
    configVersion: 1,
    defaultEndpointUrl: 'https://api.tavily.com',
    defaultScopes: ['read'],
    description: 'Tavily Search MCP',
    displayName: 'Tavily Search',
    enabled: true,
    id: connectorId,
  });

  assert.equal(item.id, connectorId);
  assert.equal(item.displayName, 'Tavily Search');
  assert.equal(item.authType, 'api-key');
  assert.equal(item.allowedCapabilities.length, 2);
});

test('validateConnectorCatalogItem throws INVALID_CONNECTOR_CATALOG_ITEM on missing required fields', () => {
  assert.throws(
    () => validateConnectorCatalogItem({ category: 'Incomplete' }),
    /INVALID_CONNECTOR_CATALOG_ITEM/,
  );
});
