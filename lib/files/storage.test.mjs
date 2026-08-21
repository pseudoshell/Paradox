import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertCleanupTarget,
  assertStoredFileMatches,
  assertDownloadTarget,
  assertUploadTarget,
  assertValidationTarget,
  FileStorageError,
  FileStorageValidationError,
  FileDownloadError,
  PRIVATE_FILE_BUCKET,
  resolveDownloadPolicy,
  sanitizeDownloadFilename,
  SIGNED_DOWNLOAD_TTL_SECONDS,
  SIGNED_UPLOAD_TTL_SECONDS,
} from './storage.ts';

const file = {
  chatId: null,
  checksumSha256: null,
  createdAt: '2026-08-04T00:00:00.000Z',
  declaredByteSize: 42,
  deletedAt: null,
  expiresAt: '2026-08-05T00:00:00.000Z',
  id: '01900000-0000-7000-8000-000000009001',
  messageId: null,
  metadata: {},
  mimeType: 'application/pdf',
  originalFilename: 'document.pdf',
  purpose: 'library-document',
  readyAt: null,
  status: 'uploading',
  storageBucket: PRIVATE_FILE_BUCKET,
  storageObjectKey:
    '01900000-0000-7000-8000-000000009002/01900000-0000-7000-8000-000000009001',
  updatedAt: '2026-08-04T00:00:00.000Z',
  uploadedByActorId: '01900000-0000-7000-8000-000000009003',
  verifiedByteSize: null,
  workspaceId: '01900000-0000-7000-8000-000000009002',
};

const readyFile = {
  ...file,
  checksumSha256: 'a'.repeat(64),
  readyAt: '2026-08-04T00:01:00.000Z',
  status: 'ready',
  verifiedByteSize: 42,
};

test('accepts only the configured bucket and opaque tenant-owned path', () => {
  assert.doesNotThrow(() => assertUploadTarget(file, PRIVATE_FILE_BUCKET));
  assert.throws(
    () => assertUploadTarget({ ...file, storageBucket: 'foreign' }, PRIVATE_FILE_BUCKET),
    FileStorageError,
  );
  assert.throws(
    () => assertUploadTarget({ ...file, storageObjectKey: '../foreign' }, PRIVATE_FILE_BUCKET),
    FileStorageError,
  );
});

test('rejects grants before and after the uploading state', () => {
  assert.throws(
    () => assertUploadTarget({ ...file, status: 'pending' }, PRIVATE_FILE_BUCKET),
    FileStorageError,
  );
  assert.throws(
    () => assertUploadTarget({ ...file, status: 'ready' }, PRIVATE_FILE_BUCKET),
    FileStorageError,
  );
});

test('documents the provider fixed signed-upload lifetime', () => {
  assert.equal(SIGNED_UPLOAD_TTL_SECONDS, 7_200);
});

test('accepts validation only for the exact validating object', () => {
  const validating = { ...file, status: 'validating' };
  assert.doesNotThrow(() => assertValidationTarget(validating, PRIVATE_FILE_BUCKET));
  assert.throws(
    () => assertValidationTarget({ ...validating, status: 'uploading' }, PRIVATE_FILE_BUCKET),
    FileStorageError,
  );
});

test('matches observed size, MIME type, and SHA-256 exactly', () => {
  const inspection = {
    byteSize: 42,
    checksumSha256: 'a'.repeat(64),
    mimeType: 'application/pdf',
  };
  assert.doesNotThrow(() => assertStoredFileMatches(file, inspection, 'a'.repeat(64)));
  assert.throws(
    () => assertStoredFileMatches(file, { ...inspection, byteSize: 41 }, 'a'.repeat(64)),
    FileStorageValidationError,
  );
  assert.throws(
    () => assertStoredFileMatches(file, inspection, 'b'.repeat(64)),
    FileStorageValidationError,
  );
});

test('allows download grants only for fully verified ready objects', () => {
  assert.doesNotThrow(() => assertDownloadTarget(readyFile, PRIVATE_FILE_BUCKET));
  assert.throws(
    () => assertDownloadTarget({ ...readyFile, status: 'validating' }, PRIVATE_FILE_BUCKET),
    FileDownloadError,
  );
  assert.throws(
    () => assertDownloadTarget({ ...readyFile, checksumSha256: null }, PRIVATE_FILE_BUCKET),
    FileDownloadError,
  );
});

test('permits inline rendering only for allowlisted raster images', () => {
  assert.deepEqual(
    resolveDownloadPolicy(
      { ...readyFile, mimeType: 'image/png', originalFilename: 'preview.png' },
      'inline',
    ),
    { disposition: 'inline', filename: 'preview.png' },
  );
  assert.equal(
    resolveDownloadPolicy(
      { ...readyFile, mimeType: 'image/svg+xml', originalFilename: 'active.svg' },
      'inline',
    ).disposition,
    'attachment',
  );
  assert.equal(
    resolveDownloadPolicy(
      { ...readyFile, mimeType: 'application/pdf', originalFilename: 'active.pdf' },
      'inline',
    ).disposition,
    'attachment',
  );
});

test('sanitizes attachment filenames for response-header safety', () => {
  assert.equal(
    sanitizeDownloadFilename('../report\r\n\"final\".pdf', readyFile.id),
    '_report___final_.pdf',
  );
  assert.equal(sanitizeDownloadFilename('...', readyFile.id), `file-${readyFile.id}`);
  assert.equal(SIGNED_DOWNLOAD_TTL_SECONDS, 300);
});

test('accepts only leased cleanup targets in the fixed tenant path', () => {
  const cleanup = {
    attempts: 1,
    availableAt: '2026-08-05T00:00:00.000Z',
    fileId: file.id,
    leaseExpiresAt: '2026-08-05T00:05:00.000Z',
    leaseToken: '01900000-0000-7000-8000-000000009004',
    reason: 'explicit_delete',
    storageBucket: PRIVATE_FILE_BUCKET,
    storageObjectKey: file.storageObjectKey,
    workspaceId: file.workspaceId,
  };
  assert.doesNotThrow(() => assertCleanupTarget(cleanup, PRIVATE_FILE_BUCKET));
  assert.doesNotThrow(() =>
    assertCleanupTarget({ ...cleanup, fileId: null, reason: 'orphaned_object' }, PRIVATE_FILE_BUCKET),
  );
  assert.throws(
    () => assertCleanupTarget({ ...cleanup, storageObjectKey: `${file.workspaceId}/../foreign` }, PRIVATE_FILE_BUCKET),
    FileStorageError,
  );
  assert.throws(
    () => assertCleanupTarget({ ...cleanup, workspaceId: file.uploadedByActorId }, PRIVATE_FILE_BUCKET),
    FileStorageError,
  );
});
