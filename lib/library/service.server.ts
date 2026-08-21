import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import { computeCanonicalSha256 } from '@/lib/cloud/canonical-hash';
import { createProductId } from '@/lib/cloud/ids';
import type { CloudLibraryRepository } from './repository';
import { cloudLibraryRepository } from './repository.server';
import type { LibraryDeletionReceipt } from './types';
import {
  parseCreateLibraryEntryRequest,
  parseLibraryEntryId,
  parseListLibraryEntriesQuery,
} from './validation';

type ActorContextResolver = () => Promise<ActorContext>;

export class CloudLibraryService {
  constructor(
    private readonly repository: CloudLibraryRepository = cloudLibraryRepository,
    private readonly resolveContext: ActorContextResolver = requireServerActorContext,
  ) {}

  async create(input: unknown) {
    const request = parseCreateLibraryEntryRequest(input);
    const context = await this.resolveContext();
    return this.repository.create(context, {
      ...request,
      entryId: createProductId(),
      requestHash: await computeCanonicalSha256(request),
    });
  }

  async list(query: unknown) {
    const parsed = parseListLibraryEntriesQuery(query);
    return this.repository.list(await this.resolveContext(), parsed);
  }

  async read(entryId: unknown) {
    return this.repository.read(
      await this.resolveContext(),
      parseLibraryEntryId(entryId),
    );
  }

  async delete(entryId: unknown): Promise<LibraryDeletionReceipt> {
    const entry = await this.repository.markDeleted(
      await this.resolveContext(),
      parseLibraryEntryId(entryId),
    );
    if (!entry.deletedAt) throw new Error('Library deletion did not create a tombstone.');
    return { deletedAt: entry.deletedAt, entryId: entry.id };
  }
}

export const cloudLibraryService = new CloudLibraryService();
