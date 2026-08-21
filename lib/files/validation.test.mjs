import assert from 'node:assert/strict';
import test from 'node:test';

import { computeCanonicalSha256 } from '../cloud/canonical-hash.ts';
import {
  FileValidationError,
  parseFinalizeFileRequest,
  parseFileDownloadRequest,
  parseListFilesQuery,
  parseReserveFileRequest,
  parseStorageBucket,
} from './validation.ts';

const chatId = '01900000-0000-7000-8000-000000008001';
const messageId = '01900000-0000-7000-8000-000000008002';
const idempotencyKey = '01900000-0000-7000-8000-000000008003';

test('normalizes bounded pending-file metadata', () => {
  assert.deepEqual(
    parseReserveFileRequest({
      chatId,
      declaredByteSize: 42,
      idempotencyKey,
      messageId,
      metadata: { source: 'composer' },
      mimeType: ' Image/PNG ',
      originalFilename: ' screenshot.png ',
      purpose: 'chat-attachment',
    }),
    {
      chatId,
      declaredByteSize: 42,
      idempotencyKey,
      messageId,
      metadata: { source: 'composer' },
      mimeType: 'image/png',
      originalFilename: 'screenshot.png',
      purpose: 'chat-attachment',
    },
  );
});

test('requires attachment ownership references and valid byte bounds', () => {
  assert.throws(
    () => parseReserveFileRequest({
      declaredByteSize: 1,
      idempotencyKey,
      mimeType: 'image/png',
      originalFilename: 'image.png',
      purpose: 'chat-attachment',
    }),
    FileValidationError,
  );
  assert.throws(
    () => parseReserveFileRequest({
      chatId,
      declaredByteSize: 20 * 1024 * 1024 + 1,
      idempotencyKey,
      mimeType: 'application/pdf',
      originalFilename: 'large.pdf',
      purpose: 'chat-attachment',
    }),
    FileValidationError,
  );
});

test('rejects malformed MIME types, buckets, and non-JSON metadata', () => {
  assert.throws(
    () => parseReserveFileRequest({
      declaredByteSize: 1,
      idempotencyKey,
      metadata: { invalid: 1n },
      mimeType: 'not-a-mime',
      originalFilename: 'file',
      purpose: 'library-document',
    }),
    FileValidationError,
  );
  assert.equal(parseStorageBucket('private-files'), 'private-files');
  assert.throws(() => parseStorageBucket('../foreign'), FileValidationError);
});

test('applies deterministic bounded file-list defaults', () => {
  assert.deepEqual(parseListFilesQuery({}), {
    chatId: null,
    cursor: null,
    limit: 50,
    purpose: null,
    status: null,
  });
  assert.throws(
    () => parseListFilesQuery({ limit: 101 }),
    FileValidationError,
  );
});

test('reservation fingerprints bind user-controlled metadata', async () => {
  const request = parseReserveFileRequest({
    declaredByteSize: 42,
    idempotencyKey,
    mimeType: 'application/pdf',
    originalFilename: 'document.pdf',
    purpose: 'library-document',
  });
  const originalHash = await computeCanonicalSha256(request);
  assert.equal(originalHash.length, 64);
  assert.notEqual(
    originalHash,
    await computeCanonicalSha256({ ...request, declaredByteSize: 43 }),
  );
});

test('accepts only a canonical lowercase SHA-256 finalization checksum', () => {
  assert.deepEqual(parseFinalizeFileRequest({ checksumSha256: 'a'.repeat(64) }), {
    checksumSha256: 'a'.repeat(64),
  });
  assert.throws(
    () => parseFinalizeFileRequest({ checksumSha256: 'A'.repeat(64) }),
    FileValidationError,
  );
  assert.throws(
    () => parseFinalizeFileRequest({ checksumSha256: 'a'.repeat(64), size: 42 }),
    FileValidationError,
  );
});

test('parses only explicit bounded download disposition requests', () => {
  assert.deepEqual(parseFileDownloadRequest({}), { disposition: 'attachment' });
  assert.deepEqual(parseFileDownloadRequest({ disposition: 'inline' }), {
    disposition: 'inline',
  });
  assert.throws(
    () => parseFileDownloadRequest({ disposition: 'preview' }),
    FileValidationError,
  );
});
