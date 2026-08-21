import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertTriggerSecretKey,
  TriggerConfigurationError,
} from './config.ts';

test('accepts bounded Trigger.dev server credentials', () => {
  assert.doesNotThrow(() => assertTriggerSecretKey('tr_dev_example-key_123'));
  assert.doesNotThrow(() => assertTriggerSecretKey('tr_prod_example-key_123'));
});

test('rejects missing, malformed, padded, and browser-style credentials', () => {
  for (const value of [
    undefined,
    '',
    'tr_dev_key ',
    'NEXT_PUBLIC_tr_dev_key',
    'sb_secret_key',
  ]) {
    assert.throws(() => assertTriggerSecretKey(value), TriggerConfigurationError);
  }
});
