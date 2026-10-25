import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import * as schema from '../lib/cloud/schema.ts';

const metaDir = path.resolve('drizzle/meta');
const journalPath = path.join(metaDir, '_journal.json');

test('Drizzle migration bookkeeping: journal entries and snapshot files maintain 1:1 parity', () => {
  assert.ok(fs.existsSync(journalPath), '_journal.json must exist in drizzle/meta/');

  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  const snapshotFiles = fs
    .readdirSync(metaDir)
    .filter((f) => f.endsWith('_snapshot.json'))
    .sort();

  assert.equal(
    snapshotFiles.length,
    journal.entries.length,
    `Snapshot file count (${snapshotFiles.length}) must equal journal entry count (${journal.entries.length})`,
  );

  journal.entries.forEach((entry) => {
    const prefix = String(entry.idx).padStart(4, '0');
    const expectedFilename = `${prefix}_snapshot.json`;
    assert.ok(
      fs.existsSync(path.join(metaDir, expectedFilename)),
      `Snapshot file ${expectedFilename} missing for journal entry ${entry.idx} (${entry.tag})`,
    );
  });
});

test('Drizzle snapshot chain integrity: snapshots form an unbroken, uncollided singly-linked chain', () => {
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  const snapshotFiles = fs
    .readdirSync(metaDir)
    .filter((f) => f.endsWith('_snapshot.json'))
    .sort();

  let previousId = null;
  const seenIds = new Set();

  snapshotFiles.forEach((file, index) => {
    const raw = JSON.parse(fs.readFileSync(path.join(metaDir, file), 'utf8'));
    assert.equal(raw.version, '7', `${file} must be version "7"`);
    assert.equal(raw.dialect, 'postgresql', `${file} must be dialect "postgresql"`);
    assert.ok(typeof raw.id === 'string' && raw.id.length > 0, `${file} must have a non-empty id`);
    assert.ok(!seenIds.has(raw.id), `${file} id ${raw.id} is duplicated (collision)`);
    seenIds.add(raw.id);

    if (index === 0) {
      assert.equal(raw.prevId, '00000000-0000-0000-0000-000000000000', 'First snapshot prevId must be root uuid');
    } else {
      assert.equal(
        raw.prevId,
        previousId,
        `${file} prevId (${raw.prevId}) must match previous snapshot id (${previousId})`,
      );
    }

    previousId = raw.id;
  });
});

test('Drizzle schema parity: latest snapshot matches lib/cloud/schema.ts with zero drift', async () => {
  const snapshotFiles = fs
    .readdirSync(metaDir)
    .filter((f) => f.endsWith('_snapshot.json'))
    .sort();

  const latestSnapshotFile = snapshotFiles[snapshotFiles.length - 1];
  const latestSnapshot = JSON.parse(fs.readFileSync(path.join(metaDir, latestSnapshotFile), 'utf8'));

  const currentSchemaSnapshot = generateDrizzleJson(schema, latestSnapshot.id, undefined, 'snake_case');
  const driftStatements = await generateMigration(latestSnapshot, currentSchemaSnapshot);

  assert.deepEqual(
    driftStatements,
    [],
    `Latest snapshot (${latestSnapshotFile}) has drifted from lib/cloud/schema.ts. Generated diff: ${JSON.stringify(driftStatements)}`,
  );
});
