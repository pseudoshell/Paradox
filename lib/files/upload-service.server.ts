import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import { computeCanonicalSha256 } from '@/lib/cloud/canonical-hash';
import { createProductId } from '@/lib/cloud/ids';
import type { CloudFileRepository } from './repository';
import { cloudFileRepository } from './repository.server';
import {
  SIGNED_UPLOAD_TTL_SECONDS,
  type FileObjectStorage,
} from './storage';
import { fileObjectStorage } from './storage.server';
import type { FileUploadGrant } from './types';
import { parseReserveFileRequest } from './validation';

type ActorContextResolver = () => Promise<ActorContext>;
type Clock = () => Date;

export class CloudFileUploadService {
  constructor(
    private readonly repository: CloudFileRepository = cloudFileRepository,
    private readonly storage: FileObjectStorage = fileObjectStorage,
    private readonly resolveContext: ActorContextResolver = requireServerActorContext,
    private readonly clock: Clock = () => new Date(),
  ) {}

  async createGrant(input: unknown): Promise<FileUploadGrant> {
    const request = parseReserveFileRequest(input);
    const context = await this.resolveContext();
    const fileId = createProductId();
    const reserved = await this.repository.reserve(context, {
      ...request,
      fileId,
      requestHash: await computeCanonicalSha256(request),
      storageBucket: this.storage.bucket,
      storageObjectKey: `${context.workspaceId}/${fileId}`,
    });
    const file = await this.repository.beginUpload(context, reserved.id);
    const capability = await this.storage.createUploadCapability(file);

    return {
      bucket: this.storage.bucket,
      expiresAt: new Date(
        this.clock().getTime() + SIGNED_UPLOAD_TTL_SECONDS * 1_000,
      ).toISOString(),
      file,
      objectKey: capability.path,
      signedUrl: capability.signedUrl,
      token: capability.token,
    };
  }
}

export const cloudFileUploadService = new CloudFileUploadService();
