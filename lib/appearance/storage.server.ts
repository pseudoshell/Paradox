import 'server-only';

import { PRIVATE_FILE_BUCKET } from '@/lib/files/storage';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/** Uploads the replacement object; the caller swaps the row only after this succeeds. */
export async function putBackgroundObject(input: {
  bytes: ArrayBuffer;
  contentType: string;
  objectKey: string;
}): Promise<void> {
  const client = createSupabaseAdminClient();
  const { error } = await client.storage
    .from(PRIVATE_FILE_BUCKET)
    .upload(input.objectKey, input.bytes, {
      cacheControl: '31536000',
      contentType: input.contentType,
      upsert: true,
    });

  if (error) throw new Error(error.message);
}

/** Deletes an object the row no longer points at. Missing objects are fine. */
export async function deleteBackgroundObject(objectKey: string): Promise<void> {
  const client = createSupabaseAdminClient();
  const { data, error } = await client.storage.from(PRIVATE_FILE_BUCKET).remove([objectKey]);
  if (error || (Array.isArray(data) && data.length === 0)) {
    console.error(
      '[appearance] could not delete replaced background:',
      error?.message ?? `${objectKey} was not removed`,
    );
  }
}

/**
 * Removes every object in the person's background folder that the row does not
 * point at.
 *
 * Deleting the two keys the row replaced is the fast path, but it only covers
 * the swaps that completed: an upload that lands and then fails before the row
 * moves, a request the browser abandons, or a delete the storage API declines
 * all leave bytes behind with nothing referencing them. Sweeping the folder
 * makes the row the single source of truth instead of trusting every past
 * delete to have worked.
 */
export async function pruneBackgroundObjects(input: {
  actorId: string;
  keep: string[];
  workspaceId: string;
}): Promise<number> {
  const client = createSupabaseAdminClient();
  const prefix = `${input.workspaceId}/appearance/${input.actorId}`;
  const { data, error } = await client.storage
    .from(PRIVATE_FILE_BUCKET)
    .list(prefix, { limit: 100 });

  if (error) {
    console.error('[appearance] could not list background objects:', error.message);
    return 0;
  }

  const keep = new Set(input.keep);
  const stale = (data ?? [])
    .filter(entry => Boolean(entry.name))
    .map(entry => `${prefix}/${entry.name}`)
    .filter(path => !keep.has(path));

  if (stale.length === 0) return 0;

  const { error: removeError } = await client.storage
    .from(PRIVATE_FILE_BUCKET)
    .remove(stale);

  if (removeError) {
    console.error('[appearance] could not prune background objects:', removeError.message);
    return 0;
  }
  return stale.length;
}

export async function readBackgroundObject(
  objectKey: string,
): Promise<{ bytes: ArrayBuffer; contentType: string | null } | null> {
  const client = createSupabaseAdminClient();
  const { data, error } = await client.storage.from(PRIVATE_FILE_BUCKET).download(objectKey);
  if (error || !data) {
    if (error) console.error('[appearance] could not read background:', error.message);
    return null;
  }
  return { bytes: await data.arrayBuffer(), contentType: data.type || null };
}
