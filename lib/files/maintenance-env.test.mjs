import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseFileMaintenanceSecret,
  validateVercelFileMaintenanceEnvironment,
} from './maintenance-env.ts';

test('accepts only bounded base64url maintenance secrets', () => {
  assert.equal(parseFileMaintenanceSecret('a'.repeat(32)), 'a'.repeat(32));
  assert.equal(parseFileMaintenanceSecret('A1_-'.repeat(8)), 'A1_-'.repeat(8));
  assert.equal(parseFileMaintenanceSecret('short'), null);
  assert.equal(parseFileMaintenanceSecret(`${'a'.repeat(31)}!`), null);
  assert.equal(parseFileMaintenanceSecret('a'.repeat(129)), null);
});

test('requires maintenance authorization during Vercel configuration only', () => {
  const originalVercel = process.env.VERCEL;
  const originalSecret = process.env.CRON_SECRET;
  try {
    delete process.env.VERCEL;
    delete process.env.CRON_SECRET;
    assert.doesNotThrow(validateVercelFileMaintenanceEnvironment);

    process.env.VERCEL = '1';
    assert.throws(validateVercelFileMaintenanceEnvironment);
    process.env.CRON_SECRET = 'a'.repeat(32);
    assert.doesNotThrow(validateVercelFileMaintenanceEnvironment);
  } finally {
    if (originalVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = originalVercel;
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  }
});
