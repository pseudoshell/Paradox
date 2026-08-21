import assert from 'node:assert/strict';
import test from 'node:test';

import {
  evaluateCompositeHealthStatus,
  probeDatabaseReadiness,
  probeTriggerReadiness,
} from './health-check.ts';

test('probeTriggerReadiness detects absence or presence of TRIGGER_SECRET_KEY safely', () => {
  const original = process.env.TRIGGER_SECRET_KEY;
  try {
    delete process.env.TRIGGER_SECRET_KEY;
    const result = probeTriggerReadiness();
    assert.equal(result.configured, false);
    assert.equal(result.reachable, false);

    process.env.TRIGGER_SECRET_KEY = 'tr_prod_secret_12345678901234567890';
    const active = probeTriggerReadiness();
    assert.equal(active.configured, true);
    assert.equal(active.reachable, true);
  } finally {
    if (original !== undefined) {
      process.env.TRIGGER_SECRET_KEY = original;
    } else {
      delete process.env.TRIGGER_SECRET_KEY;
    }
  }
});

test('probeDatabaseReadiness succeeds when database client query returns without error', async () => {
  const mockClient = {
    from: () => ({
      select: () => ({
        limit: () => ({
          abortSignal: () => Promise.resolve({ error: null }),
        }),
      }),
    }),
  };

  const result = await probeDatabaseReadiness({
    client: mockClient,
    now: () => 100,
    timeoutMs: 1000,
  });

  assert.equal(result.reachable, true);
  assert.equal(result.latencyMs, 0);
});

test('probeDatabaseReadiness fails safely when database query throws or returns error', async () => {
  const mockErrorClient = {
    from: () => ({
      select: () => ({
        limit: () => ({
          abortSignal: () => Promise.reject(new Error('Connection terminated')),
        }),
      }),
    }),
  };

  const result = await probeDatabaseReadiness({
    client: mockErrorClient,
    now: () => 100,
    timeoutMs: 1000,
  });

  assert.equal(result.reachable, false);
  assert.equal(result.latencyMs, 0);
});

test('evaluateCompositeHealthStatus accurately maps service states to overall status', () => {
  const healthyDb = { latencyMs: 10, reachable: true };
  const unhealthyDb = { latencyMs: 10, reachable: false };
  const healthyAuth = { latencyMs: 20, reachable: true };
  const unhealthyAuth = { latencyMs: 20, reachable: false };
  const healthyTrigger = { configured: true, latencyMs: 5, reachable: true };
  const degradedTrigger = { configured: true, latencyMs: 5, reachable: false };

  // All healthy
  assert.equal(evaluateCompositeHealthStatus(healthyDb, healthyAuth, healthyTrigger), 'ok');

  // Database down -> unavailable
  assert.equal(evaluateCompositeHealthStatus(unhealthyDb, healthyAuth, healthyTrigger), 'unavailable');

  // Secondary service down -> degraded
  assert.equal(evaluateCompositeHealthStatus(healthyDb, unhealthyAuth, healthyTrigger), 'degraded');
  assert.equal(evaluateCompositeHealthStatus(healthyDb, healthyAuth, degradedTrigger), 'degraded');
});
