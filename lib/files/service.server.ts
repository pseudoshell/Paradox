import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import { computeCanonicalSha256 } from '@/lib/cloud/canonical-hash';
import { createProductId } from '@/lib/cloud/ids';
import type { CloudFileRepository } from './repository';
import { cloudFileRepository } from './repository.server';
import {
  parseFileId,
  parseListFilesQuery,
  parseReserveFileRequest,
  parseStorageBucket,
} from './validation';

type ActorContextResolver = () => Promise<ActorContext>;

export class CloudFileMetadataService {
  constructor(
    private readonly repository: CloudFileRepository = cloudFileRepository,
    private readonly resolveContext: ActorContextResolver = requireServerActorContext,
  ) {}

  async reserve(input: unknown, trustedStorageBucket: unknown) {
    const request = parseReserveFileRequest(input);
    const storageBucket = parseStorageBucket(trustedStorageBucket);
    const context = await this.resolveContext();
    const fileId = createProductId();
    return this.repository.reserve(context, {
      ...request,
      fileId,
      requestHash: await computeCanonicalSha256(request),
      storageBucket,
      storageObjectKey: `${context.workspaceId}/${fileId}`,
    });
  }

  async read(fileId: unknown) {
    const parsedFileId = parseFileId(fileId);
    const context = await this.resolveContext();
    return this.repository.read(context, parsedFileId);
  }

  async list(query: unknown) {
    const parsedQuery = parseListFilesQuery(query);
    const context = await this.resolveContext();
    return this.repository.list(context, parsedQuery);
  }
}

export const cloudFileMetadataService = new CloudFileMetadataService();
