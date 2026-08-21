import assert from 'node:assert/strict';
import test from 'node:test';

import { isSameOriginRequest } from '../../../lib/auth/http.ts';

test('Credentials API same-origin check rejects mismatched origin headers', () => {
  assert.equal(
    isSameOriginRequest(
      'http://localhost:3000/api/credentials',
      'http://malicious.site',
    ),
    false,
  );
});
