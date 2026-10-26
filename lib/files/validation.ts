import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';
import type {
  FileMetadata,
  FileDownloadRequest,
  FinalizeFileRequest,
  ListFilesQuery,
  ReserveFileRequest,
} from './types';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_METADATA_BYTES = 32 * 1024;
const productIdSchema = z.string().uuid();
const timestampSchema = z.string().datetime({ offset: true });
const purposeSchema = z.enum([
  'artifact-export',
  'chat-attachment',
  'generated-file',
  'library-document',
]);
const statusSchema = z.enum([
  'pending',
  'uploading',
  'validating',
  'ready',
  'failed',
  'rejected',
  'expired',
  'deleted',
]);
const listStatusSchema = statusSchema.exclude(['deleted']);
const mimeTypeSchema = z
  .string()
  .trim()
  .min(3)
  .max(255)
  .regex(/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i)
  .transform((value) => value.toLowerCase());
const storageBucketSchema = z
  .string()
  .min(3)
  .max(63)
  .regex(/^[a-z0-9][a-z0-9._-]*[a-z0-9]$/);
const metadataSchema = z.record(z.string(), z.unknown());
const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export class FileValidationError extends Error {
  readonly code = 'INVALID_FILE_REQUEST';
  readonly retryable = false;
  readonly status = 400;

  constructor() {
    super('The file metadata request is invalid.');
    this.name = 'FileValidationError';
  }
}

export function parseFileId(value: unknown): ProductId {
  try {
    return productIdSchema.parse(value) as ProductId;
  } catch {
    throw new FileValidationError();
  }
}

export function parseStorageBucket(value: unknown): string {
  try {
    return storageBucketSchema.parse(value);
  } catch {
    throw new FileValidationError();
  }
}

export function parseListFilesQuery(value: unknown): ListFilesQuery {
  try {
    const parsed = z.object({
      chatId: productIdSchema.nullable().default(null),
      cursor: z.object({
        createdAt: timestampSchema,
        id: productIdSchema,
      }).strict().nullable().default(null),
      limit: z.number().int().min(1).max(100).default(50),
      purpose: purposeSchema.nullable().default(null),
      status: listStatusSchema.nullable().default(null),
    }).strict().parse(value);
    return {
      ...parsed,
      chatId: parsed.chatId as ProductId | null,
      cursor: parsed.cursor
        ? { createdAt: parsed.cursor.createdAt, id: parsed.cursor.id as ProductId }
        : null,
    };
  } catch {
    throw new FileValidationError();
  }
}

export function parseReserveFileRequest(value: unknown): ReserveFileRequest {
  try {
    const parsed = z.object({
      chatId: productIdSchema.nullable().default(null),
      declaredByteSize: z.number().int().min(0).max(MAX_FILE_BYTES),
      idempotencyKey: z.string().uuid(),
      messageId: productIdSchema.nullable().default(null),
      metadata: metadataSchema.default({}),
      mimeType: mimeTypeSchema,
      originalFilename: z.string().trim().min(1).max(255).refine(
        (filename) => !filename.includes('\0'),
      ),
      purpose: purposeSchema,
    }).strict().parse(value);
    if (parsed.messageId && !parsed.chatId) throw new FileValidationError();
    if (parsed.purpose === 'chat-attachment' && !parsed.chatId) {
      throw new FileValidationError();
    }
    return {
      ...parsed,
      chatId: parsed.chatId as ProductId | null,
      messageId: parsed.messageId as ProductId | null,
      metadata: normalizeMetadata(parsed.metadata),
    };
  } catch (error) {
    if (error instanceof FileValidationError) throw error;
    throw new FileValidationError();
  }
}

export function parseFinalizeFileRequest(value: unknown): FinalizeFileRequest {
  try {
    return z.object({ checksumSha256: sha256Schema }).strict().parse(value);
  } catch {
    throw new FileValidationError();
  }
}

export function parseFileDownloadRequest(value: unknown): FileDownloadRequest {
  try {
    return z.object({
      disposition: z.enum(['attachment', 'inline']).default('attachment'),
    }).strict().parse(value);
  } catch {
    throw new FileValidationError();
  }
}

function normalizeMetadata(value: Record<string, unknown>): FileMetadata {
  try {
    const serialized = JSON.stringify(value);
    if (new TextEncoder().encode(serialized).byteLength > MAX_METADATA_BYTES) {
      throw new FileValidationError();
    }
    return JSON.parse(serialized) as FileMetadata;
  } catch {
    throw new FileValidationError();
  }
}
