import 'server-only';

import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';
import type { RunActorScope } from '@/lib/runs/repository';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const rowSchema = z.object({
  attachment_descriptors: z.array(z.record(z.string(), z.unknown())),
  author_actor_id: z.string().uuid().nullable(),
  chat_id: z.string().uuid(),
  completed_at: z.string().nullable(),
  content: z.string(),
  created_at: z.string(),
  error_code: z.string().nullable(),
  error_message: z.string().nullable(),
  id: z.string().uuid(),
  position: z.number().int().nonnegative(),
  role: z.enum(['user', 'assistant', 'system', 'tool']),
  source_descriptors: z.array(z.record(z.string(), z.unknown())),
  status: z.enum(['accepted', 'streaming', 'completed', 'failed', 'cancelled']),
  updated_at: z.string(),
  workspace_id: z.string().uuid(),
});

export interface ResearchContextMessage {
  content: string;
  id: ProductId;
  role: 'assistant' | 'system' | 'tool' | 'user';
}

export interface ResearchContextRepository {
  listMessages(
    scope: RunActorScope,
    runId: ProductId,
    limit: number,
  ): Promise<ResearchContextMessage[]>;
}

export class SupabaseResearchContextRepository
implements ResearchContextRepository {
  async listMessages(
    scope: RunActorScope,
    runId: ProductId,
    limit: number,
  ): Promise<ResearchContextMessage[]> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('research_execution_messages', {
      target_actor_id: scope.actorId,
      target_limit: limit,
      target_run_id: runId,
      target_workspace_id: scope.workspaceId,
    });
    if (error || !data) throw new ResearchContextUnavailableError();
    try {
      return data.map((value) => {
        const row = rowSchema.parse(value);
        return {
          content: row.content,
          id: row.id as ProductId,
          role: row.role,
        };
      });
    } catch {
      throw new ResearchContextUnavailableError();
    }
  }
}

export class ResearchContextUnavailableError extends Error {
  readonly code = 'RESEARCH_CONTEXT_UNAVAILABLE';
  readonly retryable = true;

  constructor() {
    super('The authoritative research context is unavailable.');
    this.name = 'ResearchContextUnavailableError';
  }
}

export const researchContextRepository =
  new SupabaseResearchContextRepository();
