import assert from 'node:assert/strict';
import test from 'node:test';

import { createProductId } from './ids.ts';

test('createProductId emits an RFC 9562 UUIDv7 with the requested timestamp', () => {
  const timestamp = 1_735_689_600_123;
  const id = createProductId(timestamp);

  assert.match(
    id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.equal(Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16), timestamp);
});

test('createProductId rejects unsupported timestamps', () => {
  assert.throws(() => createProductId(-1), RangeError);
  assert.throws(() => createProductId(Number.MAX_SAFE_INTEGER), RangeError);
});
