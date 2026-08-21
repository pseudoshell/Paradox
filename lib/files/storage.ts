import type {
  CloudFileRecord,
  FileCleanupJob,
  FileDownloadDisposition,
  FileDownloadPolicy,
  StorageDownloadCapability,
  StoredFileInspection,
} from './types';

export const PRIVATE_FILE_BUCKET = 'private-files';
export const MAX_PRIVATE_FILE_BYTES = 20 * 1024 * 1024;
export const SIGNED_UPLOAD_TTL_SECONDS = 2 * 60 * 60;
export const SIGNED_DOWNLOAD_TTL_SECONDS = 5 * 60;

const INLINE_MIME_TYPES = new Set([
  'image/avif',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export interface StorageUploadCapability {
  path: string;
  signedUrl: string;
  token: string;
}

export interface FileObjectStorage {
  createDownloadCapability(
    file: CloudFileRecord,
    policy: FileDownloadPolicy,
  ): Promise<StorageDownloadCapability>;
  readonly bucket: string;
  deleteObject(job: FileCleanupJob): Promise<void>;
  createUploadCapability(
    file: CloudFileRecord,
  ): Promise<StorageUploadCapability>;
  inspectUpload(file: CloudFileRecord): Promise<StoredFileInspection>;
}

export class FileStorageError extends Error {
  readonly code = 'FILE_STORAGE_UNAVAILABLE';
  readonly retryable = true;

  constructor() {
    super('Private file storage is unavailable.');
    this.name = 'FileStorageError';
  }
}

export class FileStorageValidationError extends Error {
  readonly code = 'FILE_VALIDATION_REJECTED';
  readonly retryable = false;

  constructor() {
    super('The uploaded file did not match its reservation.');
    this.name = 'FileStorageValidationError';
  }
}

export class FileDownloadError extends Error {
  readonly code = 'FILE_NOT_READY';
  readonly retryable = false;

  constructor() {
    super('The file is not available for download.');
    this.name = 'FileDownloadError';
  }
}

export function assertUploadTarget(
  file: CloudFileRecord,
  bucket: string,
): void {
  if (
    file.storageBucket !== bucket ||
    file.status !== 'uploading' ||
    file.storageObjectKey !== `${file.workspaceId}/${file.id}`
  ) {
    throw new FileStorageError();
  }
}

export function assertValidationTarget(
  file: CloudFileRecord,
  bucket: string,
): void {
  if (
    file.storageBucket !== bucket ||
    file.status !== 'validating' ||
    file.storageObjectKey !== `${file.workspaceId}/${file.id}`
  ) {
    throw new FileStorageError();
  }
}

export function assertStoredFileMatches(
  file: CloudFileRecord,
  inspection: StoredFileInspection,
  expectedChecksumSha256: string,
): void {
  if (
    inspection.byteSize !== file.declaredByteSize ||
    inspection.mimeType !== file.mimeType ||
    inspection.checksumSha256 !== expectedChecksumSha256
  ) {
    throw new FileStorageValidationError();
  }
}

export function assertDownloadTarget(
  file: CloudFileRecord,
  bucket: string,
): void {
  if (
    file.storageBucket !== bucket ||
    file.status !== 'ready' ||
    file.deletedAt !== null ||
    file.readyAt === null ||
    file.verifiedByteSize === null ||
    file.checksumSha256 === null ||
    file.storageObjectKey !== `${file.workspaceId}/${file.id}`
  ) {
    throw new FileDownloadError();
  }
}

export function assertCleanupTarget(job: FileCleanupJob, bucket: string): void {
  const [workspaceId, objectId, unexpected] = job.storageObjectKey.split('/');
  if (
    job.storageBucket !== bucket ||
    workspaceId !== job.workspaceId ||
    unexpected !== undefined ||
    (job.fileId !== null && objectId !== job.fileId) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      objectId ?? '',
    )
  ) {
    throw new FileStorageError();
  }
}

export function resolveDownloadPolicy(
  file: CloudFileRecord,
  requestedDisposition: FileDownloadDisposition,
): FileDownloadPolicy {
  assertDownloadTarget(file, PRIVATE_FILE_BUCKET);
  return {
    disposition:
      requestedDisposition === 'inline' && INLINE_MIME_TYPES.has(file.mimeType)
        ? 'inline'
        : 'attachment',
    filename: sanitizeDownloadFilename(file.originalFilename, file.id),
  };
}

export function sanitizeDownloadFilename(
  originalFilename: string,
  fileId: string,
): string {
  const sanitized = originalFilename
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f/\\:"?*<>|]/g, '_')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 160)
    .trim();
  return sanitized || `file-${fileId}`;
}
