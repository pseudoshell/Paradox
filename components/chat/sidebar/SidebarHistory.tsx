"use client";

import { useState } from 'react';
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
}

export function SidebarHistory({
  activeChatId,
  history,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
}: SidebarHistoryProps) {
  const [historyCollapsed, setHistoryCollapsed] = useState(false);
  const [highlightedChatId, setHighlightedChatId] = useState<string | null>(null);
  const reduceMotion = Boolean(useReducedMotion());
  const {
    chats,
    groupedChats,
    totalChatCount,
    hasMore,
    searchQuery,
    sentinelRef,
  } = history;

  const renderChat = (chat: SidebarChatSession) => (
    <SidebarChatRow
      key={chat.id}
      chat={chat}
      isActive={chat.id === activeChatId}
      highlighted={chat.id === highlightedChatId}
      reduceMotion={reduceMotion}
      onHighlight={setHighlightedChatId}
      onSelectChat={onSelectChat}
      onRenameChat={onRenameChat}
      onDeleteChat={onDeleteChat}
    />
  );

  return (
    <div
      className="sidebar-scroll flex-1 select-none overflow-y-auto px-3 pb-24 pt-2"
      onMouseLeave={() => setHighlightedChatId(null)}
      onScroll={() => setHighlightedChatId(null)}
    >
      {chats === undefined ? (
        <div className="flex items-center justify-center py-16">
          <Spinner className="!h-5 !w-5" />
        </div>
      ) : totalChatCount === 0 ? (
        <div className="px-6 py-16 text-center">
          <p className="text-[12.5px] text-foreground/40">No conversations yet</p>
          <p className="mt-1 text-[11.5px] text-muted-foreground/70">
            Start a chat and it will show up here.
          </p>
        </div>
      ) : chats.length === 0 ? (
        <div className="px-4 py-16 text-center text-[12.5px] text-foreground/40">
          No results for &quot;{searchQuery}&quot;
        </div>
      ) : (
        <>
          <button
            onClick={() => setHistoryCollapsed((collapsed) => !collapsed)}
            className="flex h-9 w-full cursor-pointer items-center justify-between rounded-[10px] px-3 text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground transition-colors duration-[var(--motion-duration-fast)] hover:text-foreground"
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
                  <p id="sidebar-history-today" className="mb-1 mt-1 px-3 text-[10.5px] font-medium tracking-[0.05em] text-foreground/35">Today</p>
                  <div className="space-y-0.5">{groupedChats.Today.map(renderChat)}</div>
                </section>
              )}

              {groupedChats.Yesterday.length > 0 && (
                <section aria-labelledby="sidebar-history-yesterday">
                  <p id="sidebar-history-yesterday" className="mb-1 mt-4 px-3 text-[10.5px] font-medium tracking-[0.05em] text-foreground/35">Yesterday</p>
                  <div className="space-y-0.5">{groupedChats.Yesterday.map(renderChat)}</div>
                </section>
              )}

              {groupedChats.Earlier.length > 0 && (
                <section aria-labelledby="sidebar-history-earlier">
                  <p id="sidebar-history-earlier" className="mb-1 mt-4 px-3 text-[10.5px] font-medium tracking-[0.05em] text-foreground/35">Earlier</p>
                  <div className="space-y-0.5">{groupedChats.Earlier.map(renderChat)}</div>
                </section>
              )}
            </div>
          )}

          {hasMore && (
            <div ref={sentinelRef} className="mt-3 flex h-6 items-center justify-center">
              <Spinner className="!h-4 !w-4" />
            </div>
          )}
        </>
      )}
    </div>
  );
}
