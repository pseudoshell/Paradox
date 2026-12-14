import type { AppearanceState, StoredBackground } from './types.ts';

/**
 * What the browser needs: a versioned URL to paint and nothing about where the
 * bytes live. The version comes from the row's timestamp, so a replacement is a
 * new URL and every device drops the old image on its next read.
 */
export function toAppearanceState(row: StoredBackground | null): AppearanceState {
  if (!row) return { background: null };

  const parsed = Date.parse(row.updatedAt);
  const versionParam = Number.isNaN(parsed) ? encodeURIComponent(row.updatedAt) : parsed;
  return {
    background: {
      byteSize: row.byteSize,
      mimeType: row.mimeType,
      opacity: row.opacity,
      updatedAt: row.updatedAt,
      urls: {
        dark: `/api/appearance/background?variant=dark&v=${versionParam}`,
        light: `/api/appearance/background?variant=light&v=${versionParam}`,
      },
    },
  };
}
