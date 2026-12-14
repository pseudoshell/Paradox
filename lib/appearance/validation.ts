import {
  BACKGROUND_IMAGE_MIME_TYPES,
  MAX_BACKGROUND_BYTES,
  type BackgroundImageMimeType,
} from './types.ts';

const EXTENSIONS: Record<BackgroundImageMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** A declared type arrives from the browser, so it is narrowed before use. */
export function normalizeBackgroundMime(value: unknown): BackgroundImageMimeType | null {
  if (typeof value !== 'string') return null;
  const normalized = value.split(';')[0]?.trim().toLowerCase();
  return BACKGROUND_IMAGE_MIME_TYPES.find(type => type === normalized) ?? null;
}

export function backgroundExtension(mimeType: BackgroundImageMimeType): string {
  return EXTENSIONS[mimeType];
}

/**
 * The background lives under the person who set it, inside their workspace
 * prefix, so the object can be found and deleted without a directory listing.
 */
export function backgroundObjectKey(input: {
  actorId: string;
  mimeType: BackgroundImageMimeType;
  nonce: string;
  workspaceId: string;
}): string {
  return `${input.workspaceId}/appearance/${input.actorId}/${input.nonce}.${backgroundExtension(input.mimeType)}`;
}

export function validateBackgroundUpload(input: {
  byteSize: number;
  mimeType: unknown;
}): { error: string } | { mimeType: BackgroundImageMimeType } {
  const mimeType = normalizeBackgroundMime(input.mimeType);
  if (!mimeType) {
    return { error: 'Choose a JPEG, PNG, or WebP image.' };
  }
  if (!Number.isFinite(input.byteSize) || input.byteSize <= 0) {
    return { error: 'That image is empty.' };
  }
  if (input.byteSize > MAX_BACKGROUND_BYTES) {
    return { error: 'That image is larger than 8 MB. Choose a smaller one.' };
  }
  return { mimeType };
}
