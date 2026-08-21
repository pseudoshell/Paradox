import assert from 'node:assert/strict';
import test from 'node:test';

import { computeCanonicalSha256 } from '../../cloud/canonical-hash.ts';
import {
  ArtifactValidationError,
  parseAddArtifactVersionRequest,
  parseCreateArtifactRequest,
  parseListArtifactsQuery,
  parseListArtifactVersionsQuery,
} from './validation.ts';

const artifactId = '01900000-0000-7000-8000-000000009001';
const chatId = '01900000-0000-7000-8000-000000009002';
const idempotencyKey = '01900000-0000-7000-8000-000000009003';

test('normalizes a bounded artifact creation command', () => {
  assert.deepEqual(
    parseCreateArtifactRequest({
      artifactMetadata: { source: 'research' },
      chatId,
      content: '# Result',
      idempotencyKey,
      kind: 'deep-research-report',
      title: '  Research result  ',
    }),
    {
      artifactMetadata: { source: 'research' },
      chatId,
      content: '# Result',
      contentFormat: 'markdown',
      idempotencyKey,
      kind: 'deep-research-report',
      sourceMessageId: null,
      sourceRunId: null,
      status: 'streaming',
      title: 'Research result',
      versionMetadata: {},
    },
  );
});

test('rejects non-JSON metadata and oversized content', () => {
  assert.throws(
    () => parseCreateArtifactRequest({
      chatId,
      content: 'x'.repeat(4 * 1024 * 1024 + 1),
      idempotencyKey,
      kind: 'markdown-document',
      title: 'Document',
    }),
    ArtifactValidationError,
  );
  assert.throws(
    () => parseCreateArtifactRequest({
      artifactMetadata: { invalid: 1n },
      chatId,
      content: '',
      idempotencyKey,
      kind: 'markdown-document',
      title: 'Document',
    }),
    ArtifactValidationError,
  );
});

test('strictly validates version mutations and status values', () => {
  const parsed = parseAddArtifactVersionRequest({
    artifactId,
    content: 'revision',
    idempotencyKey,
    status: 'complete',
    title: 'Revision',
  });
  assert.equal(parsed.contentFormat, 'markdown');
  assert.equal(parsed.sourceRunId, null);
  assert.throws(
    () => parseAddArtifactVersionRequest({
      ...parsed,
      status: 'pending',
    }),
    ArtifactValidationError,
  );
  assert.throws(
    () => parseAddArtifactVersionRequest({
      ...parsed,
      unexpected: true,
    }),
    ArtifactValidationError,
  );
});

test('applies deterministic bounded pagination defaults', () => {
  assert.deepEqual(parseListArtifactsQuery({ chatId }), {
    chatId,
    cursor: null,
    limit: 50,
  });
  assert.deepEqual(parseListArtifactVersionsQuery({ artifactId }), {
    artifactId,
    beforeVersion: null,
    limit: 50,
  });
  assert.throws(
    () => parseListArtifactsQuery({ chatId, limit: 101 }),
    ArtifactValidationError,
  );
  assert.throws(
    () => parseListArtifactVersionsQuery({ artifactId, beforeVersion: 0 }),
    ArtifactValidationError,
  );
});

test('canonical command hashes bind every persisted payload field', async () => {
  const request = parseCreateArtifactRequest({
    chatId,
    content: 'original',
    idempotencyKey,
    kind: 'markdown-document',
    title: 'Document',
  });
  const originalHash = await computeCanonicalSha256(request);
  assert.equal(originalHash.length, 64);
  assert.notEqual(
    originalHash,
    await computeCanonicalSha256({ ...request, content: 'changed' }),
  );
  assert.equal(
    originalHash,
    await computeCanonicalSha256({ ...request }),
  );
});
