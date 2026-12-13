import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CREDENTIAL_PURPOSES, USER_MANAGED_CREDENTIAL_PURPOSES } from './crypto.ts';

const drizzleDir = path.resolve('drizzle');

function migrationSql() {
  return fs.readdirSync(drizzleDir)
    .filter((file) => file.endsWith('.sql'))
    .map((file) => fs.readFileSync(path.join(drizzleDir, file), 'utf8'))
    .join('\n');
}

test('Credential purposes: the computer key is one a user may save', () => {
  assert.ok(CREDENTIAL_PURPOSES.includes('computer-provider-key'));
  assert.ok(USER_MANAGED_CREDENTIAL_PURPOSES.includes('computer-provider-key'));
});

test('Credential purposes: the vault can list the purposes the store accepts', () => {
  // vault_list_credentials keeps its own allow-list inside the function, so a
  // purpose that only exists in the table's check constraint is saved and then
  // never found. Every user-managed purpose must appear in a migration that
  // touches this function, not just in the constraint.
  const sql = migrationSql();
  assert.ok(
    sql.includes('vault_list_credentials'),
    'a migration must reconcile the vault listing function with the stored purposes',
  );
  for (const purpose of USER_MANAGED_CREDENTIAL_PURPOSES) {
    assert.ok(
      sql.includes(purpose),
      `${purpose} must be reachable through the vault listing function`,
    );
  }
});
