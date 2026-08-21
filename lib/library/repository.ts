import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import type {
  CloudLibraryEntry,
  CreateLibraryEntryCommand,
  LibraryPage,
  ListLibraryEntriesQuery,
} from './types';

export interface CloudLibraryRepository {
  create(
    context: ActorContext,
    command: CreateLibraryEntryCommand,
  ): Promise<CloudLibraryEntry>;
  list(
    context: ActorContext,
    query: ListLibraryEntriesQuery,
  ): Promise<LibraryPage>;
  read(context: ActorContext, entryId: ProductId): Promise<CloudLibraryEntry>;
  markDeleted(
    context: ActorContext,
    entryId: ProductId,
  ): Promise<CloudLibraryEntry>;
}

export type LibraryRepositoryErrorCode =
  | 'LIBRARY_CONFLICT'
  | 'LIBRARY_FORBIDDEN'
  | 'LIBRARY_INVALID_STATE'
  | 'LIBRARY_NOT_FOUND'
  | 'LIBRARY_PERSISTENCE_UNAVAILABLE';

export class LibraryRepositoryError extends Error {
  constructor(
    readonly code: LibraryRepositoryErrorCode,
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'LibraryRepositoryError';
  }
}
