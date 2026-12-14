import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { DEFAULT_BACKGROUND_OPACITY } from './types';
import type { StoredBackground } from './types';

interface AppearanceRow {
  actor_id: string;
  background_byte_size: number | null;
  background_mime_type: string | null;
  background_object_key: string | null;
  background_object_key_light: string | null;
  background_opacity_dark: number | null;
  background_opacity_light: number | null;
  background_updated_at: string | null;
  workspace_id: string;
}

function fraction(value: number | null, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value / 100));
}

function toStoredBackground(row: AppearanceRow): StoredBackground | null {
  if (!row.background_object_key || !row.background_mime_type || !row.background_updated_at) {
    return null;
  }
  return {
    actorId: row.actor_id,
    byteSize: row.background_byte_size ?? 0,
    mimeType: row.background_mime_type,
    objectKey: row.background_object_key,
    objectKeyLight: row.background_object_key_light ?? row.background_object_key,
    opacity: {
      dark: fraction(row.background_opacity_dark, DEFAULT_BACKGROUND_OPACITY.dark),
      light: fraction(row.background_opacity_light, DEFAULT_BACKGROUND_OPACITY.light),
    },
    updatedAt: row.background_updated_at,
    workspaceId: row.workspace_id,
  };
}

export async function readBackground(input: {
  actorId: string;
  workspaceId: string;
}): Promise<StoredBackground | null> {
  const client = createSupabaseAdminClient();
  const { data, error } = await client
    .from('actor_appearance')
    .select('actor_id, workspace_id, background_object_key, background_object_key_light, background_mime_type, background_byte_size, background_opacity_light, background_opacity_dark, background_updated_at')
    .eq('actor_id', input.actorId)
    .eq('workspace_id', input.workspaceId)
    .maybeSingle();

  if (error) {
    console.error('[appearance] could not read background:', error.message);
    return null;
  }
  return data ? toStoredBackground(data as AppearanceRow) : null;
}

/**
 * Points the row at a new object and hands back the key it replaced, so the
 * caller can delete that object once the new one is safely in place.
 */
export async function writeBackground(input: {
  actorId: string;
  byteSize: number;
  mimeType: string;
  objectKey: string;
  objectKeyLight: string;
  opacity: { dark: number; light: number };
  updatedAt: string;
  workspaceId: string;
}): Promise<{ previousObjectKeys: string[] }> {
  const client = createSupabaseAdminClient();
  const previous = await readBackground(input);

  const { error } = await client
    .from('actor_appearance')
    .upsert(
      {
        actor_id: input.actorId,
        background_byte_size: input.byteSize,
        background_mime_type: input.mimeType,
        background_object_key: input.objectKey,
        background_object_key_light: input.objectKeyLight,
        background_opacity_dark: Math.round(input.opacity.dark * 100),
        background_opacity_light: Math.round(input.opacity.light * 100),
        background_updated_at: input.updatedAt,
        updated_at: new Date().toISOString(),
        workspace_id: input.workspaceId,
      },
      { onConflict: 'actor_id' },
    );

  if (error) throw new Error(error.message);
  return {
    previousObjectKeys: previous
      ? Array.from(new Set([previous.objectKey, previous.objectKeyLight]))
      : [],
  };
}

/** Clears the row and returns the object the caller must delete. */
export async function clearBackground(input: {
  actorId: string;
  workspaceId: string;
}): Promise<{ previousObjectKeys: string[] }> {
  const client = createSupabaseAdminClient();
  const previous = await readBackground(input);

  const { error } = await client
    .from('actor_appearance')
    .update({
      background_byte_size: null,
      background_mime_type: null,
      background_object_key: null,
      background_object_key_light: null,
      background_opacity_dark: null,
      background_opacity_light: null,
      background_updated_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('actor_id', input.actorId)
    .eq('workspace_id', input.workspaceId);

  if (error) throw new Error(error.message);
  return {
    previousObjectKeys: previous
      ? Array.from(new Set([previous.objectKey, previous.objectKeyLight]))
      : [],
  };
}
