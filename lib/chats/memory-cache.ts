import type { ChatMessage } from '@/app/(main)/chat/[[...chatId]]/_lib/types';
import type { SidebarChatSession } from '@/components/chat/sidebar/types';
import Dexie from 'dexie';
import { db } from '@/lib/db';
import { getAuthGeneration, isCurrentAuthGeneration } from '@/lib/auth/client-storage';
import { resolveChatModelId } from './model-selection';

export interface CachedChatState {
  cloudUpdatedAt?: string;
  hasMore: boolean;
  messages: ChatMessage[];
  oldestPosition: number | null;
  modelId?: string;
}

export const MAX_CACHE_SIZE = 5;

export const chatMemoryCache = new Map<string, CachedChatState>();

export function setChatMemoryCache(chatId: string, state: CachedChatState) {
  const existing = chatMemoryCache.get(chatId);
  if (existing) {
    chatMemoryCache.delete(chatId);
  } else if (chatMemoryCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = chatMemoryCache.keys().next().value;
    if (oldestKey) chatMemoryCache.delete(oldestKey);
  }

  const sidebarMeta = getSidebarChatMetadata(chatId);
  const isRealModel = (val?: string) =>
    Boolean(val && val !== 'chat' && val !== 'search' && val !== 'research');

  const resolvedModelId = resolveChatModelId({
    selection: getChatModelSelection(chatId),
    memoryModel: state.modelId ?? existing?.modelId,
    sidebarModel: sidebarMeta?.modelId,
  });

  // Slim in-memory messages so massive base64 strings never bloat client RAM
  const sanitizedMessages = state.messages.map((m) => {
    let images = m.images;
    if (images && images.some((img) => typeof img === 'string' && img.length > 1048576 && img.startsWith('data:'))) {
      images = images.map((img) =>
        typeof img === 'string' && img.length > 1048576 && img.startsWith('data:')
          ? img.slice(0, 128) + '...[cached-in-storage]'
          : img
      );
    }
    let pdfs = m.pdfs;
    if (pdfs && pdfs.some((p) => p?.data && p.data.length > 1048576 && p.data.startsWith('data:'))) {
      pdfs = pdfs.map((p) =>
        p?.data && p.data.length > 1048576 && p.data.startsWith('data:')
          ? { ...p, data: p.data.slice(0, 128) + '...[cached-in-storage]' }
          : p
      );
    }
    return { ...m, images, pdfs };
  });

  chatMemoryCache.set(chatId, {
    ...state,
    messages: sanitizedMessages,
    modelId: resolvedModelId,
  });
}

const MODEL_SELECTION_KEY_PREFIX = 'paradox:selected-model:';

function modelSelectionKey(chatId: string): string {
  return `${MODEL_SELECTION_KEY_PREFIX}${chatId}`;
}

/**
 * A pick has to outlive the tab that made it: a reload, a second tab, and a
 * return to the chat all have to come back on the same model, and the server
 * only learns about it on the next submission.
 */
export function rememberChatModelSelection(chatId: string, modelId: string): void {
  if (typeof window === 'undefined' || !chatId || !modelId) return;
  try {
    window.sessionStorage.setItem(modelSelectionKey(chatId), modelId);
    window.localStorage.setItem(modelSelectionKey(chatId), modelId);
  } catch {
    // Storage can be full or blocked; metadata still resolves something.
  }
}

export function getChatModelSelection(chatId: string): string | undefined {
  if (typeof window === 'undefined' || !chatId) return undefined;
  try {
    const fromSession = window.sessionStorage.getItem(modelSelectionKey(chatId));
    if (fromSession) return fromSession;
    const fromLocal = window.localStorage.getItem(modelSelectionKey(chatId));
    if (fromLocal) {
      window.sessionStorage.setItem(modelSelectionKey(chatId), fromLocal);
      return fromLocal;
    }
  } catch {
    // Ignore storage errors.
  }
  return undefined;
}

export function clearChatModelSelection(chatId: string): void {
  if (typeof window === 'undefined' || !chatId) return;
  try {
    window.sessionStorage.removeItem(modelSelectionKey(chatId));
    window.localStorage.removeItem(modelSelectionKey(chatId));
  } catch {
    // Ignore storage errors.
  }
}

export function getChatModelId(chatId: string): string | undefined {
  const activeTurnModel = typeof window !== 'undefined'
    ? window.sessionStorage.getItem(`paradox:active-turn-model:${chatId}`)
    : undefined;
  return resolveChatModelId({
    selection: getChatModelSelection(chatId),
    activeTurnModel,
    memoryModel: chatMemoryCache.get(chatId)?.modelId,
    sidebarModel: getSidebarChatMetadata(chatId)?.modelId,
  });
}

