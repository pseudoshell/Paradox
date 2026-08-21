import type { ProductId } from '@/lib/cloud/ids';
import type { FileCleanupJob } from './types';

export interface FileCleanupReconciliation {
  expired: number;
  orphaned: number;
  queued: number;
}

export interface FileCleanupRepository {
  claim(leaseToken: ProductId, limit: number): Promise<FileCleanupJob[]>;
  complete(job: FileCleanupJob): Promise<void>;
  reconcile(limit: number): Promise<FileCleanupReconciliation>;
  retry(job: FileCleanupJob, errorCode: string): Promise<void>;
}
