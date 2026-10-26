import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';
import type {
  CreateLibraryEntryRequest,
  LibraryCursor,
  LibraryMetadata,
  ListLibraryEntriesQuery,
} from './types';

const MAX_METADATA_BYTES = 32 * 1024;
const productIdSchema = z.string().uuid();
const sourceTypeSchema = z.enum(['artifact', 'file']);
const timestampSchema = z.string().datetime({ offset: true });

export class LibraryValidationError extends Error {
  readonly code = 'INVALID_LIBRARY_REQUEST';
  readonly retryable = false;
  readonly status = 400;

  constructor() {
    super('The library request is invalid.');
    this.name = 'LibraryValidationError';
  }
}

export function parseLibraryEntryId(value: unknown): ProductId {
  try {
    return productIdSchema.parse(value) as ProductId;
  } catch {
    throw new LibraryValidationError();
  }
}

export function parseCreateLibraryEntryRequest(
  value: unknown,
): CreateLibraryEntryRequest {
  try {
    const parsed = z.object({
      artifactId: productIdSchema.nullable().default(null),
      displayName: z.string().trim().min(1).max(255).nullable().default(null),
      fileId: productIdSchema.nullable().default(null),
      idempotencyKey: z.string().uuid(),
      metadata: z.record(z.string(), z.unknown()).default({}),
      sourceType: sourceTypeSchema,
    }).strict().parse(value);

    if (
      (parsed.sourceType === 'file' && (!parsed.fileId || parsed.artifactId)) ||
      (parsed.sourceType === 'artifact' && (!parsed.artifactId || parsed.fileId))
    ) {
      throw new LibraryValidationError();
    }

    return {
      artifactId: parsed.artifactId as ProductId | null,
      displayName: parsed.displayName,
      fileId: parsed.fileId as ProductId | null,
      idempotencyKey: parsed.idempotencyKey,
      metadata: normalizeMetadata(parsed.metadata),
      sourceType: parsed.sourceType,
    };
  } catch (error) {
    if (error instanceof LibraryValidationError) throw error;
    throw new LibraryValidationError();
  }
}

export function parseListLibraryEntriesQuery(
  value: unknown,
): ListLibraryEntriesQuery {
  try {
    const parsed = z.object({
      cursor: z.object({
        id: productIdSchema,
        updatedAt: timestampSchema,
      }).strict().nullable().default(null),
      limit: z.number().int().min(1).max(100).default(50),
      sourceType: sourceTypeSchema.nullable().default(null),
    }).strict().parse(value);
    return {
      cursor: parsed.cursor
        ? { id: parsed.cursor.id as ProductId, updatedAt: parsed.cursor.updatedAt }
        : null,
      limit: parsed.limit,
      sourceType: parsed.sourceType,
    };
  } catch {
    throw new LibraryValidationError();
  }
}

export function parseLibrarySearchParams(
  searchParams: URLSearchParams,
): ListLibraryEntriesQuery {
  const limitValue = searchParams.get('limit');
  const sourceType = searchParams.get('sourceType');
  return parseListLibraryEntriesQuery({
    cursor: decodeCursor(searchParams.get('cursor')),
    limit: limitValue === null ? 50 : Number(limitValue),
    sourceType: sourceType === null ? null : sourceType,
  });
}

export function encodeLibraryCursor(cursor: LibraryCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

function decodeCursor(value: string | null): LibraryCursor | null {
  if (value === null) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    const cursor = z.object({
      id: productIdSchema,
      updatedAt: timestampSchema,
    }).strict().parse(parsed);
    return { id: cursor.id as ProductId, updatedAt: cursor.updatedAt };
  } catch {
    throw new LibraryValidationError();
  }
}

function normalizeMetadata(value: Record<string, unknown>): LibraryMetadata {
  try {
    const serialized = JSON.stringify(value);
    if (new TextEncoder().encode(serialized).byteLength > MAX_METADATA_BYTES) {
      throw new LibraryValidationError();
    }
    return JSON.parse(serialized) as LibraryMetadata;
  } catch (error) {
    if (error instanceof LibraryValidationError) throw error;
    throw new LibraryValidationError();
  }
}
