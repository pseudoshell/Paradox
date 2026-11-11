import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { createProductId, type ProductId } from '@/lib/cloud/ids';
import type { ChatRequestMessage } from '@/app/api/chat/_lib/types';
import { chatMessageRepository } from './repository.server';
import { parseAppendMessageCommand } from './validation';
import { streamLogger } from '@/lib/streaming/stream-logger';

export interface HydrateConversationContextOptions {
  chatId?: string | null;
  incomingMessages: ChatRequestMessage[];
  isTemporary?: boolean;
  context?: ActorContext;
  maxHistoricalMessages?: number;
  modelId?: string | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ARTIFACT_REPORT_REGEX = /<artifact-report\s+status="(?:started|completed|failed)"\s*\/>/g;
const RESEARCH_TIME_REGEX = /<researchTime>[\d\.]+<\/researchTime>/g;
const THINKING_TIME_REGEX = /<thinkingTime>[\d\.]+<\/thinkingTime>/g;
const RESEARCH_BLOCKS_REGEX = /```deepresearch[\s\S]*?```/g;
const RESEARCH_STEPS_REGEX = /<research-step[\s\S]*?\/>/g;
/**
 * Step markers carry the command a tool ran, for the timeline only. The tool
 * call and its result already hold that content, so the marker is dropped
 * instead of spending context on every later turn.
 */
const SEARCH_LOADING_REGEX = /<search-loading[\s\S]*?\/>/g;
/** Turns recorded while sources travelled in their own marker still carry one. */
const SEARCH_SOURCES_REGEX = /<search-sources[\s\S]*?(?:\/>|$)/g;
const TURN_LIMIT_MARKER_REGEX = /<turn-limit steps="\d+" budget="\d+"(?: reason="\w+")? \/>/g;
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
    .replace(RESEARCH_STEPS_REGEX, '')
    .replace(SEARCH_SOURCES_REGEX, '')
    .replace(SEARCH_LOADING_REGEX, '')
    .replace(TURN_LIMIT_MARKER_REGEX, '');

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
    modelId,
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

    const cloudMessages = page.items || [];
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
      return mappedCloud.length > 0 ? mappedCloud : incomingMessages;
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

    // Authoritatively persist the active user turn before model execution (production guarantee)
    const userContent = latestIncomingUser.content || '';
    const hasAttachments = Array.isArray(latestIncomingUser.attachments) && latestIncomingUser.attachments.length > 0;
    if (userContent.trim().length > 0 || hasAttachments) {
      try {
        const proposedId = (latestIncomingUser.id && UUID_REGEX.test(String(latestIncomingUser.id)))
          ? (latestIncomingUser.id as ProductId)
          : createProductId();

        const userCommand = parseAppendMessageCommand(
          {
            chatId,
            role: 'user',
            content: userContent,
            modelId: modelId || undefined,
            attachmentDescriptors: latestIncomingUser.attachments || [],
          },
          proposedId,
        );

        const savedUserMessage = await chatMessageRepository.appendMessage(context, userCommand);
        console.log(
          `[Server Context Hydration] Authoritatively persisted user message ${savedUserMessage.id} (pos ${savedUserMessage.position}) for chat ${chatId}`,
        );

        latestIncomingUser.id = savedUserMessage.id;
        (latestIncomingUser as any).position = savedUserMessage.position;
      } catch (persistErr) {
        console.warn('[Server Context Hydration] Failed to persist active user prompt to cloud:', persistErr);
      }
    }

    return [...mappedCloud, latestIncomingUser];
  } catch (error) {
    console.warn('[Server Context Hydration] Cloud history hydration fallback:', error);
    return incomingMessages;
  }
}
