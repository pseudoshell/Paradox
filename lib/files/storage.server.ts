import 'server-only';

import { createHash } from 'node:crypto';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { parseSupabaseAdminEnvironment } from '@/lib/supabase/admin-env';
import {
  assertCleanupTarget,
  assertDownloadTarget,
  assertUploadTarget,
  assertValidationTarget,
  FileStorageError,
  MAX_PRIVATE_FILE_BYTES,
  PRIVATE_FILE_BUCKET,
  SIGNED_DOWNLOAD_TTL_SECONDS,
  type FileObjectStorage,
  type StorageUploadCapability,
} from './storage';
import type {
  CloudFileRecord,
  FileCleanupJob,
  FileDownloadPolicy,
  StorageDownloadCapability,
  StoredFileInspection,
} from './types';

const STORAGE_READ_TIMEOUT_MS = 30_000;
const STORAGE_WRITE_TIMEOUT_MS = 60_000;
const STORAGE_METADATA_TIMEOUT_MS = 10_000;

export class SupabaseFileObjectStorage implements FileObjectStorage {
  readonly bucket = PRIVATE_FILE_BUCKET;

  async deleteObject(job: FileCleanupJob): Promise<void> {
    assertCleanupTarget(job, this.bucket);
    try {
      const storage = createSupabaseAdminClient().storage.from(this.bucket);
      const { error } = await withTimeout(
        storage.remove([job.storageObjectKey]),
        STORAGE_METADATA_TIMEOUT_MS,
      );
      if (error) throw new FileStorageError();

      const { data: exists } = await withTimeout(
        storage.exists(job.storageObjectKey),
        STORAGE_METADATA_TIMEOUT_MS,
      );
      if (exists !== false) throw new FileStorageError();
    } catch (error) {
      if (error instanceof FileStorageError) throw error;
      throw new FileStorageError();
    }
  }

  async createDownloadCapability(
    file: CloudFileRecord,
    policy: FileDownloadPolicy,
  ): Promise<StorageDownloadCapability> {
    assertDownloadTarget(file, this.bucket);

    const client = createSupabaseAdminClient();
    const options = policy.disposition === 'attachment'
      ? { download: policy.filename }
      : undefined;
    const { data, error } = await withTimeout(
      client.storage
        .from(this.bucket)
        .createSignedUrl(
          file.storageObjectKey,
          SIGNED_DOWNLOAD_TTL_SECONDS,
          options,
        ),
      STORAGE_METADATA_TIMEOUT_MS,
    );
    if (error || !data) throw new FileStorageError();

    const signedUrl = validateDownloadUrl(
      data.signedUrl,
      file,
      policy,
    );
    return { signedUrl };
  }

  async createUploadCapability(
    file: CloudFileRecord,
  ): Promise<StorageUploadCapability> {
    assertUploadTarget(file, this.bucket);

    const client = createSupabaseAdminClient();
    const { data, error } = await withTimeout(
      client.storage
        .from(this.bucket)
        .createSignedUploadUrl(file.storageObjectKey, { upsert: false }),
      STORAGE_METADATA_TIMEOUT_MS,
    );

    if (error || !data || data.path !== file.storageObjectKey) {
      throw new FileStorageError();
    }

    return {
      path: data.path,
      signedUrl: data.signedUrl,
      token: data.token,
    };
  }

  async writeObject(
    file: CloudFileRecord,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<void> {
    assertUploadTarget(file, this.bucket);
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_PRIVATE_FILE_BYTES) {
      throw new FileStorageError();
    }

    try {
      const capability = await this.createUploadCapability(file);
      const { error } = await withTimeout(
        createSupabaseAdminClient()
          .storage.from(this.bucket)
          .uploadToSignedUrl(capability.path, capability.token, bytes, { contentType }),
        STORAGE_WRITE_TIMEOUT_MS,
      );
      if (error) throw new FileStorageError();
    } catch (error) {
      if (error instanceof FileStorageError) throw error;
      throw new FileStorageError();
    }
  }

  async inspectUpload(file: CloudFileRecord): Promise<StoredFileInspection> {
    assertValidationTarget(file, this.bucket);

    try {
      const client = createSupabaseAdminClient();
      const { data, error } = await withTimeout(
        client.storage.from(this.bucket).info(file.storageObjectKey),
        STORAGE_METADATA_TIMEOUT_MS,
      );
      if (
        error ||
        !data ||
        data.bucketId !== this.bucket ||
        data.name !== file.storageObjectKey ||
        !Number.isSafeInteger(data.size) ||
        typeof data.contentType !== 'string'
      ) {
        throw new FileStorageError();
      }

      const { byteSize, checksumSha256 } = await hashStoredObject(
        this.bucket,
        file.storageObjectKey,
      );
      if (byteSize !== data.size) throw new FileStorageError();

      return {
        byteSize,
        checksumSha256,
        mimeType: data.contentType.toLowerCase(),
      };
    } catch (error) {
      if (error instanceof FileStorageError) throw error;
      throw new FileStorageError();
    }
  }
}

export const fileObjectStorage = new SupabaseFileObjectStorage();

async function hashStoredObject(
  bucket: string,
  objectKey: string,
): Promise<{ byteSize: number; checksumSha256: string }> {
  const { secretKey, url } = parseSupabaseAdminEnvironment({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
  });
  const encodedPath = [bucket, ...objectKey.split('/')]
    .map(encodeURIComponent)
    .join('/');
  const response = await fetch(
    `${url}/storage/v1/object/authenticated/${encodedPath}`,
    {
      cache: 'no-store',
      headers: {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
      },
      signal: AbortSignal.timeout(STORAGE_READ_TIMEOUT_MS),
    },
  );
  if (!response.ok || !response.body) throw new FileStorageError();

  const hash = createHash('sha256');
  const reader = response.body.getReader();
  let byteSize = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteSize += value.byteLength;
      if (byteSize > MAX_PRIVATE_FILE_BYTES) {
        await reader.cancel();
        throw new FileStorageError();
      }
      hash.update(value);
    }
  } finally {
    reader.releaseLock();
  }

  return { byteSize, checksumSha256: hash.digest('hex') };
}

async function withTimeout<Value>(
  operation: Promise<Value>,
  timeoutMs: number,
): Promise<Value> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new FileStorageError()), timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function validateDownloadUrl(
  value: string,
  file: CloudFileRecord,
  policy: FileDownloadPolicy,
): string {
  try {
    const signedUrl = new URL(value);
    const { url } = parseSupabaseAdminEnvironment({
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    });
    const projectUrl = new URL(url);
    const expectedPath = `/storage/v1/object/sign/${file.storageBucket}/${file.storageObjectKey}`;
    if (
      signedUrl.protocol !== 'https:' ||
      signedUrl.host !== projectUrl.host ||
      decodeURIComponent(signedUrl.pathname) !== expectedPath ||
      !signedUrl.searchParams.get('token') ||
      (
        policy.disposition === 'attachment' &&
        signedUrl.searchParams.get('download') !== policy.filename
      ) ||
      (
        policy.disposition === 'inline' &&
        signedUrl.searchParams.has('download')
      )
    ) {
      throw new FileStorageError();
    }
    return signedUrl.toString();
  } catch (error) {
    if (error instanceof FileStorageError) throw error;
    throw new FileStorageError();
  }
}
