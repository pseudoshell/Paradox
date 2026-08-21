import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseSupabaseAdminEnvironment,
  validateVercelAdminEnvironment,
} from './admin-env.ts';

const validEnvironment = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project-ref.supabase.co',
  SUPABASE_SECRET_KEY: 'sb_secret_test-only',
};

test('accepts a modern server-only Supabase secret', () => {
  assert.deepEqual(parseSupabaseAdminEnvironment(validEnvironment), {
    secretKey: 'sb_secret_test-only',
    url: 'https://project-ref.supabase.co',
  });
});

test('rejects missing, public, legacy, and malformed admin configuration', () => {
  const invalidEnvironments = [
    { ...validEnvironment, SUPABASE_SECRET_KEY: undefined },
    { ...validEnvironment, SUPABASE_SECRET_KEY: 'sb_publishable_not-elevated' },
    { ...validEnvironment, SUPABASE_SECRET_KEY: 'legacy-jwt-key' },
    { ...validEnvironment, NEXT_PUBLIC_SUPABASE_URL: 'http://remote.supabase.co' },
    {
      ...validEnvironment,
      NEXT_PUBLIC_SUPABASE_URL: 'https://user:password@remote.supabase.co',
    },
  ];

  for (const environment of invalidEnvironments) {
    assert.throws(() => parseSupabaseAdminEnvironment(environment));
  }
});

test('requires the server secret during Vercel configuration only', () => {
  assert.doesNotThrow(() => validateVercelAdminEnvironment({ VERCEL: undefined }));
  assert.doesNotThrow(() =>
    validateVercelAdminEnvironment({ ...validEnvironment, VERCEL: '1' }),
  );
  assert.throws(
    () => validateVercelAdminEnvironment({ VERCEL: '1' }),
    /Missing required environment variable/,
  );
});
