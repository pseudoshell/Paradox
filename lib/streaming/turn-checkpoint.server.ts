import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { CHECKPOINT_STALE_AFTER_MS, type TurnCheckpoint } from './turn-checkpoint.ts';

export { CHECKPOINT_STALE_AFTER_MS, isCheckpointStale } from './turn-checkpoint.ts';
export type { TurnCheckpoint } from './turn-checkpoint.ts';

export class TurnCheckpointRepository {
  async begin(input: {
    chatId: string;
    workspaceId: string;
    actorId: string;
    streamId: string;
    modelId?: string | null;
  }): Promise<void> {
    const client = createSupabaseAdminClient();
    const now = new Date().toISOString();
    const { error } = await client.from('turn_checkpoints').upsert(
      {
        chat_id: input.chatId,
        workspace_id: input.workspaceId,
        actor_id: input.actorId,
        stream_id: input.streamId,
        model_id: input.modelId ?? null,
        content: '',
        created_at: now,
        updated_at: now,
      },
      { onConflict: 'chat_id' },
    );
    if (error) throw new Error(`Failed to open a turn checkpoint: ${error.message}`);
  }

  async save(chatId: string, streamId: string, content: string): Promise<void> {
    const client = createSupabaseAdminClient();
    const { error } = await client
      .from('turn_checkpoints')
      .update({ content, updated_at: new Date().toISOString() })
      // Only the turn that owns the row may advance it; a superseded turn must
      // not write over the answer its replacement is producing.
      .eq('chat_id', chatId)
      .eq('stream_id', streamId);
    if (error) throw new Error(`Failed to save a turn checkpoint: ${error.message}`);
  }

  async clear(chatId: string, streamId: string): Promise<void> {
    const client = createSupabaseAdminClient();
    const { error } = await client
      .from('turn_checkpoints')
      .delete()
      .eq('chat_id', chatId)
      .eq('stream_id', streamId);
    if (error) throw new Error(`Failed to clear a turn checkpoint: ${error.message}`);
  }

  async read(chatId: string): Promise<TurnCheckpoint | null> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('turn_checkpoints')
      .select('chat_id, workspace_id, actor_id, stream_id, model_id, content, updated_at')
      .eq('chat_id', chatId)
      .maybeSingle();
    if (error) throw new Error(`Failed to read a turn checkpoint: ${error.message}`);
    if (!data) return null;
    return {
      chatId: data.chat_id,
      workspaceId: data.workspace_id,
      actorId: data.actor_id,
      streamId: data.stream_id,
      modelId: data.model_id ?? null,
      content: data.content ?? '',
      updatedAt: data.updated_at,
    };
  }

  async listOlderThan(cutoffIso: string, limit = 20): Promise<TurnCheckpoint[]> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('turn_checkpoints')
      .select('chat_id, workspace_id, actor_id, stream_id, model_id, content, updated_at')
      .lt('updated_at', cutoffIso)
      .order('updated_at', { ascending: true })
      .limit(limit);
    if (error) throw new Error(`Failed to list stale checkpoints: ${error.message}`);
    return (data ?? []).map((row) => ({
      chatId: row.chat_id,
      workspaceId: row.workspace_id,
      actorId: row.actor_id,
      streamId: row.stream_id,
      modelId: row.model_id ?? null,
      content: row.content ?? '',
      updatedAt: row.updated_at,
    }));
  }
}

export const turnCheckpointRepository = new TurnCheckpointRepository();
