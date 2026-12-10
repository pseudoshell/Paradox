"use client";

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { Spinner } from '@/components/ui/Spinner';
import { cn } from '@/lib/utils';
import type { SidebarChatSession } from './types';
import type { SidebarHistoryController } from './use-sidebar-history';
import { SidebarChatRow } from './SidebarChatRow';

interface SidebarHistoryProps {
  activeChatId: string | null;
  history: SidebarHistoryController;
  onDeleteChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onSelectChat: (chatId: string) => void;
  onShareChat: (id: string) => void;
}

export function SidebarHistory({
  activeChatId,
  history,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onShareChat,
}: SidebarHistoryProps) {
  const [historyCollapsed, setHistoryCollapsed] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const lastScrollTopRef = useRef(0);
  const reduceMotion = Boolean(useReducedMotion());
  const {
    chats,
    groupedChats,
    totalChatCount,
    hasMore,
    isLoadingMore,
    searchQuery,
    sentinelRef,
  } = history;

  const handleScroll = () => {
    if (scrollContainerRef.current) {
      lastScrollTopRef.current = scrollContainerRef.current.scrollTop;
    }
  };

  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    if (container && lastScrollTopRef.current > 0 && container.scrollTop !== lastScrollTopRef.current) {
      container.scrollTop = lastScrollTopRef.current;
    }
  }, [chats]);

  const renderChat = useCallback((chat: SidebarChatSession) => (
    <SidebarChatRow
      key={chat.id}
      chat={chat}
      isActive={chat.id === activeChatId}
      reduceMotion={reduceMotion}
      onSelectChat={onSelectChat}
      onRenameChat={onRenameChat}
      onDeleteChat={onDeleteChat}
      onShareChat={onShareChat}
    />
  ), [activeChatId, onDeleteChat, onRenameChat, onSelectChat, onShareChat, reduceMotion]);

  return (
    <div
      ref={scrollContainerRef}
      className="sidebar-scroll flex-1 select-none overflow-y-auto px-3 pb-24 pt-2"
      onScroll={handleScroll}
    >
      {chats === undefined ? (
        <div className="flex items-center justify-center py-16">
          <Spinner className="!h-5 !w-5" />
        </div>
      ) : totalChatCount === 0 ? (
        <div className="px-6 py-16 text-center">
          <p className="text-xs text-muted-foreground">No conversations yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Start a chat and it will show up here.
          </p>
        </div>
      ) : chats.length === 0 ? (
        <div className="px-4 py-16 text-center text-xs text-muted-foreground">
          No results for &quot;{searchQuery}&quot;
        </div>
      ) : (
        <>
          <button
            onClick={() => setHistoryCollapsed((collapsed) => !collapsed)}
            className="flex h-9 w-full cursor-pointer items-center justify-between rounded-[10px] px-3 text-[12px] font-medium text-muted-foreground transition-colors duration-fast hover:text-foreground"
          >
            <span>History</span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 text-muted-foreground transition-transform duration-200",
                historyCollapsed && "-rotate-90"
              )}
            />
          </button>

          {!historyCollapsed && (
            <div>
              {groupedChats.Today.length > 0 && (
                <section aria-labelledby="sidebar-history-today">
                  <p id="sidebar-history-today" className="mb-1 mt-1 px-3 text-[11px] font-medium tracking-[0.05em] text-muted-foreground">Today</p>
                  <div className="space-y-0.5">{groupedChats.Today.map(renderChat)}</div>
                </section>
              )}

              {groupedChats.Yesterday.length > 0 && (
                <section aria-labelledby="sidebar-history-yesterday">
                  <p id="sidebar-history-yesterday" className="mb-1 mt-4 px-3 text-[11px] font-medium tracking-[0.05em] text-muted-foreground">Yesterday</p>
                  <div className="space-y-0.5">{groupedChats.Yesterday.map(renderChat)}</div>
                </section>
              )}

              {groupedChats.Earlier.length > 0 && (
                <section aria-labelledby="sidebar-history-earlier">
                  <p id="sidebar-history-earlier" className="mb-1 mt-4 px-3 text-[11px] font-medium tracking-[0.05em] text-muted-foreground">Earlier</p>
                  <div className="space-y-0.5">{groupedChats.Earlier.map(renderChat)}</div>
                </section>
              )}
            </div>
          )}

          {hasMore && (
            <div ref={sentinelRef} className="mt-3 flex h-6 items-center justify-center">
              {isLoadingMore && <Spinner className="!h-4 !w-4" />}
            </div>
          )}
        </>
      )}
    </div>
  );
}
