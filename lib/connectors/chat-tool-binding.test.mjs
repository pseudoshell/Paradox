import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ConnectorToolBindingError,
  createModelConnectorToolName,
  parseSelectedConnectorIds,
} from './chat-tool-binding.ts';

const ids = Array.from(
  { length: 5 },
  (_, index) => `01900000-0000-7000-8000-0000000098${String(index).padStart(2, '0')}`,
);

test('accepts at most five unique connector installation ids', () => {
  assert.deepEqual(parseSelectedConnectorIds(ids), ids);
  assert.throws(
    () => parseSelectedConnectorIds([...ids, '01900000-0000-7000-8000-000000009899']),
    ConnectorToolBindingError,
  );
  assert.throws(() => parseSelectedConnectorIds([ids[0], ids[0]]), ConnectorToolBindingError);
});

test('creates bounded provider-readable model tool names', () => {
  const name = createModelConnectorToolName(
    'swiggy_instamart',
    0,
    49,
    'orders.cart.add-item.with-a-very-long-remote-name',
  );
  assert.match(name, /^[A-Za-z0-9_-]+$/);
  assert.ok(name.length <= 64);
  assert.ok(name.startsWith('swiggy_instamart_1_50_'));
});
