"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { listCloudChats } from '@/lib/chats/client';
import { prewarmChatMemoryCache } from '@/lib/chats/memory-cache';
import { groupChatsByDate } from '@/lib/chats/date-grouping';
import { DEFAULT_MODEL_ID } from '@/lib/models';
import { getAuthGeneration, isCurrentAuthGeneration } from '@/lib/auth/client-storage';
import type { GroupedChats, SidebarChatSession } from './types';

const PAGE_SIZE = 20;

export interface SidebarHistorySnapshot {
  chats: SidebarChatSession[] | undefined;
  nextCursor: string | null;
}

function getSidebarCacheKey(userId: string | null): string | null {
  if (!userId) return null;
  return `paradox:sidebar-chats:${userId}`;
}

function loadFromSessionStorage(activeUserId?: string | null): SidebarHistorySnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const userId = activeUserId ?? localStorage.getItem('paradox:active-user-id');
    const cacheKey = getSidebarCacheKey(userId);
    if (!cacheKey) return null;
    const raw = sessionStorage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.userId && parsed.userId === userId && Array.isArray(parsed?.chats)) {
      return {
        chats: parsed.chats,
        nextCursor: parsed.nextCursor ?? null,
      };
    }
  } catch {
    // Ignore storage parsing errors
  }
  return null;
}

