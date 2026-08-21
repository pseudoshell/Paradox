import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildContentSecurityPolicy } from './content-security-policy.ts';

const SUPABASE_URL = 'https://jvdauodyhooqffvcdwna.supabase.co';

test('production policy drops unsafe-eval from script-src', () => {
  const policy = buildContentSecurityPolicy({ environment: 'production', supabaseUrl: SUPABASE_URL });
  assert.match(policy, /script-src 'self' 'unsafe-inline';/);
  assert.doesNotMatch(policy, /unsafe-eval/);
});

test('development policy retains unsafe-eval for dev tooling', () => {
  const policy = buildContentSecurityPolicy({ environment: 'development', supabaseUrl: SUPABASE_URL });
  assert.match(policy, /script-src 'self' 'unsafe-inline' 'unsafe-eval'/);
});

test('production connect-src is limited to self and the Supabase origin', () => {
  const policy = buildContentSecurityPolicy({ environment: 'production', supabaseUrl: SUPABASE_URL });
  assert.match(
    policy,
    /connect-src 'self' https:\/\/jvdauodyhooqffvcdwna\.supabase\.co wss:\/\/jvdauodyhooqffvcdwna\.supabase\.co;/,
  );
  assert.doesNotMatch(policy, /connect-src 'self' https:;/);
});

test('non-https or malformed Supabase URLs contribute no extra connect origins', () => {
  for (const supabaseUrl of ['http://localhost:54321', 'not-a-url']) {
    const policy = buildContentSecurityPolicy({ environment: 'production', supabaseUrl });
    assert.match(policy, /connect-src 'self';/);
  }
});

test('policy always includes baseline hardening directives', () => {
  for (const environment of ['production', 'development']) {
    const policy = buildContentSecurityPolicy({ environment, supabaseUrl: SUPABASE_URL });
    assert.match(policy, /object-src 'none'/);
    assert.match(policy, /base-uri 'self'/);
    assert.match(policy, /frame-ancestors 'none'/);
    assert.match(policy, /worker-src 'self' blob:/);
  }
});
