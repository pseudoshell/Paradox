import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parsePublicSupabaseEnvironment,
  validateVercelCloudEnvironment,
} from './env.ts';

const validEnvironment = {
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test-only',
  NEXT_PUBLIC_SUPABASE_URL: 'https://project-ref.supabase.co',
};

test('accepts a browser-safe Supabase environment', () => {
  assert.deepEqual(parsePublicSupabaseEnvironment(validEnvironment), {
    publishableKey: 'sb_publishable_test-only',
    url: 'https://project-ref.supabase.co',
  });
});

test('rejects missing or elevated public credentials', () => {
  assert.throws(
    () =>
      parsePublicSupabaseEnvironment({
        ...validEnvironment,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_not-browser-safe',
      }),
    /sb_publishable_/,
  );
  assert.throws(
    () =>
      parsePublicSupabaseEnvironment({
        ...validEnvironment,
        NEXT_PUBLIC_SUPABASE_URL: undefined,
      }),
    /Missing required environment variable/,
  );
});

test('rejects unsafe Supabase URLs', () => {
  assert.throws(
    () =>
      parsePublicSupabaseEnvironment({
        ...validEnvironment,
        NEXT_PUBLIC_SUPABASE_URL: 'http://project-ref.supabase.co',
      }),
    /HTTPS/,
  );
  assert.throws(
    () =>
      parsePublicSupabaseEnvironment({
        ...validEnvironment,
        NEXT_PUBLIC_SUPABASE_URL: 'https://user:password@project-ref.supabase.co',
      }),
    /credentials or parameters/,
  );
});

test('requires the cloud boundary during Vercel configuration only', () => {
  assert.doesNotThrow(() => validateVercelCloudEnvironment({ VERCEL: undefined }));
  assert.doesNotThrow(() =>
    validateVercelCloudEnvironment({ ...validEnvironment, VERCEL: '1' }),
  );
  assert.throws(
    () => validateVercelCloudEnvironment({ VERCEL: '1' }),
    /Missing required environment variable/,
  );
});
