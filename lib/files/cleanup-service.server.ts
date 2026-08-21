import 'server-only';

import { createProductId } from '@/lib/cloud/ids';
import { fileCleanupRepository } from './cleanup-repository.server';
import { CloudFileCleanupService } from './cleanup-service';
import { fileObjectStorage } from './storage.server';

export const cloudFileCleanupService = new CloudFileCleanupService(
  fileCleanupRepository,
  fileObjectStorage,
  createProductId,
);
