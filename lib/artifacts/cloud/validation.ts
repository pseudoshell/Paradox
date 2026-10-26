import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';
import type {
  AddArtifactVersionRequest,
  ArtifactMetadata,
  CreateArtifactRequest,
  ListArtifactsQuery,
  ListArtifactVersionsQuery,
} from './types';

const MAX_CONTENT_BYTES = 4 * 1024 * 1024;
const MAX_METADATA_BYTES = 64 * 1024;
const productIdSchema = z.string().uuid();
const timestampSchema = z.string().datetime({ offset: true });
const artifactKindSchema = z.enum([
  'deep-research-report',
  'markdown-document',
]);
const artifactStatusSchema = z.enum([
  'streaming', 'complete', 'failed', 'cancelled',
]);
const contentFormatSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9]*(?:[._+-][a-z0-9]+)*$/);
const metadataSchema = z.record(z.string(), z.unknown());

export class ArtifactValidationError extends Error {
  readonly code = 'INVALID_ARTIFACT_REQUEST';
  readonly retryable = false;
  readonly status = 400;

  constructor() {
    super('The artifact request is invalid.');
    this.name = 'ArtifactValidationError';
  }
}

export function parseArtifactId(value: unknown): ProductId {
  try {
    return productIdSchema.parse(value) as ProductId;
  } catch {
    throw new ArtifactValidationError();
  }
}

export function parseArtifactVersionReference(value: unknown): {
  artifactId: ProductId;
  version: number;
} {
  try {
    const parsed = z.object({
      artifactId: productIdSchema,
      version: z.number().int().positive(),
    }).strict().parse(value);
    return { artifactId: parsed.artifactId as ProductId, version: parsed.version };
  } catch {
    throw new ArtifactValidationError();
  }
}

export function parseListArtifactsQuery(value: unknown): ListArtifactsQuery {
  try {
    const parsed = z.object({
      chatId: productIdSchema,
      cursor: z.object({
        id: productIdSchema,
        updatedAt: timestampSchema,
      }).strict().nullable().default(null),
      limit: z.number().int().min(1).max(100).default(50),
    }).strict().parse(value);
    return {
      chatId: parsed.chatId as ProductId,
      cursor: parsed.cursor
        ? { id: parsed.cursor.id as ProductId, updatedAt: parsed.cursor.updatedAt }
        : null,
      limit: parsed.limit,
    };
  } catch {
    throw new ArtifactValidationError();
  }
}

export function parseListArtifactVersionsQuery(
  value: unknown,
): ListArtifactVersionsQuery {
  try {
    const parsed = z.object({
      artifactId: productIdSchema,
      beforeVersion: z.number().int().positive().nullable().default(null),
      limit: z.number().int().min(1).max(100).default(50),
    }).strict().parse(value);
    return {
      artifactId: parsed.artifactId as ProductId,
      beforeVersion: parsed.beforeVersion,
      limit: parsed.limit,
    };
  } catch {
    throw new ArtifactValidationError();
  }
}

export function parseCreateArtifactRequest(value: unknown): CreateArtifactRequest {
  try {
    const parsed = z.object({
      artifactId: productIdSchema.optional(),
      artifactMetadata: metadataSchema.default({}),
      chatId: productIdSchema,
      content: z.string(),
      contentFormat: contentFormatSchema.default('markdown'),
      idempotencyKey: z.string().uuid(),
      kind: artifactKindSchema,
      sourceMessageId: productIdSchema.nullable().default(null),
      sourceRunId: productIdSchema.nullable().default(null),
      status: artifactStatusSchema.default('streaming'),
      title: z.string().trim().min(1).max(300),
      versionMetadata: metadataSchema.default({}),
    }).strict().parse(value);
    assertByteLength(parsed.content, MAX_CONTENT_BYTES);
    return {
      ...(parsed.artifactId ? { artifactId: parsed.artifactId as ProductId } : {}),
      artifactMetadata: normalizeMetadata(parsed.artifactMetadata),
      chatId: parsed.chatId as ProductId,
      content: parsed.content,
      contentFormat: parsed.contentFormat,
      idempotencyKey: parsed.idempotencyKey,
      kind: parsed.kind,
      sourceMessageId: parsed.sourceMessageId as ProductId | null,
      sourceRunId: parsed.sourceRunId as ProductId | null,
      status: parsed.status,
      title: parsed.title,
      versionMetadata: normalizeMetadata(parsed.versionMetadata),
    };
  } catch (error) {
    if (error instanceof ArtifactValidationError) throw error;
    throw new ArtifactValidationError();
  }
}

export function parseAddArtifactVersionRequest(
  value: unknown,
): AddArtifactVersionRequest {
  try {
    const parsed = z.object({
      artifactId: productIdSchema,
      artifactMetadata: metadataSchema.default({}),
      content: z.string(),
      contentFormat: contentFormatSchema.default('markdown'),
      idempotencyKey: z.string().uuid(),
      sourceRunId: productIdSchema.nullable().default(null),
      status: artifactStatusSchema,
      title: z.string().trim().min(1).max(300),
      versionMetadata: metadataSchema.default({}),
    }).strict().parse(value);
    assertByteLength(parsed.content, MAX_CONTENT_BYTES);
    return {
      ...parsed,
      artifactId: parsed.artifactId as ProductId,
      artifactMetadata: normalizeMetadata(parsed.artifactMetadata),
      sourceRunId: parsed.sourceRunId as ProductId | null,
      versionMetadata: normalizeMetadata(parsed.versionMetadata),
    };
  } catch (error) {
    if (error instanceof ArtifactValidationError) throw error;
    throw new ArtifactValidationError();
  }
}

function normalizeMetadata(value: Record<string, unknown>): ArtifactMetadata {
  try {
    const serialized = JSON.stringify(value);
    assertByteLength(serialized, MAX_METADATA_BYTES);
    return JSON.parse(serialized) as ArtifactMetadata;
  } catch {
    throw new ArtifactValidationError();
  }
}

function assertByteLength(value: string, maximum: number): void {
  if (new TextEncoder().encode(value).byteLength > maximum) {
    throw new ArtifactValidationError();
  }
}
