import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import type { CloudFileRepository } from './repository';
import { cloudFileRepository } from './repository.server';
import {
  assertStoredFileMatches,
  FileStorageValidationError,
  type FileObjectStorage,
} from './storage';
import { fileObjectStorage } from './storage.server';
import type { CloudFileRecord, StoredFileInspection } from './types';
import {
  parseFileId,
  parseFinalizeFileRequest,
} from './validation';

type ActorContextResolver = () => Promise<ActorContext>;

export class CloudFileFinalizeService {
  constructor(
    private readonly repository: CloudFileRepository = cloudFileRepository,
    private readonly storage: FileObjectStorage = fileObjectStorage,
    private readonly resolveContext: ActorContextResolver = requireServerActorContext,
  ) {}

  async finalize(fileId: unknown, input: unknown): Promise<CloudFileRecord> {
    const parsedFileId = parseFileId(fileId);
    const request = parseFinalizeFileRequest(input);
    const context = await this.resolveContext();
    const file = await this.repository.beginValidation(context, parsedFileId);

    if (file.status === 'ready') {
      assertStoredFileMatches(
        file,
        persistedInspection(file),
        request.checksumSha256,
      );
      return file;
    }

    const inspection = await this.storage.inspectUpload(file);
    try {
      assertStoredFileMatches(file, inspection, request.checksumSha256);
    } catch (error) {
      if (error instanceof FileStorageValidationError) {
        await this.repository.rejectValidation(context, file.id);
      }
      throw error;
    }
    return this.repository.completeValidation(context, file.id, inspection);
  }
}

export const cloudFileFinalizeService = new CloudFileFinalizeService();

function persistedInspection(file: CloudFileRecord): StoredFileInspection {
  if (file.verifiedByteSize === null || file.checksumSha256 === null) {
    throw new FileStorageValidationError();
  }
  return {
    byteSize: file.verifiedByteSize,
    checksumSha256: file.checksumSha256,
    mimeType: file.mimeType,
  };
}
