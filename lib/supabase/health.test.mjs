import assert from 'node:assert/strict';
import test from 'node:test';

import { probeSupabaseConnectivity } from './health.ts';

const environment = {
  publishableKey: 'sb_publishable_test-only',
  url: 'https://project-ref.supabase.co',
};

test('probes Supabase Auth with only the publishable API key', async () => {
  const requests = [];
  const result = await probeSupabaseConnectivity(environment, {
    fetchImplementation: async (input, init) => {
      requests.push({ init, input });
      return new Response('ok');
    },
    now: (() => {
      const values = [10, 24];
      return () => values.shift();
    })(),
  });

  assert.deepEqual(result, { latencyMs: 14, reachable: true });
  assert.equal(requests[0].input, 'https://project-ref.supabase.co/auth/v1/health');
  assert.deepEqual(requests[0].init.headers, {
    apikey: 'sb_publishable_test-only',
  });
  assert.equal(requests[0].init.cache, 'no-store');
});

test('returns an unavailable result without exposing transport errors', async () => {
  const result = await probeSupabaseConnectivity(environment, {
    fetchImplementation: async () => {
      throw new Error('sensitive upstream detail');
    },
    now: () => 10,
  });

  assert.deepEqual(result, { latencyMs: 0, reachable: false });
});
