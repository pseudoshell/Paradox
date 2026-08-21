import assert from 'node:assert/strict';
import test from 'node:test';

import {
  passwordUpdateSchema,
  recoveryRequestSchema,
  signInSchema,
  signUpSchema,
} from './form-validation.ts';

test('normalizes valid email credentials', () => {
  assert.deepEqual(
    signInSchema.parse({
      email: '  Author@Example.COM ',
      password: 'not-normalized',
    }),
    {
      email: 'author@example.com',
      password: 'not-normalized',
    },
  );
});

test('rejects malformed email and unsafe password bounds', () => {
  assert.equal(
    recoveryRequestSchema.safeParse({ email: 'not-an-email' }).success,
    false,
  );
  assert.equal(
    signUpSchema.safeParse({
      email: 'author@example.com',
      password: 'short',
      passwordConfirmation: 'short',
    }).success,
    false,
  );
  assert.equal(
    passwordUpdateSchema.safeParse({
      password: 'a'.repeat(129),
      passwordConfirmation: 'a'.repeat(129),
    }).success,
    false,
  );
});

test('requires matching password confirmation', () => {
  assert.equal(
    signUpSchema.safeParse({
      email: 'author@example.com',
      password: 'long-enough-password',
      passwordConfirmation: 'different-password',
    }).success,
    false,
  );
});