export function getChatMemoryCache(chatId: string): CachedChatState | undefined {
  const existing = chatMemoryCache.get(chatId);
  if (existing) {
    // True LRU: re-insert accessed chat so it becomes Most Recently Used
    chatMemoryCache.delete(chatId);
    chatMemoryCache.set(chatId, existing);
  }
  return existing;
}

export function deleteChatMemoryCache(chatId: string) {
  chatMemoryCache.delete(chatId);
  clearChatModelSelection(chatId);
}

export function getSidebarChatMetadata(chatId: string): SidebarChatSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const activeUserId = localStorage.getItem('paradox:active-user-id');
    const cacheKey = activeUserId ? `paradox:sidebar-chats:${activeUserId}` : 'paradox:sidebar-chats-cache';
    const raw = sessionStorage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.userId && activeUserId && parsed.userId !== activeUserId) {
      return null;
    }
    if (Array.isArray(parsed?.chats)) {
      const found = parsed.chats.find((candidate: any) => candidate?.id === chatId);
      if (found) return found;
    }
  } catch {
    // Ignore parse errors
  }
  return null;
}

/**
 * Writes the model a chat is now using into the sidebar cache, so a chat that
 * was switched away from comes back on the model it was left on even when the
 * tab-local selection is gone. The server records the same value on the next
 * submission; this only keeps the browser from contradicting it in between.
 */
export function setSidebarChatModel(chatId: string, modelId: string): void {
  if (typeof window === 'undefined' || !chatId || !modelId) return;

  // Record the pick where it cannot be lost first: the sidebar cache is only
  // one of the places that answers "which model is this chat on", and on a
  // fresh tab it may not exist yet.
  rememberChatModelSelection(chatId, modelId);
  const cached = chatMemoryCache.get(chatId);
  if (cached && cached.modelId !== modelId) {
    chatMemoryCache.set(chatId, { ...cached, modelId });
  }
  db.chats.update(chatId, { modelMode: modelId }).catch(() => {});

  try {
    const activeUserId = localStorage.getItem('paradox:active-user-id');
    const cacheKey = activeUserId ? `paradox:sidebar-chats:${activeUserId}` : 'paradox:sidebar-chats-cache';
    const raw = sessionStorage.getItem(cacheKey);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed?.userId && activeUserId && parsed.userId !== activeUserId) return;
    if (!Array.isArray(parsed?.chats)) return;
    let changed = false;
    const chats = parsed.chats.map((chat: SidebarChatSession) => {
      if (chat?.id !== chatId || chat.modelId === modelId) return chat;
      changed = true;
      return { ...chat, modelId };
    });
    if (!changed) return;
    sessionStorage.setItem(cacheKey, JSON.stringify({ ...parsed, chats }));
  } catch {
    // Ignore storage errors: the selection above is what the UI reads first.
  }
}

