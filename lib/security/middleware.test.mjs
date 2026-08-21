import assert from 'node:assert/strict';
import test from 'node:test';

import { validateSameOrigin } from './same-origin.ts';

test('validateSameOrigin permits GET requests regardless of origin header', () => {
  const reqAdapter = {
    headers: {
      get: (k) => {
        const map = { host: 'localhost:3000', origin: 'https://malicious.com' };
        return map[k.toLowerCase()] || null;
      },
    },
    method: 'GET',
  };

  assert.equal(validateSameOrigin(reqAdapter), true);
});

test('validateSameOrigin rejects cross-origin POST requests', () => {
  const reqAdapter = {
    headers: {
      get: (k) => {
        const map = { host: 'localhost:3000', origin: 'https://malicious.com' };
        return map[k.toLowerCase()] || null;
      },
    },
    method: 'POST',
  };

  assert.equal(validateSameOrigin(reqAdapter), false);
});

test('validateSameOrigin accepts matching origin POST requests', () => {
  const reqAdapter = {
    headers: {
      get: (k) => {
        const map = { host: 'localhost:3000', origin: 'http://localhost:3000' };
        return map[k.toLowerCase()] || null;
      },
    },
    method: 'POST',
  };

  assert.equal(validateSameOrigin(reqAdapter), true);
});
