import assert from 'node:assert/strict';
import test from 'node:test';

import { createProductId, isProductId } from './ids.ts';

test('createProductId emits an RFC 9562 UUIDv7 with the requested timestamp', () => {
  const timestamp = 1_735_689_600_123;
  const id = createProductId(timestamp);

  assert.match(
    id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.equal(Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16), timestamp);
  assert.equal(isProductId(id), true);
});

test('createProductId rejects unsupported timestamps', () => {
  assert.throws(() => createProductId(-1), RangeError);
  assert.throws(() => createProductId(Number.MAX_SAFE_INTEGER), RangeError);
});

test('isProductId correctly identifies UUIDv7 versus UUIDv4 or invalid strings', () => {
  assert.equal(isProductId('01900000-0000-7000-8000-000000002001'), true);
  assert.equal(isProductId('01a09218-d433-7887-a617-d5e2edef0fd0'), true);
  // UUIDv4 (version 4 instead of 7)
  assert.equal(isProductId('c9bf9e57-1685-4c89-bafb-ff5af830be8a'), false);
  assert.equal(isProductId('not-a-uuid'), false);
  assert.equal(isProductId(null), false);
  assert.equal(isProductId(123), false);
});
