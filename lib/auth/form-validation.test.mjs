import assert from 'node:assert/strict';
import test from 'node:test';

import {
  passwordChangeSchema,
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

test('accepts a password change that is long enough, matches and differs', () => {
  assert.equal(
    passwordChangeSchema.safeParse({
      currentPassword: 'current-secret',
      newPassword: 'a-new-secret',
      newPasswordConfirmation: 'a-new-secret',
    }).success,
    true,
  );
});

test('rejects a password change that does not confirm or repeats the current one', () => {
  const mismatch = passwordChangeSchema.safeParse({
    currentPassword: 'current-secret',
    newPassword: 'a-new-secret',
    newPasswordConfirmation: 'different-secret',
  });
  assert.equal(mismatch.success, false);
  assert.equal(mismatch.error.issues[0].path[0], 'newPasswordConfirmation');

  const reused = passwordChangeSchema.safeParse({
    currentPassword: 'same-secret-1',
    newPassword: 'same-secret-1',
    newPasswordConfirmation: 'same-secret-1',
  });
  assert.equal(reused.success, false);
  assert.equal(reused.error.issues[0].path[0], 'newPassword');

  assert.equal(
    passwordChangeSchema.safeParse({
      currentPassword: '',
      newPassword: 'short',
      newPasswordConfirmation: 'short',
    }).success,
    false,
  );
});
