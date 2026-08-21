import assert from 'node:assert/strict';
import test from 'node:test';

import { CloudFileCleanupService } from './cleanup-service.ts';
import { FILE_CLEANUP_REASONS } from './types.ts';

const leaseToken = '01900000-0000-7000-8000-000000009601';

function job(id) {
  return {
    attempts: 1,
    availableAt: '2026-08-04T00:00:00.000Z',
    fileId: id,
    leaseExpiresAt: '2026-08-04T00:05:00.000Z',
    leaseToken,
    reason: 'explicit_delete',
    storageBucket: 'private-files',
    storageObjectKey: `01900000-0000-7000-8000-000000009602/${id}`,
    workspaceId: '01900000-0000-7000-8000-000000009602',
  };
}

test('completes successful cleanup jobs and retries failed Storage work', async () => {
  const successful = job('01900000-0000-7000-8000-000000009603');
  const failed = job('01900000-0000-7000-8000-000000009604');
  const completed = [];
  const retried = [];
  const repository = {
    claim: async (lease, limit) => {
      assert.equal(lease, leaseToken);
      assert.equal(limit, 10);
      return [successful, failed];
    },
    complete: async (value) => completed.push(value.fileId),
    reconcile: async (limit) => {
      assert.equal(limit, 20);
      return { expired: 1, orphaned: 2, queued: 3 };
    },
    retry: async (value, code) => retried.push([value.fileId, code]),
  };
  const storage = {
    deleteObject: async (value) => {
      if (value.fileId === failed.fileId) throw new Error('provider failure');
    },
  };
  const service = new CloudFileCleanupService(
    repository,
    storage,
    () => leaseToken,
  );

  assert.deepEqual(await service.runBatch(10), {
    completed: 1,
    discovered: 6,
    failed: 1,
  });
  assert.deepEqual(completed, [successful.fileId]);
  assert.deepEqual(retried, [[failed.fileId, 'STORAGE_DELETE_FAILED']]);
});

test('rejects cleanup batches outside the bounded worker budget', async () => {
  const service = new CloudFileCleanupService({}, {}, () => leaseToken);
  await assert.rejects(() => service.runBatch(0), TypeError);
  await assert.rejects(() => service.runBatch(101), TypeError);
});

test('keeps every durable cleanup reason in the worker contract', () => {
  assert.deepEqual(FILE_CLEANUP_REASONS, [
    'chat_delete',
    'explicit_delete',
    'library_release',
    'orphaned_object',
    'staging_expired',
    'validation_failed',
  ]);
});
