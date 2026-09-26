/**
 * Client-side asynchronous upload manager for direct-to-cloud attachments.
 * - Requests upload grant from /api/files/upload-grants
 * - Streams binary upload directly to Supabase Storage with live 0-100% progress
 * - Finalizes upload with SHA-256 checksum at /api/files/[fileId]/finalize
 * - Provides graceful local fallback for offline/ephemeral modes
 */

import type { AttachmentDescriptor } from './types';

export interface UploadProgressCallback {
  (progressPercent: number): void;
}

export interface UploadTaskResult {
  descriptor: AttachmentDescriptor;
  blob: Blob;
}

/**
 * Computes SHA-256 hex checksum using browser Web Crypto API.
 */
export async function computeSha256Hex(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Uploads a blob to Supabase storage with live progress updates.
 */
export function uploadBlobWithProgress(
  url: string,
  blob: Blob,
  mimeType: string,
  onProgress?: UploadProgressCallback,
): { promise: Promise<void>; abort: () => void } {
  const xhr = new XMLHttpRequest();

  const promise = new Promise<void>((resolve, reject) => {
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const percent = Math.round((event.loaded / event.total) * 100);
        onProgress(Math.min(percent, 99)); // Hold 99% until finalize
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`Direct storage upload failed with status ${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during storage upload'));
    xhr.onabort = () => reject(new Error('Upload cancelled'));

    xhr.open('PUT', url, true);
    xhr.setRequestHeader('Content-Type', mimeType);
    xhr.send(blob);
  });

  return {
    promise,
    abort: () => xhr.abort(),
  };
}

/**
 * Executes the complete direct-to-cloud upload lifecycle:
 * 1. Reserve grant
 * 2. Upload binary with progress tracking
 * 3. Finalize upload
 */
export async function executeCloudAttachmentUpload(options: {
  blob: Blob;
  filename: string;
  mimeType: string;
  chatId?: string | null;
  onProgress?: UploadProgressCallback;
}): Promise<AttachmentDescriptor> {
  const { blob, filename, mimeType, chatId, onProgress } = options;

  onProgress?.(5);

  // 1. Request upload grant
  const isValidChatUuid = typeof chatId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(chatId);
  const grantResponse = await fetch('/api/files/upload-grants', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chatId: isValidChatUuid ? chatId : null,
      declaredByteSize: blob.size,
      idempotencyKey: crypto.randomUUID(),
      mimeType,
      originalFilename: filename,
      purpose: isValidChatUuid ? 'chat-attachment' : 'library-document',
    }),
  });

  if (!grantResponse.ok) {
    throw new Error(`Failed to obtain upload grant: ${grantResponse.status}`);
  }

  const grantData = await grantResponse.json();
  const fileId = grantData.file.id;
  const signedUrl = grantData.signedUrl;

  onProgress?.(15);

  // 2. Upload binary directly to storage
  const uploadTask = uploadBlobWithProgress(signedUrl, blob, mimeType, (pct) => {
    // Scale upload progress between 15% and 90%
    const scaled = Math.round(15 + (pct * 75) / 100);
    onProgress?.(scaled);
  });

  await uploadTask.promise;

  onProgress?.(92);

  // 3. Compute checksum & finalize
  const checksumSha256 = await computeSha256Hex(blob);

  const finalizeResponse = await fetch(`/api/files/${encodeURIComponent(fileId)}/finalize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ checksumSha256 }),
  });

  if (!finalizeResponse.ok) {
    throw new Error(`Failed to finalize uploaded file: ${finalizeResponse.status}`);
  }

  onProgress?.(98);

  // 4. Request signed download grant so the descriptor has a valid https:// URL
  let downloadSignedUrl: string | undefined;
  try {
    const grantDownloadResponse = await fetch(`/api/files/${encodeURIComponent(fileId)}/download-grants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ disposition: 'inline' }),
    });
    if (grantDownloadResponse.ok) {
      const grantDownloadData = await grantDownloadResponse.json();
      if (typeof grantDownloadData.signedUrl === 'string') {
        downloadSignedUrl = grantDownloadData.signedUrl;
      }
    }
  } catch (grantErr) {
    console.warn('[UploadManager] Could not acquire inline download grant:', grantErr);
  }

  onProgress?.(100);

  const category = mimeType.startsWith('image/')
    ? 'image'
    : mimeType.startsWith('video/')
    ? 'video'
    : mimeType.startsWith('audio/')
    ? 'audio'
    : mimeType === 'application/pdf'
    ? 'pdf'
    : 'document';

  return {
    id: fileId,
    fileId,
    name: filename,
    size: blob.size,
    mimeType,
    category,
    storageObjectKey: grantData.objectKey,
    url: downloadSignedUrl,
  };
}
