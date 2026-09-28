import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import type { ChatRequestMessage } from '@/app/api/chat/_lib/types';
import { chatMessageRepository } from './repository.server';
import { streamLogger } from '@/lib/streaming/stream-logger';

export interface HydrateConversationContextOptions {
  chatId?: string | null;
  incomingMessages: ChatRequestMessage[];
  isTemporary?: boolean;
  context?: ActorContext;
  maxHistoricalMessages?: number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ARTIFACT_REPORT_REGEX = /<artifact-report\s+status="(?:started|completed|failed)"\s*\/>/g;
const RESEARCH_TIME_REGEX = /<researchTime>[\d\.]+<\/researchTime>/g;
const THINKING_TIME_REGEX = /<thinkingTime>[\d\.]+<\/thinkingTime>/g;
const RESEARCH_BLOCKS_REGEX = /```deepresearch[\s\S]*?```/g;
const RESEARCH_STEPS_REGEX = /<research-step[\s\S]*?\/>/g;
const THINK_BLOCK_REGEX = /<think>[\s\S]*?<\/think>/g;

/**
 * Strips raw internal reasoning and transport telemetry from older assistant turns
 * to conserve model context window tokens without degrading semantic history.
 */
function pruneInternalAssistantTags(content: string): string {
  if (!content) return '';
  let cleaned = content
    .replace(ARTIFACT_REPORT_REGEX, '')
    .replace(RESEARCH_TIME_REGEX, '')
    .replace(THINKING_TIME_REGEX, '')
    .replace(RESEARCH_BLOCKS_REGEX, '')
    .replace(RESEARCH_STEPS_REGEX, '');

  if (cleaned.includes('</think>')) {
    cleaned = cleaned.replace(THINK_BLOCK_REGEX, '').trim();
  }
  return cleaned;
}

/**
 * Hydrates complete, authoritative conversation history from Supabase for persistent chats.
 * 
 * Production Guarantees:
 * 1. Solves UI Pagination Context Starvation: The frontend only mounts recent turns (e.g. 20)
 *    for DOM performance. The server hydrates the FULL conversation (up to 200 turns)
 *    so the model has complete conversational memory regardless of user scroll position.
 * 2. Privacy & Ephemeral Safety: Temporary/Incognito chats bypass database lookups entirely.
 * 3. Graceful Fallback: If cloud fetch fails or returns empty, seamlessly uses incoming messages.
 * 4. Deduplication: Ensures the latest incoming user prompt is never duplicated if already saved.
 */
export async function hydrateConversationContext(
  options: HydrateConversationContextOptions,
): Promise<ChatRequestMessage[]> {
  const {
    chatId,
    incomingMessages = [],
    isTemporary = false,
    context,
    maxHistoricalMessages = 200,
  } = options;

  // Ephemeral, incognito, or unauthenticated/chatless turns use incoming client messages directly
  if (isTemporary || !chatId || !context || !UUID_REGEX.test(chatId)) {
    return incomingMessages;
  }

  try {
    const page = await chatMessageRepository.listMessages(context, {
      chatId: chatId as unknown as ProductId,
      direction: 'backward',
      beforePosition: null,
      limit: Math.min(Math.max(maxHistoricalMessages, 1), 200),
    });

    if (!page.items || page.items.length === 0) {
      return incomingMessages;
    }

    const cloudMessages = page.items;
    const mappedCloud: ChatRequestMessage[] = cloudMessages.map((item, index) => {
      const isLastTwoItems = index >= cloudMessages.length - 2;
      const content = item.role === 'assistant' && !isLastTwoItems
        ? pruneInternalAssistantTags(item.content)
        : (item.content || '');

      return {
        id: item.id,
        role: item.role,
        content,
        attachments: item.attachmentDescriptors as any,
      };
    });

    // Find the latest user prompt from incoming request
    const latestIncomingUser = [...incomingMessages].reverse().find((m) => m.role === 'user');
    if (!latestIncomingUser) {
      return mappedCloud;
    }

    const lastCloud = mappedCloud[mappedCloud.length - 1];
    const isAlreadyInCloud = Boolean(
      lastCloud &&
      lastCloud.role === 'user' &&
      (
        (lastCloud.id && latestIncomingUser.id && String(lastCloud.id) === String(latestIncomingUser.id)) ||
        (lastCloud.content.trim() === latestIncomingUser.content.trim())
      )
    );

    if (isAlreadyInCloud) {
      // Cloud already committed this user turn; ensure in-memory client attachments/images are preserved
      if (latestIncomingUser.images?.length && (!lastCloud.images || lastCloud.images.length === 0)) {
        lastCloud.images = latestIncomingUser.images;
      }
      if (latestIncomingUser.pdfs?.length && (!lastCloud.pdfs || lastCloud.pdfs.length === 0)) {
        lastCloud.pdfs = latestIncomingUser.pdfs;
      }
      if (latestIncomingUser.attachments?.length && (!lastCloud.attachments || lastCloud.attachments.length === 0)) {
        lastCloud.attachments = latestIncomingUser.attachments;
      }
      return mappedCloud;
    }

    // Append the active user prompt that is currently in flight to the cloud history
    return [...mappedCloud, latestIncomingUser];
  } catch (error) {
    console.warn('[Server Context Hydration] Cloud history hydration fallback:', error);
    return incomingMessages;
  }
}
