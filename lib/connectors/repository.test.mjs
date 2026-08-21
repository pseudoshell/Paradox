import assert from 'node:assert/strict';
import test from 'node:test';

import { ConnectorRepositoryError } from './repository.ts';

test('ConnectorRepositoryError formats error attributes accurately', () => {
  const err = new ConnectorRepositoryError(
    'CONNECTOR_NOT_FOUND',
    'The connector was not found.',
    false,
  );
  assert.equal(err.name, 'ConnectorRepositoryError');
  assert.equal(err.code, 'CONNECTOR_NOT_FOUND');
  assert.equal(err.message, 'The connector was not found.');
  assert.equal(err.retryable, false);
});
