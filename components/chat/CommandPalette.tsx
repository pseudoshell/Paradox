"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';

import { Search } from 'lucide-react';
import { Spinner } from '@/components/ui/Spinner';
import { listCloudChats } from '@/lib/chats/client';
import { cn } from '@/lib/utils';
import { motion, useReducedMotion } from 'framer-motion';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { MOTION_EASE_OUT } from '@/lib/motion';
import { usePreparedEntrance } from '@/hooks/use-prepared-entrance';
import { getCachedSidebarChats } from '@/lib/chats/memory-cache';
import {
  getSidebarHistorySnapshot,
  subscribeSidebarHistory,
} from '@/components/chat/sidebar/use-sidebar-history';
import { CommandPaletteRow } from '@/components/chat/command-palette/CommandPaletteRow';
import {
  COMMAND_ACTIONS_BY_ID,
} from '@/components/chat/command-palette/registry';
import {
  toCommandPaletteChat,
  type CommandPaletteChat,
} from '@/components/chat/command-palette/model';
import { useCommandPaletteItems } from '@/components/chat/command-palette/use-command-palette-items';
import { useCommandPaletteNavigation } from '@/components/chat/command-palette/use-command-palette-navigation';

export type { CommandPaletteChat } from '@/components/chat/command-palette/model';

function getInitialCommandPaletteChats(): CommandPaletteChat[] {
  if (typeof window === 'undefined') return [];
  try {
    const snapshot = getSidebarHistorySnapshot();
    if (snapshot.chats && snapshot.chats.length > 0) {
      return snapshot.chats.map(toCommandPaletteChat);
    }
    const cached = getCachedSidebarChats();
    if (cached && cached.length > 0) {
      return cached.map(toCommandPaletteChat);
    }
  } catch {
    // Graceful fallback to empty array
  }
  return [];
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (href: string) => void;
  onOpenSettings: () => void;
}

const EXIT_CLEANUP_FALLBACK_MS = 400;
/** How long a fetched chat list stays fresh enough to open without refetching. */
const CLOUD_LIST_TTL_MS = 60_000;

/** True when two chat lists would render identically. */
function sameChatList(a: readonly CommandPaletteChat[], b: readonly CommandPaletteChat[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index];
    const right = b[index];
    if (
      left.id !== right.id ||
      left.title !== right.title ||
      left.updatedAt !== right.updatedAt ||
      left.parentChatId !== right.parentChatId
    ) {
      return false;
    }
  }
  return true;
}

