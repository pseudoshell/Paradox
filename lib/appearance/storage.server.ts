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
  const { error } = await client.storage.from(PRIVATE_FILE_BUCKET).remove([objectKey]);
  if (error) {
    console.error('[appearance] could not delete replaced background:', error.message);
  }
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
