import {
  parseArtifactReferences,
  serializeArtifactReference,
} from '../artifacts/reference.ts';
import {
  SHARED_CHAT_MAX_ARTIFACT_CHARS,
  SHARED_CHAT_MAX_ARTIFACTS,
  type SharedChatArtifact,
  type SharedChatArtifactKind,
  type SharedChatMessage,
} from './types.ts';

/**
 * A document row as the share reader needs it. The chat and snapshot bounds are
 * applied in the query, so anything that reaches this shape already belongs to
 * the published conversation.
 */
export interface ShareableArtifactRecord {
  /** The document's own metadata, carried across when a reader keeps a copy. */
  artifactMetadata: Record<string, unknown>;
  id: string;
  kind: SharedChatArtifactKind;
  markdown: string;
  sourceMessageId: string | null;
  sources: Record<string, unknown>[];
  status: 'cancelled' | 'complete' | 'failed' | 'streaming';
  title: string;
  versionMetadata: Record<string, unknown>;
}

/**
 * Repoints the references inside a copied transcript at the copied documents,
 * so a fork opens its own rows instead of reaching back into the original chat.
 */
export function rewriteArtifactReferences(
  content: string,
  replacements: Map<string, string>,
): string {
  let next = content;
  for (const from of Array.from(replacements.keys())) {
    const to = replacements.get(from);
    if (!to || from === to) continue;
    const marker = serializeArtifactReference(from);
    if (!next.includes(marker)) continue;
    next = next.split(marker).join(serializeArtifactReference(to));
  }
  return next;
}

const ARTIFACT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The artifacts the frozen turns point at, in the order the turns mention them.
 * Only identifiers that could name a stored document are kept: a message is
 * content, and a reference that is not an id would otherwise turn the whole
 * page into a failed query.
 */
export function collectReferencedArtifactIds(messages: SharedChatMessage[]): string[] {
  const ids = new Set<string>();
  for (const message of messages) {
    for (const id of parseArtifactReferences(message.content).artifactIds) {
      if (ARTIFACT_ID_PATTERN.test(id)) ids.add(id);
    }
  }
  return Array.from(ids);
}

/**
 * Puts each resolved document back on the turn that produced it. A turn can
 * name its documents inline, and older turns record only the message that wrote
 * them, so a record is placed by reference first and by source message second.
 *
 * The snapshot caps how much a page can carry: documents past the count limit,
 * or with no text to read, are dropped rather than shown as empty cards.
 */
export function groupArtifactsByMessage(input: {
  messages: SharedChatMessage[];
  records: ShareableArtifactRecord[];
}): Record<string, SharedChatArtifact[]> {
  const byId = new Map<string, ShareableArtifactRecord>();
  for (const record of input.records) {
    if (!record.markdown.trim()) continue;
    byId.set(record.id, record);
  }

  const used = new Set<string>();
  const grouped: Record<string, SharedChatArtifact[]> = {};
  let total = 0;

  const push = (messageId: string, record: ShareableArtifactRecord) => {
    if (used.has(record.id) || total >= SHARED_CHAT_MAX_ARTIFACTS) return;
    used.add(record.id);
    total += 1;
    const list = (grouped[messageId] ??= []);
    list.push(toArtifact(record));
  };

  for (const message of input.messages) {
    for (const artifactId of parseArtifactReferences(message.content).artifactIds) {
      const record = byId.get(artifactId);
      if (record) push(message.id, record);
    }
  }

  for (const message of input.messages) {
    for (const id of Array.from(byId.keys())) {
      const record = byId.get(id);
      if (record && record.sourceMessageId === message.id) push(message.id, record);
    }
  }

  return grouped;
}

function toArtifact(record: ShareableArtifactRecord): SharedChatArtifact {
  return {
    id: record.id,
    kind: record.kind,
    markdown: record.markdown.slice(0, SHARED_CHAT_MAX_ARTIFACT_CHARS),
    sources: record.sources,
    title: record.title,
  };
}
