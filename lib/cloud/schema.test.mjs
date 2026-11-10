import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getTableConfig } from 'drizzle-orm/pg-core';

import * as schema from './schema.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const drizzleDir = path.resolve(here, '../../drizzle');
const IS_DRIZZLE_TABLE = Symbol.for('drizzle:IsDrizzleTable');

function readModelledTables() {
  return Object.entries(schema)
    .filter(([, value]) => Boolean(value?.[IS_DRIZZLE_TABLE]))
    .map(([exportName, table]) => {
      const config = getTableConfig(table);
      return {
        exportName,
        name: config.name,
        schema: config.schema || 'public',
        enableRLS: config.enableRLS,
        policies: config.policies.length,
      };
    })
    .map((table) => ({ ...table, qualifiedName: `${table.schema}.${table.name}` }));
}

function readMigrationStatements() {
  return readdirSync(drizzleDir)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => ({ file, sql: readFileSync(path.join(drizzleDir, file), 'utf8') }));
}

function readLatestSnapshot() {
  const journal = JSON.parse(readFileSync(path.join(drizzleDir, 'meta', '_journal.json'), 'utf8'));
  const latest = journal.entries.reduce((newest, entry) => (entry.idx > newest.idx ? entry : newest));
  const snapshotPath = path.join(
    drizzleDir,
    'meta',
    `${String(latest.idx).padStart(4, '0')}_snapshot.json`,
  );
  return { tag: latest.tag, snapshot: JSON.parse(readFileSync(snapshotPath, 'utf8')) };
}

/** Tables a migration turns row level security on for, as `schema.table`. */
function enabledTablesIn(sql) {
  const pattern = /ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:(?:"([\w$]+)"|([\w$]+))\.)?(?:"([\w$]+)"|([\w$]+))\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/gi;
  const found = [];
  for (const match of sql.matchAll(pattern)) {
    const schemaName = match[1] ?? match[2] ?? 'public';
    const tableName = match[3] ?? match[4];
    found.push(`${schemaName}.${tableName}`);
  }
  return found;
}

const modelledTables = readModelledTables();

test('discovers every table the cloud schema models', () => {
  assert.ok(modelledTables.length >= 20, `expected the full cloud schema, found ${modelledTables.length}`);

  const names = new Set(modelledTables.map((table) => table.qualifiedName));
  for (const expected of [
    'public.chat_sandboxes',
    'public.chats',
    'public.messages',
    'public.workspaces',
    'private.credentials',
  ]) {
    assert.ok(names.has(expected), `schema no longer models ${expected}`);
  }
});

test('every modelled table enables row level security', () => {
  const missing = modelledTables
    .filter((table) => !table.enableRLS)
    .map((table) => table.qualifiedName);

  assert.deepEqual(
    missing,
    [],
    `tables that must call .enableRLS(): ${missing.join(', ')}. ` +
      'Drizzle emits ALTER TABLE ... DISABLE ROW LEVEL SECURITY for any table it models without it.',
  );
});

test('chat_sandboxes keeps the row level security that migration 0055 turns on', () => {
  const sandboxes = modelledTables.find((table) => table.qualifiedName === 'public.chat_sandboxes');

  assert.ok(sandboxes, 'chat_sandboxes must stay in the schema');
  assert.equal(sandboxes.enableRLS, true, 'chat_sandboxes must model the RLS that its migration enables');

  const migration = readMigrationStatements().find((entry) => enabledTablesIn(entry.sql).includes('public.chat_sandboxes'));
  assert.ok(migration, 'the migration that enables RLS on chat_sandboxes is missing from drizzle/');
});

test('every migration that enables row level security targets a table the schema models', () => {
  const byQualifiedName = new Map(modelledTables.map((table) => [table.qualifiedName, table]));
  const unmodelled = [];

  for (const { file, sql } of readMigrationStatements()) {
    for (const qualifiedName of enabledTablesIn(sql)) {
      const table = byQualifiedName.get(qualifiedName);
      if (!table) {
        unmodelled.push(`${qualifiedName} (${file}) is not modelled in schema.ts`);
      } else if (!table.enableRLS) {
        unmodelled.push(`${qualifiedName} (${file}) is modelled without .enableRLS()`);
      }
    }
  }

  assert.deepEqual(unmodelled, [], unmodelled.join('\n'));
});

test('no migration disables row level security', () => {
  const disabling = readMigrationStatements()
    .filter(({ sql }) => /ALTER\s+TABLE\s+.*DISABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(sql))
    .map((entry) => entry.file);

  assert.deepEqual(disabling, [], `migrations must not disable RLS: ${disabling.join(', ')}`);
});

test(`the latest drizzle snapshot (${readLatestSnapshot().tag}) enables RLS on every table`, () => {
  const { tag, snapshot } = readLatestSnapshot();
  const snapshotTables = Object.entries(snapshot.tables).map(([key, table]) => ({
    key,
    enableRLS: table.isRLSEnabled,
  }));

  const disabled = snapshotTables.filter((table) => !table.enableRLS).map((table) => table.key);
  assert.deepEqual(disabled, [], `${tag} models RLS as disabled for: ${disabled.join(', ')}`);

  const snapshotNames = snapshotTables.map((table) => table.key).sort();
  const modelledNames = modelledTables.map((table) => table.qualifiedName).sort();
  assert.deepEqual(
    snapshotNames,
    modelledNames,
    'schema.ts and the latest snapshot disagree about which tables exist; run `npx drizzle-kit generate`',
  );
});
