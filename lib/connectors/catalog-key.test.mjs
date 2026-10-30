import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveCatalogKey } from './catalog-key.ts';

test('prefers the catalog slug over the installation id', () => {
  assert.equal(
    resolveCatalogKey({ catalogId: 'linear', id: '3f1a6c2e-0000-4000-8000-000000000000' }),
    'linear',
  );
});

test('falls back to the id for integrations with no catalog slug', () => {
  assert.equal(resolveCatalogKey({ id: 'legacy-local-server' }), 'legacy-local-server');
});

test('keeps the custom prefix so user-defined servers never match a brand', () => {
  assert.equal(
    resolveCatalogKey({ catalogId: 'custom_3f1a6c2e0000400080', id: '3f1a6c2e-0000-4000-8000-000000000000' }),
    'custom_3f1a6c2e0000400080',
  );
});