function saveToSessionStorage(chats: SidebarChatSession[], nextCursor: string | null) {
  if (typeof window === 'undefined') return;
  try {
    const activeUserId = localStorage.getItem('paradox:active-user-id');
    const cacheKey = getSidebarCacheKey(activeUserId);
    if (!cacheKey) return;
    sessionStorage.setItem(
      cacheKey,
      JSON.stringify({
        chats: chats.slice(0, PAGE_SIZE),
        nextCursor,
        userId: activeUserId,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

let historySnapshot: SidebarHistorySnapshot = {
  chats: undefined,
  nextCursor: null,
};

const serverSnapshot: SidebarHistorySnapshot = {
  chats: undefined,
  nextCursor: null,
};

const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

export function subscribeSidebarHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSidebarHistorySnapshot(): SidebarHistorySnapshot {
  if (historySnapshot.chats === undefined && typeof window !== 'undefined') {
    const cached = loadFromSessionStorage();
    if (cached?.chats) {
      historySnapshot = { chats: cached.chats, nextCursor: cached.nextCursor };
    }
  }
  return historySnapshot;
}

export function resetSidebarHistory() {
  activeFetchController?.abort();
  inflightFetchPromise = null;
  inflightFetchGeneration = null;
  historySnapshot = { chats: undefined, nextCursor: null };
  if (typeof window !== 'undefined') {
    try {
      const activeUserId = localStorage.getItem('paradox:active-user-id');
      const cacheKey = getSidebarCacheKey(activeUserId);
      if (cacheKey) sessionStorage.removeItem(cacheKey);
      sessionStorage.removeItem('paradox:sidebar-chats-cache');
    } catch {
      // Ignore
    }
  }
  notifyListeners();
}

function setHistorySnapshot(chats: SidebarChatSession[], nextCursor: string | null) {
  historySnapshot = { chats, nextCursor };
  saveToSessionStorage(chats, nextCursor);
  notifyListeners();
}

let activeFetchController: AbortController | null = null;
let inflightFetchPromise: Promise<void> | null = null;
let inflightFetchGeneration: number | null = null;

async function fetchInitialChats(force = false): Promise<void> {
  const currentGen = getAuthGeneration();

  // If already fetching for the current generation, reuse in-flight promise without aborting
  if (inflightFetchPromise && inflightFetchGeneration === currentGen) {
    return inflightFetchPromise;
  }

  // If in-flight fetch belongs to a stale/previous auth generation, abort it
  if (inflightFetchPromise && inflightFetchGeneration !== currentGen) {
    activeFetchController?.abort();
    inflightFetchPromise = null;
    inflightFetchGeneration = null;
  }

  const controller = new AbortController();
  activeFetchController = controller;
  inflightFetchGeneration = currentGen;

  inflightFetchPromise = (async () => {
    try {
      const page = await listCloudChats({
        limit: PAGE_SIZE,
        signal: controller.signal,
      });

      // If auth generation advanced during network fetch, immediately re-fetch for the new generation
      if (!isCurrentAuthGeneration(currentGen)) {
        void fetchInitialChats(true);
        return;
      }

      const mapped: SidebarChatSession[] = page.chats.map((chat) => ({
        createdAt: chat.createdAt,
        id: chat.id,
        mode: chat.mode,
        modelId: chat.modelId,
        parentChatId: chat.parentChatId ?? null,
        title: chat.title,
        updatedAt: chat.updatedAt,
      }));

      // Preserve loaded older chats beyond page 1 so pagination does not collapse and scroll does not jump
      const current = historySnapshot.chats ?? [];
      if (mapped.length === 0) {
        setHistorySnapshot([], null);
      } else {
        const newIds = new Set(mapped.map((chat) => chat.id));
        const remainingOld = current.filter((chat) => !newIds.has(chat.id));
        const shouldPreserve = current.length > PAGE_SIZE && remainingOld.length > 0;
        const merged = shouldPreserve ? [...mapped, ...remainingOld] : mapped;
        const nextCursor = shouldPreserve ? historySnapshot.nextCursor : page.nextCursor;

        setHistorySnapshot(merged, nextCursor);
      }
      void prewarmChatMemoryCache(mapped.map((chat) => chat.id));
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        const latestGen = getAuthGeneration();
        if (latestGen !== currentGen) {
          void fetchInitialChats(true);
        }
        return;
      }
      const status = (error as any)?.status;
      if (status === 401 || status === 403 || status === 404) {
        setHistorySnapshot([], null);
      } else if (historySnapshot.chats === undefined) {
        // Guarantee that an error never traps the user on an infinite spinner
        setHistorySnapshot([], null);
      }
    } finally {
      if (inflightFetchGeneration === currentGen) {
        inflightFetchPromise = null;
        inflightFetchGeneration = null;
      }
    }
  })();

  return inflightFetchPromise;
}

let globalListenersRegistered = false;
let lastFocusSync = 0;

function ensureGlobalListeners() {
  if (typeof window === 'undefined' || globalListenersRegistered) return;
  globalListenersRegistered = true;

  const handleSync = () => {
    void fetchInitialChats(false);
  };

  const handleFocusSync = () => {
    const now = Date.now();
    // Throttle focus sync to at most once per 30 seconds without aborting in-flight requests
    if (now - lastFocusSync > 30_000) {
      lastFocusSync = now;
      void fetchInitialChats(false);
    }
  };

  const handleChatCreated = (event: Event) => {
    const customEvent = event as CustomEvent<{
      chatId: string;
      title?: string;
      mode?: string;
      modelId?: string;
      parentChatId?: string | null;
    }>;
    if (customEvent.detail?.chatId) {
      const current = historySnapshot.chats ?? [];
      if (!current.some((c) => c.id === customEvent.detail.chatId)) {
        const newSession: SidebarChatSession = {
          createdAt: new Date().toISOString(),
          id: customEvent.detail.chatId,
          mode: (customEvent.detail.mode as 'chat' | 'research' | 'search') || 'chat',
          modelId: customEvent.detail.modelId || DEFAULT_MODEL_ID,
          parentChatId: customEvent.detail.parentChatId ?? null,
          title: customEvent.detail.title || 'New Chat',
          updatedAt: new Date().toISOString(),
        };
        setHistorySnapshot([newSession, ...current], historySnapshot.nextCursor);
      }
    }
    void fetchInitialChats(false);
  };

  window.addEventListener('paradox:chat-created', handleChatCreated);
  window.addEventListener('paradox:chat-deleted', handleSync);
  window.addEventListener('paradox:chat-renamed', handleSync);
  window.addEventListener('paradox:auth-changed', handleSync);
  window.addEventListener('focus', handleFocusSync);
}

const emptyHistorySnapshot: SidebarHistorySnapshot = { chats: undefined, nextCursor: null };

/**
 * Reads the conversation list the sidebar already loaded. Search and other
 * read-only surfaces use this instead of listing chats again, so opening them
 * costs no request.
 */
export function useSidebarChats(): SidebarHistorySnapshot {
  return useSyncExternalStore(
    subscribeSidebarHistory,
    getSidebarHistorySnapshot,
    () => emptyHistorySnapshot,
  );
}

export function useSidebarHistory() {
  const { chats, nextCursor } = useSyncExternalStore(
    (onStoreChange) => {
      listeners.add(onStoreChange);
      return () => {
        listeners.delete(onStoreChange);
      };
    },
    () => {
      if (historySnapshot.chats === undefined && typeof window !== 'undefined') {
        const cached = loadFromSessionStorage();
        if (cached?.chats) {
          historySnapshot = { chats: cached.chats, nextCursor: cached.nextCursor };
        }
      }
      return historySnapshot;
    },
    () => serverSnapshot
  );

  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ensureGlobalListeners();
    // Authoritative synchronization with cloud (does not abort if already in flight)
    void fetchInitialChats(false);
  }, []);

  const loadMore = useCallback(async () => {
    if (!nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    const requestGeneration = getAuthGeneration();

    try {
      const page = await listCloudChats({
        cursor: nextCursor,
        limit: PAGE_SIZE,
      });

      // Discard response if user switched accounts or logged out
      if (!isCurrentAuthGeneration(requestGeneration)) {
        return;
      }

      const newItems: SidebarChatSession[] = page.chats.map((chat) => ({
        createdAt: chat.createdAt,
        id: chat.id,
        mode: chat.mode,
        modelId: chat.modelId,
        parentChatId: chat.parentChatId ?? null,
        title: chat.title,
        updatedAt: chat.updatedAt,
      }));

      const current = historySnapshot.chats ?? [];
      const existingIds = new Set(current.map((c) => c.id));
      const filteredNew = newItems.filter((c) => !existingIds.has(c.id));
      setHistorySnapshot([...current, ...filteredNew], page.nextCursor);
    } catch {
      // Ignored for graceful degradation
    } finally {
      setIsLoadingMore(false);
    }
  }, [nextCursor, isLoadingMore]);

  const hasMore = Boolean(nextCursor);

  useEffect(() => {
    if (!hasMore || isLoadingMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          void loadMore();
        }
      },
      { threshold: 0.1 }
    );

    const currentSentinel = sentinelRef.current;
    if (currentSentinel) observer.observe(currentSentinel);
    return () => {
      if (currentSentinel) observer.unobserve(currentSentinel);
    };
  }, [hasMore, isLoadingMore, loadMore]);

  const filteredChats = useMemo(() => {
    if (!chats) return undefined;
    if (!searchQuery.trim()) return chats;
    const query = searchQuery.toLowerCase();
    return chats.filter((chat) => chat.title.toLowerCase().includes(query));
  }, [chats, searchQuery]);

  const groupedChats = useMemo<GroupedChats>(
    () => groupChatsByDate(filteredChats),
    [filteredChats]
  );

  const totalChatCount = chats?.length ?? 0;
  const hasChats = totalChatCount > 0;

  const onLocalRename = useCallback((id: string, newTitle: string) => {
    if (!historySnapshot.chats) return;
    const updated = historySnapshot.chats.map((c) =>
      c.id === id ? { ...c, title: newTitle, updatedAt: new Date().toISOString() } : c
    );
    setHistorySnapshot(updated, historySnapshot.nextCursor);
  }, []);

  const onLocalDelete = useCallback((id: string) => {
    if (!historySnapshot.chats) return;
    const updated = historySnapshot.chats.filter((c) => c.id !== id);
    setHistorySnapshot(updated, historySnapshot.nextCursor);
  }, []);

  return {
    chats: filteredChats,
    groupedChats,
    hasChats,
    hasMore,
    isLoadingMore,
    onLocalDelete,
    onLocalRename,
    refresh: () => fetchInitialChats(true),
    searchQuery,
    sentinelRef,
    setSearchQuery,
    totalChatCount,
  };
}

export type SidebarHistoryController = ReturnType<typeof useSidebarHistory>;

