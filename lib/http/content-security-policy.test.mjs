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
    assert.match(policy, /frame-ancestors 'self'/);
    assert.match(policy, /worker-src 'self' blob:/);
  }
});

// Nonce-based script policy: the nonce path removes unsafe-inline entirely.

test('a nonce replaces unsafe-inline and adds strict-dynamic in production', () => {
  const policy = buildContentSecurityPolicy({
    environment: 'production',
    supabaseUrl: SUPABASE_URL,
    nonce: 'abc123',
  });
  assert.match(policy, /script-src 'self' 'nonce-abc123' 'strict-dynamic';/);
  assert.doesNotMatch(policy, /script-src[^;]*'unsafe-inline'/);
  assert.doesNotMatch(policy, /script-src[^;]*'unsafe-eval'/);
});

test('a nonce in development still permits unsafe-eval for React Refresh', () => {
  const policy = buildContentSecurityPolicy({
    environment: 'development',
    supabaseUrl: SUPABASE_URL,
    nonce: 'abc123',
  });
  assert.match(policy, /script-src 'self' 'nonce-abc123' 'strict-dynamic' 'unsafe-eval';/);
  assert.doesNotMatch(policy, /script-src[^;]*'unsafe-inline'/);
});

test('style attributes stay permitted under the nonce policy', () => {
  const policy = buildContentSecurityPolicy({
    environment: 'production',
    supabaseUrl: SUPABASE_URL,
    nonce: 'abc123',
  });
  assert.match(policy, /style-src 'self' 'unsafe-inline' https:\/\/api\.fontshare\.com/);
});

test('the nonce policy keeps the hardening directives and emits no empty directive', () => {
  const policy = buildContentSecurityPolicy({
    environment: 'production',
    supabaseUrl: SUPABASE_URL,
    nonce: 'abc123',
  });
  assert.match(policy, /object-src 'none'/);
  assert.match(policy, /base-uri 'self'/);
  assert.match(policy, /frame-ancestors 'self'/);
  assert.doesNotMatch(policy, /;;/);
});
