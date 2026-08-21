import 'server-only';

import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/database.types';
import type {
  FileCleanupReconciliation,
  FileCleanupRepository,
} from './cleanup-repository';
import { FileRepositoryError } from './repository';
import { FILE_CLEANUP_REASONS, type FileCleanupJob } from './types';

const cleanupJobSchema = z.object({
  attempts: z.number().int().positive(),
  available_at: z.string().datetime({ offset: true }),
  file_id: z.string().uuid().nullable(),
  lease_expires_at: z.string().datetime({ offset: true }),
  lease_token: z.string().uuid(),
  reason: z.enum(FILE_CLEANUP_REASONS),
  status: z.literal('processing'),
  storage_bucket: z.literal('private-files'),
  storage_object_key: z.string(),
  workspace_id: z.string().uuid(),
});

const reconciliationSchema = z.object({
  expired_count: z.number().int().nonnegative(),
  orphan_count: z.number().int().nonnegative(),
  queued_count: z.number().int().nonnegative(),
});

export class SupabaseFileCleanupRepository implements FileCleanupRepository {
  async claim(leaseToken: ProductId, limit: number): Promise<FileCleanupJob[]> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('file_cleanup_claim', {
      target_lease_token: leaseToken,
      target_limit: limit,
    });
    if (error || !data) throw unavailableError();
    return data.map((row) => parseCleanupJob(row, leaseToken));
  }

  async complete(job: FileCleanupJob): Promise<void> {
    await this.mutate('file_cleanup_complete', {
      target_lease_token: job.leaseToken,
      target_storage_bucket: job.storageBucket,
      target_storage_object_key: job.storageObjectKey,
    });
  }

  async reconcile(limit: number): Promise<FileCleanupReconciliation> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('file_cleanup_reconcile', {
      target_limit: limit,
    }).single();
    if (error || !data) throw unavailableError();
    try {
      const row = reconciliationSchema.parse(data);
      return {
        expired: row.expired_count,
        orphaned: row.orphan_count,
        queued: row.queued_count,
      };
    } catch {
      throw unavailableError();
    }
  }

  async retry(job: FileCleanupJob, errorCode: string): Promise<void> {
    await this.mutate('file_cleanup_retry', {
      target_error_code: errorCode,
      target_lease_token: job.leaseToken,
      target_storage_bucket: job.storageBucket,
      target_storage_object_key: job.storageObjectKey,
    });
  }

  private async mutate<Name extends
    | 'file_cleanup_complete'
    | 'file_cleanup_retry'>(
    name: Name,
    args: Database['public']['Functions'][Name]['Args'],
  ): Promise<void> {
    const client = createSupabaseAdminClient();
    const { error } = await client.rpc(name, args);
    if (error) throw unavailableError();
  }
}

export const fileCleanupRepository = new SupabaseFileCleanupRepository();

function parseCleanupJob(value: unknown, leaseToken: ProductId): FileCleanupJob {
  try {
    const row = cleanupJobSchema.parse(value);
    if (row.lease_token !== leaseToken) throw new Error('Lease mismatch');
    return {
      attempts: row.attempts,
      availableAt: row.available_at,
      fileId: row.file_id as ProductId | null,
      leaseExpiresAt: row.lease_expires_at,
      leaseToken: row.lease_token as ProductId,
      reason: row.reason,
      storageBucket: row.storage_bucket,
      storageObjectKey: row.storage_object_key,
      workspaceId: row.workspace_id as ProductId,
    };
  } catch {
    throw unavailableError();
  }
}

function unavailableError(): FileRepositoryError {
  return new FileRepositoryError(
    'FILE_PERSISTENCE_UNAVAILABLE',
    'File cleanup persistence is unavailable.',
    true,
  );
}
