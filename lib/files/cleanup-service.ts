import type { ProductId } from '@/lib/cloud/ids';
import type { FileCleanupRepository } from './cleanup-repository';
import type { FileObjectStorage } from './storage';
import type { FileCleanupJob, FileCleanupSummary } from './types';

const DEFAULT_CLEANUP_BATCH_SIZE = 25;
const MAX_CLEANUP_BATCH_SIZE = 100;
const CLEANUP_CONCURRENCY = 4;

type LeaseTokenFactory = () => ProductId;

export class CloudFileCleanupService {
  private readonly repository: FileCleanupRepository;
  private readonly storage: FileObjectStorage;
  private readonly createLeaseToken: LeaseTokenFactory;

  constructor(
    repository: FileCleanupRepository,
    storage: FileObjectStorage,
    createLeaseToken: LeaseTokenFactory,
  ) {
    this.repository = repository;
    this.storage = storage;
    this.createLeaseToken = createLeaseToken;
  }

  async runBatch(limit = DEFAULT_CLEANUP_BATCH_SIZE): Promise<FileCleanupSummary> {
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_CLEANUP_BATCH_SIZE) {
      throw new TypeError('Invalid file cleanup batch size.');
    }

    const reconciliation = await this.repository.reconcile(limit * 2);
    const jobs = await this.repository.claim(this.createLeaseToken(), limit);
    let completed = 0;
    let failed = 0;

    for (let index = 0; index < jobs.length; index += CLEANUP_CONCURRENCY) {
      const results = await Promise.all(
        jobs.slice(index, index + CLEANUP_CONCURRENCY).map((job) =>
          this.process(job),
        ),
      );
      for (const result of results) {
        if (result) completed += 1;
        else failed += 1;
      }
    }

    return {
      completed,
      discovered:
        reconciliation.expired +
        reconciliation.queued +
        reconciliation.orphaned,
      failed,
    };
  }

  private async process(job: FileCleanupJob): Promise<boolean> {
    try {
      await this.storage.deleteObject(job);
      await this.repository.complete(job);
      return true;
    } catch {
      await this.repository.retry(job, 'STORAGE_DELETE_FAILED');
      return false;
    }
  }
}
