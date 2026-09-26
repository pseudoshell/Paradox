/**
 * On-demand Cloud Media Loader
 * Scalable media resolution: Media binaries live strictly in Supabase Storage.
 * Signed download grants are requested on-demand only when a user clicks to view media.
 * URLs are cached in-memory for 50 minutes to avoid redundant network round-trips.
 */

import type { AttachmentDescriptor } from './types';

interface CachedGrant {
  url: string;
  expiresAt: number; // Unix timestamp in ms
}

const CACHE_TTL_MS = 50 * 60 * 1000; // 50 minutes (server grants expire at 60 minutes)
const grantCache = new Map<string, CachedGrant>();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val?: string | null): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val);
}

/**
 * Resolves a first-party, session-authenticated streaming URL for a cloud file.
 * Returns /api/files/[fileId], which enforces cookie-based session and workspace
 * authorization before streaming the binary from Supabase Storage.
 */
export async function fetchMediaViewUrl(fileId: string): Promise<string> {
  return `/api/files/${encodeURIComponent(fileId)}`;
}

/**
 * Resolves a displayable/playable URL for any attachment descriptor.
 * - If the descriptor already has a usable ephemeral URL (incognito data URL or blob URL), returns it immediately.
 * - If the descriptor is backed by a cloud file ID, returns the first-party /api/files/[fileId] endpoint.
 * - If it has an external HTTP/HTTPS URL, returns it.
 */
export async function resolveMediaUrl(
  attachment: Partial<AttachmentDescriptor> & { fileId?: string; id?: string; url?: string }
): Promise<string> {
  // If we have an ephemeral data URL or blob URL (incognito or local unsaved session), return directly
  if (
    attachment.url &&
    (attachment.url.startsWith('data:') || attachment.url.startsWith('blob:'))
  ) {
    return attachment.url;
  }

  // Resolve cloud file ID to our first-party session-authenticated streaming route
  const fileId =
    attachment.fileId ||
    (isUuid(attachment.id) ? attachment.id : undefined);

  if (fileId) {
    return fetchMediaViewUrl(fileId);
  }

  // Fall back to direct external url if present
  if (
    attachment.url &&
    (attachment.url.startsWith('https://') || attachment.url.startsWith('http://'))
  ) {
    return attachment.url;
  }

  throw new Error('This attachment does not have an associated cloud file ID or viewable URL.');
}