export function CommandPalette({ isOpen, onClose, onNavigate, onOpenSettings }: CommandPaletteProps) {
  const reduceMotion = useReducedMotion();
  const entranceReady = usePreparedEntrance(isOpen);
  const [searchQuery, setSearchQuery] = useState('');
  const [chats, setChats] = useState<CommandPaletteChat[]>(getInitialCommandPaletteChats);
  const [isMounted, setIsMounted] = useState(isOpen);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastCloudFetchAtRef = useRef(0);
  const { entries, isSearchingServer } = useCommandPaletteItems(chats, searchQuery);

  // Synchronize reactively with sidebar history store (instant updates on create, rename, delete)
  useEffect(() => {
    return subscribeSidebarHistory(() => {
      const snapshot = getSidebarHistorySnapshot();
      if (!snapshot.chats) return;
      setChats((current) => {
        const sidebarMapped = snapshot.chats!.map(toCommandPaletteChat);
        const sidebarIds = new Set(sidebarMapped.map((chat) => chat.id));
        const preservedOlder = current.filter((chat) => !sidebarIds.has(chat.id));
        const next = [...sidebarMapped, ...preservedOlder];
        return sameChatList(current, next) ? current : next;
      });
    });
  }, []);

  // Load the account's recent chats once, then revalidate only when the palette
  // is opened on a list that has had time to go stale. The list is warm before
  // the first open, and opening twice in a minute costs nothing.
  const loadRecentChats = useCallback(() => {
    lastCloudFetchAtRef.current = Date.now();
    return listCloudChats({ limit: 50 })
      .then((page) => setChats(page.chats.map(toCommandPaletteChat)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (Date.now() - lastCloudFetchAtRef.current < CLOUD_LIST_TTL_MS) return;
    void loadRecentChats();
  }, [loadRecentChats]);

  useEffect(() => {
    if (!isOpen) return;
    if (Date.now() - lastCloudFetchAtRef.current < CLOUD_LIST_TTL_MS) return;
    void loadRecentChats();
  }, [isOpen, loadRecentChats]);

  useEffect(() => {
    if (isOpen) {
      setIsMounted(true);
      return;
    }

    if (!isMounted) return;

    const timeout = window.setTimeout(
      () => setIsMounted(false),
      reduceMotion ? 0 : EXIT_CLEANUP_FALLBACK_MS,
    );

    return () => window.clearTimeout(timeout);
  }, [isMounted, isOpen, reduceMotion]);

  // Reset search query and focus input on open
  useEffect(() => {
    if (!isOpen) return;

    setSearchQuery('');

    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 50);

    return () => clearTimeout(timer);
  }, [isOpen]);

  const itemCount = entries.length;

  // Trigger select action
  const triggerAction = useCallback((index: number) => {
    const item = entries[index]?.item;
    if (!item) return;

    if (item.type === 'action') {
      const action = COMMAND_ACTIONS_BY_ID.get(item.id);
      if (!action) return;

      onClose();
      if (action.destination.type === 'settings') {
        requestAnimationFrame(() => onOpenSettings());
      } else {
        onNavigate(action.destination.href);
      }
    } else {
      onClose();
      onNavigate(`/chat/${item.id}`);
    }
  }, [entries, onClose, onNavigate, onOpenSettings]);

  const {
    selectedIndex,
    setSelectedIndex,
    scrollContainerRef,
    handlePointerMove,
    highlightFromPointer,
    handleKeyDown,
    isPointerNavigationEnabled,
  } = useCommandPaletteNavigation({
    itemCount,
    isOpen,
    onSelect: triggerAction,
  });

  const selectRow = useCallback((index: number) => triggerAction(index), [triggerAction]);

  if (!isOpen && !isMounted) return null;

  return (
    <DialogPrimitive.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPrimitive.Portal forceMount>
              {/* Backdrop Overlay */}
              <DialogPrimitive.Overlay asChild forceMount>
                <motion.div
                  key="command-palette-overlay"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: isOpen && entranceReady ? 1 : 0 }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: MOTION_EASE_OUT }}
                  className={cn(
                    'fixed inset-0 z-50 bg-black/25 dark:bg-black/65',
                    !isOpen && 'pointer-events-none',
                  )}
                />
              </DialogPrimitive.Overlay>

              {/* Modal Content Card */}
              <DialogPrimitive.Content asChild forceMount>
                <motion.div
                  key="command-palette-content"
                  onPointerMove={handlePointerMove}
                  initial={reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.975, y: -10 }}
                  animate={isOpen && entranceReady
                    ? { opacity: 1, scale: 1, y: 0 }
                    : reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.985, y: -6 }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.24, ease: MOTION_EASE_OUT }}
                  onAnimationComplete={() => {
                    if (!isOpen) setIsMounted(false);
                  }}
                  style={{ transformOrigin: 'top center' }}
                  className={cn(
                    'fixed inset-x-0 mx-auto top-[14dvh] z-50 flex w-[calc(100vw-2rem)] max-w-[620px] flex-col overflow-hidden rounded-[14px] bg-white text-zinc-900 shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_24px_70px_rgba(0,0,0,0.28),0_8px_24px_rgba(0,0,0,0.14)] outline-none dark:bg-[hsl(var(--surface-panel))] dark:text-zinc-100 dark:shadow-[0_1px_0_rgba(255,255,255,0.06)_inset,0_28px_80px_rgba(0,0,0,0.7),0_10px_30px_rgba(0,0,0,0.5)]',
                    !isOpen && 'pointer-events-none',
                  )}
                >
                  <DialogPrimitive.Title className="sr-only">Search threads</DialogPrimitive.Title>
                  <DialogPrimitive.Description className="sr-only">Search and browse saved chat sessions</DialogPrimitive.Description>
        {/* Search */}
        <div className="relative flex h-[52px] items-center gap-2.5 border-b border-black/[0.05] px-4 dark:border-white/[0.05]">
          <Search className="h-4 w-4 shrink-0 text-zinc-400 dark:text-zinc-500" strokeWidth={1.9} />
          <input
            ref={inputRef}
            type="text"
            placeholder="Search chats and commands"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            className="min-w-0 flex-1 border-none bg-transparent text-[14px] font-normal tracking-normal text-zinc-900 outline-none placeholder:text-zinc-400/90 dark:text-zinc-100 dark:placeholder:text-zinc-600"
          />
          <kbd className="pointer-events-none inline-flex h-5 select-none items-center rounded-[6px] border border-foreground/[0.08] bg-foreground/[0.03] px-1.5 text-[10px] font-medium text-muted-foreground">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div className="flex min-h-0 flex-1 flex-col">
        <div ref={scrollContainerRef} className="sidebar-scroll min-h-0 w-full flex-1 max-h-[min(360px,calc(100dvh-190px))] overflow-y-auto px-1.5 pb-1.5 pt-1">
          {entries.length === 0 ? (
            isSearchingServer ? (
              <div className="flex min-h-36 flex-col items-center justify-center px-4 py-8 text-center select-none">
                <Spinner className="mb-3 !h-5 !w-5" />
                <span className={cn('text-sm font-medium', reduceMotion ? 'text-zinc-600 dark:text-zinc-400' : 'thinking-shine')}>
                  Searching chats...
                </span>
              </div>
            ) : (
              <div className="flex min-h-36 flex-col items-center justify-center px-4 py-8 text-center select-none">
                <Search className="mb-3 h-5 w-5 text-zinc-300 dark:text-zinc-700" strokeWidth={1.6} />
                <span className="text-sm font-medium text-zinc-600 dark:text-zinc-400">No matching chats or commands</span>
              </div>
            )
          ) : entries.map((entry, index) => {
            const isSelected = selectedIndex === index;
            const showCategory = index === 0 || entries[index - 1].category !== entry.category;

            return (
              <div key={entry.key}>
                {showCategory && (
                  <p className={cn('select-none px-3 pb-1 text-[11px] font-medium text-zinc-400/90 dark:text-zinc-600', index === 0 ? 'pt-1' : 'pt-2.5')}>
                    {entry.category}
                  </p>
                )}
                <CommandPaletteRow
                  item={entry.item}
                  index={index}
                  isSelected={isSelected}
                  isPointerNavigationEnabled={isPointerNavigationEnabled}
                  onSelect={selectRow}
                  onHighlight={highlightFromPointer}
                />
              </div>
            );
          })}
        </div>

        <div className="flex h-9 shrink-0 select-none items-center justify-between border-t border-black/[0.05] px-4 text-[11px] text-zinc-400 dark:border-white/[0.05] dark:text-zinc-600">
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1.5">
              <kbd className="inline-flex h-4.5 select-none items-center rounded border border-foreground/[0.08] bg-foreground/[0.03] px-1 text-[10px] font-medium">↑↓</kbd>
              navigate
            </span>
            <span className="flex items-center gap-1.5">
              <kbd className="inline-flex h-4.5 select-none items-center rounded border border-foreground/[0.08] bg-foreground/[0.03] px-1 text-[10px] font-medium">↵</kbd>
              select
            </span>
          </span>
          {isSearchingServer && entries.length > 0 && (
            <span className="flex items-center gap-1.5 text-zinc-400 dark:text-zinc-500">
              <Spinner className="!h-3 !w-3" />
              <span className={cn('text-[11px]', reduceMotion ? 'text-zinc-400 dark:text-zinc-500' : 'thinking-shine')}>
                Searching deeper...
              </span>
            </span>
          )}
        </div>
        </div>

          </motion.div>
              </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
