export interface AppearanceBackground {
  byteSize: number;
  mimeType: string;
  /** The opacity this image can take in each theme, from its own pixels. */
  opacity: { dark: number; light: number };
  updatedAt: string;
  /** Versioned first-party URLs, one rendition per theme, safe to cache forever. */
  urls: { dark: string; light: string };
}

export interface AppearanceState {
  background: AppearanceBackground | null;
}

export interface StoredBackground {
  actorId: string;
  byteSize: number;
  mimeType: string;
  objectKey: string;
  objectKeyLight: string;
  opacity: { dark: number; light: number };
  updatedAt: string;
  workspaceId: string;
}

export const BACKGROUND_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type BackgroundImageMimeType = (typeof BACKGROUND_IMAGE_MIME_TYPES)[number];

/** A background is decoration, so it stays far below the file upload ceiling. */
export const MAX_BACKGROUND_BYTES = 8 * 1024 * 1024;
export const MAX_BACKGROUND_EDGE_PX = 1920;

/** Used until an upload has measured the image, and for rows written before it. */
export const DEFAULT_BACKGROUND_OPACITY = { dark: 0.85, light: 0.5 } as const;
