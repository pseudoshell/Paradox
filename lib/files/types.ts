import type { ProductId } from '@/lib/cloud/ids';

export type FilePurpose =
  | 'artifact-export'
  | 'chat-attachment'
  | 'generated-file'
  | 'library-document';

export type FileStatus =
  | 'deleted'
  | 'expired'
  | 'failed'
  | 'pending'
  | 'ready'
  | 'rejected'
  | 'uploading'
  | 'validating';

export type FileMetadata = Readonly<Record<string, unknown>>;

export interface CloudFileRecord {
  chatId: ProductId | null;
  checksumSha256: string | null;
  createdAt: string;
  declaredByteSize: number;
  deletedAt: string | null;
  expiresAt: string;
  id: ProductId;
  messageId: ProductId | null;
  metadata: FileMetadata;
  mimeType: string;
  originalFilename: string;
  purpose: FilePurpose;
  readyAt: string | null;
  status: FileStatus;
  storageBucket: string;
  storageObjectKey: string;
  updatedAt: string;
  uploadedByActorId: ProductId;
  verifiedByteSize: number | null;
  workspaceId: ProductId;
}

export interface FileCursor {
  createdAt: string;
  id: ProductId;
}

export interface FilePage {
  items: CloudFileRecord[];
  nextCursor: FileCursor | null;
}

export interface ListFilesQuery {
  chatId: ProductId | null;
  cursor: FileCursor | null;
  limit: number;
  purpose: FilePurpose | null;
  status: FileStatus | null;
}

export interface ReserveFileRequest {
  chatId: ProductId | null;
  declaredByteSize: number;
  idempotencyKey: string;
  messageId: ProductId | null;
  metadata: FileMetadata;
  mimeType: string;
  originalFilename: string;
  purpose: FilePurpose;
}

export interface ReserveFileCommand extends ReserveFileRequest {
  fileId: ProductId;
  requestHash: string;
  storageBucket: string;
  storageObjectKey: string;
}

export interface FileUploadGrant {
  bucket: string;
  expiresAt: string;
  file: CloudFileRecord;
  objectKey: string;
  signedUrl: string;
  token: string;
}

export interface FinalizeFileRequest {
  checksumSha256: string;
}

export interface StoredFileInspection {
  byteSize: number;
  checksumSha256: string;
  mimeType: string;
}

export type FileDownloadDisposition = 'attachment' | 'inline';

export interface FileDownloadRequest {
  disposition: FileDownloadDisposition;
}

export interface FileDownloadPolicy {
  disposition: FileDownloadDisposition;
  filename: string;
}

export interface StorageDownloadCapability {
  signedUrl: string;
}

export interface FileDownloadGrant extends FileDownloadPolicy {
  expiresAt: string;
  fileId: ProductId;
  mimeType: string;
  signedUrl: string;
}

export const FILE_CLEANUP_REASONS = [
  'chat_delete',
  'explicit_delete',
  'library_release',
  'orphaned_object',
  'staging_expired',
  'validation_failed',
] as const;

export type FileCleanupReason = (typeof FILE_CLEANUP_REASONS)[number];

export interface FileCleanupJob {
  attempts: number;
  availableAt: string;
  fileId: ProductId | null;
  leaseExpiresAt: string;
  leaseToken: ProductId;
  reason: FileCleanupReason;
  storageBucket: string;
  storageObjectKey: string;
  workspaceId: ProductId;
}

export interface FileCleanupSummary {
  completed: number;
  discovered: number;
  failed: number;
}

export interface FileDeletionReceipt {
  deletedAt: string;
  fileId: ProductId;
  status: 'deleted';
}
