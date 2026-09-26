import assert from 'node:assert/strict';
import test from 'node:test';

import {
  cloudBundleToLocalBundle,
  ArtifactNotFoundError,
  ArtifactApiError,
} from './client.ts';
import { parseCreateArtifactRequest } from './cloud/validation.ts';

const testArtifactId = '01900000-0000-7000-8000-000000009001';
const testChatId = '01900000-0000-7000-8000-000000009002';
const testVersionId = '01900000-0000-7000-8000-000000009003';
const testActorId = '01900000-0000-7000-8000-000000009004';
const testWorkspaceId = '01900000-0000-7000-8000-000000009005';

test('cloudBundleToLocalBundle correctly maps cloud record to local Dexie bundle', () => {
  const cloudBundle = {
    artifact: {
      id: testArtifactId,
      chatId: testChatId,
      currentVersion: 1,
      deletedAt: null,
      kind: 'markdown-document',
      metadata: {},
      ownerActorId: testActorId,
      sourceMessageId: null,
      sourceRunId: null,
      status: 'complete',
      title: 'Architectural Analysis',
      createdAt: '2026-09-14T12:00:00.000Z',
      updatedAt: '2026-09-14T12:05:00.000Z',
      workspaceId: testWorkspaceId,
    },
    version: {
      artifactId: testArtifactId,
      content: '# Architecture\n\nDetailed breakdown of components.',
      contentFormat: 'markdown',
      createdByActorId: testActorId,
      id: testVersionId,
      metadata: {
        sources: [
          {
            title: 'Docs',
            url: 'https://example.com/docs',
            content: 'Reference content',
          },
        ],
      },
      sourceRunId: null,
      version: 1,
      workspaceId: testWorkspaceId,
      createdAt: '2026-09-14T12:00:00.000Z',
    },
  };

  const local = cloudBundleToLocalBundle(cloudBundle);

  assert.equal(local.artifact.id, testArtifactId);
  assert.equal(local.artifact.chatId, testChatId);
  assert.equal(local.artifact.title, 'Architectural Analysis');
  assert.equal(local.artifact.status, 'complete');
  assert.equal(local.artifact.syncStatus, 'synced');
  assert.equal(local.artifact.currentVersionId, testVersionId);
  assert.equal(local.artifact.hasContent, true);
  assert.equal(local.artifact.createdAt, 1789387200000);
  assert.equal(local.artifact.updatedAt, 1789387500000);

  assert.equal(local.version.id, testVersionId);
  assert.equal(local.version.artifactId, testArtifactId);
  assert.equal(local.version.version, 1);
  assert.equal(
    local.version.markdown,
    '# Architecture\n\nDetailed breakdown of components.',
  );
  assert.equal(local.version.sources.length, 1);
  assert.equal(local.version.sources[0].title, 'Docs');
});

test('cloudBundleToLocalBundle maps cancelled status to failed', () => {
  const cloudBundle = {
    artifact: {
      id: testArtifactId,
      chatId: testChatId,
      currentVersion: 1,
      deletedAt: null,
      kind: 'markdown-document',
      metadata: {},
      ownerActorId: testActorId,
      sourceMessageId: null,
      sourceRunId: null,
      status: 'cancelled',
      title: 'Cancelled Document',
      createdAt: '2026-09-14T12:00:00.000Z',
      updatedAt: '2026-09-14T12:05:00.000Z',
      workspaceId: testWorkspaceId,
    },
    version: {
      artifactId: testArtifactId,
      content: '',
      contentFormat: 'markdown',
      createdByActorId: testActorId,
      id: testVersionId,
      metadata: {},
      sourceRunId: null,
      version: 1,
      workspaceId: testWorkspaceId,
      createdAt: '2026-09-14T12:00:00.000Z',
    },
  };

  const local = cloudBundleToLocalBundle(cloudBundle);
  assert.equal(local.artifact.status, 'failed');
  assert.equal(local.artifact.hasContent, false);
});

test('ArtifactNotFoundError has correct 404 code and properties', () => {
  const error = new ArtifactNotFoundError(testArtifactId);
  assert.equal(error.status, 404);
  assert.equal(error.code, 'ARTIFACT_NOT_FOUND');
  assert.match(error.message, new RegExp(testArtifactId));
  assert(error instanceof ArtifactApiError);
});

test('parseCreateArtifactRequest preserves custom artifactId when provided', () => {
  const request = parseCreateArtifactRequest({
    artifactId: testArtifactId,
    chatId: testChatId,
    content: '# Custom ID Document',
    idempotencyKey: '01900000-0000-7000-8000-000000009099',
    kind: 'markdown-document',
    title: 'Custom ID Document',
  });

  assert.equal(request.artifactId, testArtifactId);
  assert.equal(request.chatId, testChatId);
  assert.equal(request.title, 'Custom ID Document');
});
