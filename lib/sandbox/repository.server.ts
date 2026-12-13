import 'server-only';

import { z } from 'zod';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { ChatSandboxRecord } from './types';

const rowSchema = z.object({
  chat_id: z.string().uuid(),
  created_at: z.string(),
  id: z.string().uuid(),
  last_used_at: z.string(),
  machine_id: z.string(),
  status: z.enum(['active', 'deleted']),
  template: z.string(),
  updated_at: z.string(),
  workspace_id: z.string().uuid(),
});

function parseRow(value: unknown): ChatSandboxRecord {
  const row = rowSchema.parse(value);
  return {
    chatId: row.chat_id,
    createdAt: row.created_at,
    id: row.id,
    lastUsedAt: row.last_used_at,
    machineId: row.machine_id,
    status: row.status,
    template: row.template,
    updatedAt: row.updated_at,
    workspaceId: row.workspace_id,
  };
}

/**
 * The chat-to-machine mapping. One row per chat that has ever asked for a
 * computer; the row survives pauses so the next message reuses the machine.
 */
export class ChatSandboxRepository {
  async find(chatId: string): Promise<ChatSandboxRecord | null> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('chat_sandboxes')
      .select('*')
      .eq('chat_id', chatId)
      .maybeSingle();
    if (error) return null;
    if (!data) return null;
    try {
      const record = parseRow(data);
      return record.status === 'active' ? record : null;
    } catch {
      return null;
    }
  }

  async countActive(workspaceId: string): Promise<number> {
    const client = createSupabaseAdminClient();
    const { count, error } = await client
      .from('chat_sandboxes')
      .select('id', { count: 'exact', head: true })
      .eq('workspace_id', workspaceId)
      .eq('status', 'active');
    if (error) return Number.MAX_SAFE_INTEGER;
    return count ?? 0;
  }

  /**
   * Any active machine this workspace holds, whichever chat asked for it. A
   * workspace whose own plan allows one machine shares it across its chats.
   */
  async findForWorkspace(workspaceId: string): Promise<ChatSandboxRecord | null> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('chat_sandboxes')
      .select('*')
      .eq('workspace_id', workspaceId)
      .eq('status', 'active')
      .order('last_used_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    try {
      return parseRow(data);
    } catch {
      return null;
    }
  }

  async save(input: {
    actorId: string;
    chatId: string;
    machineId: string;
    template: string;
    workspaceId: string;
  }): Promise<ChatSandboxRecord | null> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('chat_sandboxes')
      .upsert(
        {
          chat_id: input.chatId,
          created_by_actor_id: input.actorId,
          last_used_at: new Date().toISOString(),
          machine_id: input.machineId,
          status: 'active',
          template: input.template,
          updated_at: new Date().toISOString(),
          workspace_id: input.workspaceId,
        },
        { onConflict: 'chat_id' },
      )
      .select('*')
      .maybeSingle();
    if (error || !data) return null;
    try {
      return parseRow(data);
    } catch {
      return null;
    }
  }

  async touch(chatId: string): Promise<void> {
    const client = createSupabaseAdminClient();
    await client
      .from('chat_sandboxes')
      .update({ last_used_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('chat_id', chatId);
  }

  async retire(chatId: string): Promise<void> {
    const client = createSupabaseAdminClient();
    await client
      .from('chat_sandboxes')
      .update({ status: 'deleted', updated_at: new Date().toISOString() })
      .eq('chat_id', chatId);
  }
}

export const chatSandboxRepository = new ChatSandboxRepository();
