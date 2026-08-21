import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import type { CloudFileRepository } from './repository';
import { cloudFileRepository } from './repository.server';
import {
  resolveDownloadPolicy,
  SIGNED_DOWNLOAD_TTL_SECONDS,
  type FileObjectStorage,
} from './storage';
import { fileObjectStorage } from './storage.server';
import type { FileDownloadGrant } from './types';
import {
  parseFileDownloadRequest,
  parseFileId,
} from './validation';

type ActorContextResolver = () => Promise<ActorContext>;
type Clock = () => Date;

export class CloudFileDownloadService {
  constructor(
    private readonly repository: CloudFileRepository = cloudFileRepository,
    private readonly storage: FileObjectStorage = fileObjectStorage,
    private readonly resolveContext: ActorContextResolver = requireServerActorContext,
    private readonly clock: Clock = () => new Date(),
  ) {}

  async createGrant(fileId: unknown, input: unknown): Promise<FileDownloadGrant> {
    const parsedFileId = parseFileId(fileId);
    const request = parseFileDownloadRequest(input);
    const context = await this.resolveContext();
    const file = await this.repository.read(context, parsedFileId);
    const policy = resolveDownloadPolicy(file, request.disposition);
    const capability = await this.storage.createDownloadCapability(file, policy);

    return {
      ...policy,
      expiresAt: new Date(
        this.clock().getTime() + SIGNED_DOWNLOAD_TTL_SECONDS * 1_000,
      ).toISOString(),
      fileId: file.id,
      mimeType: file.mimeType,
      signedUrl: capability.signedUrl,
    };
  }
}

export const cloudFileDownloadService = new CloudFileDownloadService();
