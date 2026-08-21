import assert from 'node:assert/strict';
import test from 'node:test';
import {
  encodeLibraryCursor,
  parseCreateLibraryEntryRequest,
  parseLibrarySearchParams,
} from './validation.ts';

const fileId = '01900000-0000-7000-8000-000000007001';
const artifactId = '01900000-0000-7000-8000-000000007002';
const idempotencyKey = '01900000-0000-7000-8000-000000007003';

test('accepts an exclusive file reference', () => {
  const request = parseCreateLibraryEntryRequest({
    fileId,
    idempotencyKey,
    metadata: { category: 'reference' },
    sourceType: 'file',
  });
  assert.equal(request.fileId, fileId);
  assert.equal(request.artifactId, null);
  assert.equal(request.displayName, null);
});

test('rejects mismatched or multiple references', () => {
  assert.throws(() => parseCreateLibraryEntryRequest({
    artifactId, fileId, idempotencyKey, sourceType: 'file',
  }));
  assert.throws(() => parseCreateLibraryEntryRequest({
    artifactId, idempotencyKey, sourceType: 'file',
  }));
});

test('rejects oversized metadata', () => {
  assert.throws(() => parseCreateLibraryEntryRequest({
    fileId,
    idempotencyKey,
    metadata: { value: 'x'.repeat(33 * 1024) },
    sourceType: 'file',
  }));
});

test('round-trips an opaque list cursor', () => {
  const cursor = {
    id: fileId,
    updatedAt: '2026-08-04T10:00:00.000Z',
  };
  const search = new URLSearchParams({
    cursor: encodeLibraryCursor(cursor),
    limit: '25',
    sourceType: 'artifact',
  });
  assert.deepEqual(parseLibrarySearchParams(search), {
    cursor,
    limit: 25,
    sourceType: 'artifact',
  });
});

test('rejects malformed pagination input', () => {
  assert.throws(() => parseLibrarySearchParams(
    new URLSearchParams({ cursor: 'not-json' }),
  ));
  assert.throws(() => parseLibrarySearchParams(
    new URLSearchParams({ limit: '101' }),
  ));
});
