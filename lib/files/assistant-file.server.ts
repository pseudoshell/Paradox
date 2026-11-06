import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { computeCanonicalSha256 } from '@/lib/cloud/canonical-hash';
import { createProductId, type ProductId } from '@/lib/cloud/ids';
import type { CloudFileRepository } from './repository';
import { cloudFileRepository } from './repository.server';
import { MAX_PRIVATE_FILE_BYTES, normalizeMimeType, type FileObjectStorage } from './storage';
import { fileObjectStorage } from './storage.server';

/**
 * Files the agent produces belong to the turn that produced them, not to the
 * uploader's draft space, so they are reserved as `generated-file` and rebound
 * to `chat-attachment` only when the message that carries them is saved.
 */
const RESERVED_PURPOSE = 'generated-file' as const;

export interface PublishAssistantFileInput {
  actorContext: ActorContext;
  bytes: Uint8Array;
  chatId: ProductId | null;
  filename: string;
  metadata?: Record<string, unknown>;
  mimeType: string;
}

export interface PublishedAssistantFile {
  fileId: ProductId;
  mimeType: string;
  name: string;
  size: number;
}

export class AssistantFileError extends Error {
  readonly code = 'ASSISTANT_FILE_UNAVAILABLE';
  readonly retryable = true;

  constructor() {
    super('The file could not be stored for the chat.');
    this.name = 'AssistantFileError';
  }
}

type Clock = () => Date;

/**
 * Writes bytes produced on the server (a file read off the agent's computer, a
 * screenshot) through the same reserve → upload → validate path a browser
 * upload takes, and returns the identity the chat stores on the message.
 *
 * A failure at any step after the reservation releases the reservation, so a
 * half-written object never outlives the call that made it.
 */
export async function publishAssistantFile(
  input: PublishAssistantFileInput,
  dependencies: {
    clock?: Clock;
    repository?: CloudFileRepository;
    storage?: FileObjectStorage;
  } = {},
): Promise<PublishedAssistantFile> {
  const repository = dependencies.repository ?? cloudFileRepository;
  const storage = dependencies.storage ?? fileObjectStorage;
  const context = input.actorContext;

  const mimeType = normalizeMimeType(input.mimeType);
  const filename = sanitizeFilename(input.filename);
  const size = input.bytes.byteLength;

  if (size === 0 || size > MAX_PRIVATE_FILE_BYTES) throw new AssistantFileError();

  const fileId = createProductId();
  const request = {
    chatId: null,
    declaredByteSize: size,
    idempotencyKey: createProductId(),
    messageId: null,
    metadata: sanitizeMetadata(input.metadata),
    mimeType,
    originalFilename: filename,
    purpose: RESERVED_PURPOSE,
  };

  let reserved: Awaited<ReturnType<CloudFileRepository['reserve']>> | null = null;
  try {
    reserved = await repository.reserve(context, {
      ...request,
      fileId,
      requestHash: await computeCanonicalSha256(request),
      storageBucket: storage.bucket,
      storageObjectKey: `${context.workspaceId}/${fileId}`,
    });

    const uploading = await repository.beginUpload(context, reserved.id);
    await storage.writeObject(uploading, input.bytes, mimeType);

    const validating = await repository.beginValidation(context, reserved.id);
    let inspection: Awaited<ReturnType<FileObjectStorage['inspectUpload']>>;
    try {
      inspection = await storage.inspectUpload(validating);
    } catch (error) {
      await repository.rejectValidation(context, reserved.id).catch(() => undefined);
      throw error;
    }

    const ready = await repository.completeValidation(context, reserved.id, inspection);
    return {
      fileId: ready.id,
      mimeType: ready.mimeType,
      name: ready.originalFilename,
      size: ready.verifiedByteSize ?? inspection.byteSize,
    };
  } catch {
    if (reserved) {
      await repository.markDeleted(context, reserved.id).catch(() => undefined);
    }
    throw new AssistantFileError();
  }
}

function sanitizeFilename(value: string): string {
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const fallback = cleaned.length > 0 ? cleaned : 'file';
  return fallback.length > 255 ? fallback.slice(fallback.length - 255) : fallback;
}

function sanitizeMetadata(metadata: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!metadata) return {};
  const entries = Object.entries(metadata).filter(([, value]) => (
    typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
  ));
  return Object.fromEntries(entries);
}
