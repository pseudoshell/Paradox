import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import type {
  CloudFileRecord,
  FilePage,
  ListFilesQuery,
  ReserveFileCommand,
  StoredFileInspection,
} from './types';

export interface CloudFileRepository {
  beginUpload(
    context: ActorContext,
    fileId: ProductId,
  ): Promise<CloudFileRecord>;
  beginValidation(
    context: ActorContext,
    fileId: ProductId,
  ): Promise<CloudFileRecord>;
  completeValidation(
    context: ActorContext,
    fileId: ProductId,
    inspection: StoredFileInspection,
  ): Promise<CloudFileRecord>;
  list(context: ActorContext, query: ListFilesQuery): Promise<FilePage>;
  markDeleted(
    context: ActorContext,
    fileId: ProductId,
  ): Promise<CloudFileRecord>;
  read(context: ActorContext, fileId: ProductId): Promise<CloudFileRecord>;
  reserve(
    context: ActorContext,
    command: ReserveFileCommand,
  ): Promise<CloudFileRecord>;
  rejectValidation(
    context: ActorContext,
    fileId: ProductId,
  ): Promise<CloudFileRecord>;
}

export type FileRepositoryErrorCode =
  | 'FILE_CONFLICT'
  | 'FILE_FORBIDDEN'
  | 'FILE_INVALID_STATE'
  | 'FILE_NOT_FOUND'
  | 'FILE_PERSISTENCE_UNAVAILABLE';

export class FileRepositoryError extends Error {
  constructor(
    readonly code: FileRepositoryErrorCode,
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'FileRepositoryError';
  }
}
