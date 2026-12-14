import 'server-only';

import { cloudArtifactPersistenceService } from '@/lib/artifacts/cloud/service.server';
import { parseArtifactReferences } from '@/lib/artifacts/reference';
import type { ActorContext } from '@/lib/auth/context';
import { createProductId, type ProductId } from '@/lib/cloud/ids';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  rewriteArtifactReferences,
  type ShareableArtifactRecord,
} from './artifacts';
import { chatShareRepository } from './repository.server';
import { SHARED_CHAT_MAX_ARTIFACTS } from './types';

interface ForkArtifactInput {
  context: ActorContext;
  /** Source message id → message id in the fork. */
  messageIdMap: Map<string, string>;
  sourceChatId: ProductId;
  sourceMessageIds: string[];
  sourceWorkspaceId: ProductId;
  targetChatId: ProductId;
}

export interface ForkArtifactResult {
  copied: number;
  skipped: number;
}

const ARTIFACT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Brings a shared chat's documents along when a reader continues it.
 *
 * The transcript is copied with its artifact references intact, so the copy
 * would otherwise point at rows that live in the author's workspace and stay
 * invisible to the reader. Each document is written into the reader's own chat
 * and the references are repointed at those rows, which is also what puts them
 * in their artifact library.
 *
 * A document that fails to copy is skipped: a chat missing one report still
 * reads, which is why a fork is never failed from here.
 */
export async function copySharedArtifactsIntoFork(
  input: ForkArtifactInput,
): Promise<ForkArtifactResult> {
  if (input.messageIdMap.size === 0) return { copied: 0, skipped: 0 };

  const client = createSupabaseAdminClient();
  const { data, error } = await client
    .from('messages')
    .select('id, content')
    .eq('workspace_id', input.sourceWorkspaceId)
    .eq('chat_id', input.sourceChatId)
    .in('id', input.sourceMessageIds);

  if (error) {
    console.error('[share] fork could not read source messages:', error.message);
    return { copied: 0, skipped: 0 };
  }

  const contentBySourceId = new Map<string, string>();
  const referenced = new Set<string>();
  const referencedBySource = new Map<string, string[]>();

  for (const row of data ?? []) {
    const content = String(row.content ?? '');
    contentBySourceId.set(String(row.id), content);
    const ids = parseArtifactReferences(content).artifactIds.filter(id =>
      ARTIFACT_ID_PATTERN.test(id),
    );
    if (ids.length === 0) continue;
    referencedBySource.set(String(row.id), ids);
    for (const id of ids) referenced.add(id);
  }

  if (referenced.size === 0) return { copied: 0, skipped: 0 };

  const records = await chatShareRepository.readShareableArtifacts({
    artifactIds: Array.from(referenced).slice(0, SHARED_CHAT_MAX_ARTIFACTS),
    capturedAt: new Date().toISOString(),
    chatId: input.sourceChatId,
    messageIds: input.sourceMessageIds,
  });

  const replacements = new Map<string, string>();
  let skipped = 0;

  for (const record of records) {
    try {
      const bundle = await cloudArtifactPersistenceService.create(
        buildCopyRequest(record, input, referencedBySource),
        input.context,
      );
      replacements.set(record.id, String(bundle.artifact.id));
    } catch (cause) {
      skipped += 1;
      console.error('[share] fork could not copy artifact:', cause);
    }
  }

  if (replacements.size === 0) return { copied: 0, skipped };

  for (const [sourceMessageId, forkMessageId] of Array.from(input.messageIdMap.entries())) {
    const content = contentBySourceId.get(sourceMessageId);
    if (!content) continue;
    const next = rewriteArtifactReferences(content, replacements);
    if (next === content) continue;

    const { error: updateError } = await client
      .from('messages')
      .update({ content: next })
      .eq('workspace_id', input.context.workspaceId)
      .eq('chat_id', input.targetChatId)
      .eq('id', forkMessageId);

    if (updateError) {
      console.error('[share] fork could not repoint artifact references:', updateError.message);
    }
  }

  return { copied: replacements.size, skipped };
}

/**
 * The copy's source message: the one that wrote the document when the row says
 * so, otherwise the first turn in the transcript that named it. Both are
 * mapped to the fork's own message ids.
 */
function sourceMessageFor(
  record: ShareableArtifactRecord,
  input: ForkArtifactInput,
  referencedBySource: Map<string, string[]>,
): ProductId | null {
  if (record.sourceMessageId && input.messageIdMap.has(record.sourceMessageId)) {
    return (input.messageIdMap.get(record.sourceMessageId) as ProductId) ?? null;
  }
  for (const sourceMessageId of Array.from(input.messageIdMap.keys())) {
    if ((referencedBySource.get(sourceMessageId) ?? []).includes(record.id)) {
      return (input.messageIdMap.get(sourceMessageId) as ProductId) ?? null;
    }
  }
  return null;
}

function buildCopyRequest(
  record: ShareableArtifactRecord,
  input: ForkArtifactInput,
  referencedBySource: Map<string, string[]>,
) {
  return {
    artifactMetadata: record.artifactMetadata,
    chatId: input.targetChatId,
    content: record.markdown,
    contentFormat: 'markdown',
    idempotencyKey: createProductId(),
    kind: record.kind,
    sourceMessageId: sourceMessageFor(record, input, referencedBySource),
    sourceRunId: null,
    status: record.status === 'streaming' ? ('complete' as const) : record.status,
    title: record.title,
    versionMetadata: record.versionMetadata,
  };
}