export function getCachedSidebarChats(): SidebarChatSession[] {
  if (typeof window === 'undefined') return [];
  try {
    const activeUserId = localStorage.getItem('paradox:active-user-id');
    const cacheKey = activeUserId ? `paradox:sidebar-chats:${activeUserId}` : 'paradox:sidebar-chats-cache';
    const raw = sessionStorage.getItem(cacheKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (parsed?.userId && activeUserId && parsed.userId !== activeUserId) {
      return [];
    }
    if (Array.isArray(parsed?.chats)) {
      return parsed.chats;
    }
  } catch {
    // Ignore parse errors
  }
  return [];
}

function parseTimestamp(val: unknown): number {
  if (!val) return NaN;
  if (typeof val === 'number') return val;
  const num = Number(val);
  if (!Number.isNaN(num)) return num;
  const parsed = new Date(String(val)).getTime();
  return Number.isNaN(parsed) ? NaN : parsed;
}

export function isChatHistoryCompleteAndFresh(
  chatId: string,
  messages: ChatMessage[],
  cloudUpdatedAt?: string,
  sidebarMetaOverride?: SidebarChatSession | null,
  options?: { allowActiveTurn?: boolean },
): boolean {
  if (!messages || messages.length === 0) return false;

  const hasActiveTurn = options?.allowActiveTurn ?? (
    typeof window !== 'undefined' && (
      Boolean(sessionStorage.getItem(`paradox:active-turn:${chatId}`)) ||
      Boolean(sessionStorage.getItem(`paradox:active-turn-user-message:${chatId}`))
    )
  );

  // If this chat has an active generation turn in progress, an in-flight user prompt is valid and expected!
  if (hasActiveTurn) {
    return true;
  }

  // Must have at least one non-empty assistant response
  const hasAssistantResponse = messages.some(
    (m) => m.role === 'assistant' && typeof m.content === 'string' && m.content.trim().length > 0
  );

  const sidebarMeta = sidebarMetaOverride !== undefined ? sidebarMetaOverride : getSidebarChatMetadata(chatId);

  // If sidebar knows about this chat and it has an updatedAt timestamp:
  if (sidebarMeta?.updatedAt) {
    // 1. Strict anti-stale check: cloudUpdatedAt MUST match sidebar updatedAt
    const isExactStringMatch = Boolean(
      cloudUpdatedAt && String(cloudUpdatedAt) === String(sidebarMeta.updatedAt)
    );
    if (!isExactStringMatch) {
      const timeCloud = parseTimestamp(cloudUpdatedAt);
      const timeSidebar = parseTimestamp(sidebarMeta.updatedAt);
      const isNumericMatch =
        !Number.isNaN(timeCloud) &&
        !Number.isNaN(timeSidebar) &&
        Math.abs(timeCloud - timeSidebar) <= 3000;
      if (!isNumericMatch) {
        return false;
      }
    }

    // 2. Completeness check: if the chat in cloud has progressed past creation,
    // it MUST have an assistant response (never display lonely query pills)
    if (sidebarMeta.createdAt && sidebarMeta.updatedAt !== sidebarMeta.createdAt && !hasAssistantResponse) {
      return false;
    }
  }

  // Direct navigation fallback: never treat single query pills as complete threads
  if (!hasAssistantResponse && messages.length <= 1) {
    return false;
  }

  return true;
}

export function getFreshChatMemory(chatId: string): CachedChatState | null {
  const mem = getChatMemoryCache(chatId);
  if (!mem) return null;
  if (!isChatHistoryCompleteAndFresh(chatId, mem.messages, mem.cloudUpdatedAt)) {
    return null;
  }
  return mem;
}

// Prewarming only needs enough rows to fill a viewport.
const CACHED_PREWARM_LIMIT = 40;

let prewarmScheduled = false;

export function prewarmChatMemoryCache(chatIds: string[]) {
  if (typeof window === 'undefined' || !chatIds.length || prewarmScheduled) return;
  prewarmScheduled = true;

  const runPrewarm = async () => {
    const requestGeneration = getAuthGeneration();
    try {
      const unprimed = chatIds.filter((id) => id && !chatMemoryCache.has(id)).slice(0, 3);
      for (const cid of unprimed) {
        if (!isCurrentAuthGeneration(requestGeneration)) return;
        if (chatMemoryCache.has(cid)) continue;
        const [chatRecord, recent] = await Promise.all([
          db.chats.get(cid),
          db.messages
            .where('[chatId+createdAt]')
            .between([cid, Dexie.minKey], [cid, Dexie.maxKey])
            .reverse()
            .limit(CACHED_PREWARM_LIMIT)
            .toArray(),
        ]);
        const msgs = recent.reverse();
        if (!isCurrentAuthGeneration(requestGeneration)) return;
        if (msgs.length > 0 && !chatMemoryCache.has(cid)) {
          const mapped: ChatMessage[] = msgs.map((m, idx) => ({
            content: m.content,
            id: (m as any).cloudId || m.id,
            images: m.images,
            pdfs: m.pdfs,
            role: m.role,
            position: idx,
            attachments: (m as any).attachments,
            model: m.model,
          }));

          // ONLY cache if the Dexie records are verified fresh and complete!
          // Never cache query-only pills or stale/incomplete threads into RAM!
          if (isChatHistoryCompleteAndFresh(cid, mapped, chatRecord?.cloudUpdatedAt)) {
            const sidebarMeta = getSidebarChatMetadata(cid);
            const resolvedModelId = resolveChatModelId({
              selection: getChatModelSelection(cid),
              memoryModel: chatRecord?.modelMode,
              sidebarModel: sidebarMeta?.modelId,
            });

            // Self-heal Dexie when it was corrupted with a mode string or is
            // behind a pick; the resolved model is the most trustworthy one.
            if (resolvedModelId && resolvedModelId !== chatRecord?.modelMode) {
              db.chats.update(cid, { modelMode: resolvedModelId }).catch(() => {});
            }

            setChatMemoryCache(cid, {
              messages: mapped,
              cloudUpdatedAt: chatRecord?.cloudUpdatedAt,
              hasMore: false,
              oldestPosition: null,
              modelId: resolvedModelId,
            });
          }
        }
      }
    } catch {
      // Ignore background cache pre-warm errors
    } finally {
      prewarmScheduled = false;
    }
  };

  const scheduleIdle = typeof window.requestIdleCallback === 'function'
    ? (cb: () => void) => window.requestIdleCallback(cb, { timeout: 2000 })
    : (cb: () => void) => setTimeout(cb, 400);

  scheduleIdle(() => {
    void runPrewarm();
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('paradox:chat-deleted', (event: Event) => {
    const custom = event as CustomEvent<{ chatId?: string }>;
    if (custom?.detail?.chatId) {
      chatMemoryCache.delete(custom.detail.chatId);
    }
  });
  window.addEventListener('paradox:auth-changed', () => {
    chatMemoryCache.clear();
  });
}
