"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

import { listCloudChats } from '@/lib/chats/client';
import { groupChatsByDate } from '@/lib/chats/date-grouping';
import type { GroupedChats, SidebarChatSession } from './types';

const PAGE_SIZE = 20;

export function useSidebarHistory() {
  const pathname = usePathname();
  const [chats, setChats] = useState<SidebarChatSession[] | undefined>(undefined);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const sentinelRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const fetchInitialChats = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const page = await listCloudChats({
        limit: PAGE_SIZE,
        signal: controller.signal,
      });

      const mapped: SidebarChatSession[] = page.chats.map((chat) => ({
        createdAt: chat.createdAt,
        id: chat.id,
        mode: chat.mode,
        modelId: chat.modelId,
        parentChatId: chat.parentChatId ?? null,
        title: chat.title,
        updatedAt: chat.updatedAt,
      }));

      setChats(mapped);
      setNextCursor(page.nextCursor);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      // Transient failures (expired access token racing its refresh, network
      // blips after idle) must never wipe visible history. Keep the last known
      // list; the next successful sync reconciles it.
    }
  }, []);

  useEffect(() => {
    fetchInitialChats();
  }, [fetchInitialChats, pathname]);

  useEffect(() => {
    const handleSync = () => {
      fetchInitialChats();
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
        setChats((prev) => {
          if (!prev) return prev;
          if (prev.some((c) => c.id === customEvent.detail.chatId)) return prev;
          const newSession: SidebarChatSession = {
            createdAt: new Date().toISOString(),
            id: customEvent.detail.chatId,
            mode: (customEvent.detail.mode as 'chat' | 'research' | 'search') || 'chat',
            modelId: customEvent.detail.modelId || 'sonar',
            parentChatId: customEvent.detail.parentChatId ?? null,
            title: customEvent.detail.title || 'New Chat',
            updatedAt: new Date().toISOString(),
          };
          return [newSession, ...prev];
        });
      }
      fetchInitialChats();
    };

    window.addEventListener('paradox:chat-created', handleChatCreated);
    window.addEventListener('paradox:chat-deleted', handleSync);
    window.addEventListener('paradox:chat-renamed', handleSync);
    window.addEventListener('focus', handleSync);

    return () => {
      abortControllerRef.current?.abort();
      window.removeEventListener('paradox:chat-created', handleChatCreated);
      window.removeEventListener('paradox:chat-deleted', handleSync);
      window.removeEventListener('paradox:chat-renamed', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, [fetchInitialChats]);



  const loadMore = useCallback(async () => {
    if (!nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);

    try {
      const page = await listCloudChats({
        cursor: nextCursor,
        limit: PAGE_SIZE,
      });

      const newItems: SidebarChatSession[] = page.chats.map((chat) => ({
        createdAt: chat.createdAt,
        id: chat.id,
        mode: chat.mode,
        modelId: chat.modelId,
        parentChatId: chat.parentChatId ?? null,
        title: chat.title,
        updatedAt: chat.updatedAt,
      }));

      setChats((prev) => {
        if (!prev) return newItems;
        const existingIds = new Set(prev.map((c) => c.id));
        const filteredNew = newItems.filter((c) => !existingIds.has(c.id));
        return [...prev, ...filteredNew];
      });
      setNextCursor(page.nextCursor);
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
          loadMore();
        }
      },
      { threshold: 0.1 },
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
    [filteredChats],
  );

  const totalChatCount = chats?.length ?? 0;
  const hasChats = totalChatCount > 0;

  const onLocalRename = useCallback((id: string, newTitle: string) => {
    setChats((prev) =>
      prev?.map((c) => (c.id === id ? { ...c, title: newTitle, updatedAt: new Date().toISOString() } : c)),
    );
  }, []);

  const onLocalDelete = useCallback((id: string) => {
    setChats((prev) => prev?.filter((c) => c.id !== id));
  }, []);

  return {
    chats: filteredChats,
    groupedChats,
    hasChats,
    hasMore,
    isLoadingMore,
    onLocalDelete,
    onLocalRename,
    refresh: fetchInitialChats,
    searchQuery,
    sentinelRef,
    setSearchQuery,
    totalChatCount,
  };
}

export type SidebarHistoryController = ReturnType<typeof useSidebarHistory>;
