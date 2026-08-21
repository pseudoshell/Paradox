import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import type { CloudFileRepository } from './repository';
import { cloudFileRepository } from './repository.server';
import type { FileDeletionReceipt } from './types';
import { parseFileId } from './validation';

type ActorContextResolver = () => Promise<ActorContext>;

export class CloudFileDeleteService {
  constructor(
    private readonly repository: CloudFileRepository = cloudFileRepository,
    private readonly resolveContext: ActorContextResolver = requireServerActorContext,
  ) {}

  async delete(fileId: unknown): Promise<FileDeletionReceipt> {
    const context = await this.resolveContext();
    const file = await this.repository.markDeleted(context, parseFileId(fileId));
    if (file.status !== 'deleted' || file.deletedAt === null) {
      throw new Error('File deletion did not produce a tombstone.');
    }
    return { deletedAt: file.deletedAt, fileId: file.id, status: 'deleted' };
  }
}

export const cloudFileDeleteService = new CloudFileDeleteService();
