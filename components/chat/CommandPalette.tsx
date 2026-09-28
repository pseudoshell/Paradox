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
import {
  CommandPaletteRow,
  type CommandPaletteItem,
} from '@/components/chat/command-palette/CommandPaletteRow';
import {
  COMMAND_ACTIONS,
  COMMAND_ACTIONS_BY_ID,
} from '@/components/chat/command-palette/registry';
import { useCommandPaletteNavigation } from '@/components/chat/command-palette/use-command-palette-navigation';

export interface CommandPaletteChat {
  createdAt: number;
  id: string;
  modelMode: string;
  parentChatId?: string | null;
  title: string;
  updatedAt?: number;
}

function mapToCommandPaletteChat(item: {
  id: string;
  title: string;
  modelId?: string;
  mode?: string;
  parentChatId?: string | null;
  createdAt: string | number;
  updatedAt?: string | number;
}): CommandPaletteChat {
  return {
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : new Date(item.createdAt).getTime(),
    id: item.id,
    modelMode: item.modelId || item.mode || 'chat',
    parentChatId: item.parentChatId ?? null,
    title: item.title,
    updatedAt: item.updatedAt
      ? typeof item.updatedAt === 'number'
        ? item.updatedAt
        : new Date(item.updatedAt).getTime()
      : undefined,
  };
}

function getInitialCommandPaletteChats(): CommandPaletteChat[] {
  if (typeof window === 'undefined') return [];
  try {
    const snapshot = getSidebarHistorySnapshot();
    if (snapshot.chats && snapshot.chats.length > 0) {
      return snapshot.chats.map(mapToCommandPaletteChat);
    }
    const cached = getCachedSidebarChats();
    if (cached && cached.length > 0) {
      return cached.map(mapToCommandPaletteChat);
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

export function CommandPalette({ isOpen, onClose, onNavigate, onOpenSettings }: CommandPaletteProps) {
  const reduceMotion = useReducedMotion();
  const entranceReady = usePreparedEntrance(isOpen);
  const [searchQuery, setSearchQuery] = useState('');
  const [chats, setChats] = useState<CommandPaletteChat[]>(getInitialCommandPaletteChats);
  const [filteredChats, setFilteredChats] = useState<CommandPaletteChat[]>([]);
  const [isSearchingServer, setIsSearchingServer] = useState(false);
  const [isMounted, setIsMounted] = useState(isOpen);
  const inputRef = useRef<HTMLInputElement>(null);

  // Synchronize reactively with sidebar history store (instant updates on create, rename, delete)
  useEffect(() => {
    return subscribeSidebarHistory(() => {
      const snapshot = getSidebarHistorySnapshot();
      if (snapshot.chats) {
        setChats((current) => {
          const sidebarMapped = snapshot.chats!.map(mapToCommandPaletteChat);
          const sidebarIds = new Set(sidebarMapped.map((c) => c.id));
          const preservedOlder = current.filter((c) => !sidebarIds.has(c.id));
          return [...sidebarMapped, ...preservedOlder];
        });
      }
    });
  }, []);

  // Pre-warm full 50-chat cloud list on background mount so search index is warm immediately
  useEffect(() => {
    let active = true;
    listCloudChats({ limit: 50 })
      .then((page) => {
        if (!active) return;
        setChats(page.chats.map(mapToCommandPaletteChat));
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  // Revalidate on open if user was idle on the page
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    listCloudChats({ limit: 50 })
      .then((page) => {
        if (!active) return;
        setChats(page.chats.map(mapToCommandPaletteChat));
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [isOpen]);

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

  // Update filteredChats dynamically: instant local filtering + debounced cloud search for older chats
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setFilteredChats(chats.slice(0, 5));
      setIsSearchingServer(false);
      return;
    }

    const lower = trimmed.toLowerCase();
    // 1. Instant local filter across already-loaded chats (0ms delay)
    const localMatches = chats.filter((c) =>
      c.title.toLowerCase().includes(lower),
    );
    const sortedLocal = [...localMatches].sort((a, b) => {
      const timeA = a.updatedAt ?? a.createdAt;
      const timeB = b.updatedAt ?? b.createdAt;
      return timeB - timeA;
    });
    setFilteredChats(sortedLocal);

    // 2. Debounced cloud search (250ms) to search full account history including older chats
    setIsSearchingServer(true);
    const controller = new AbortController();

    const timer = setTimeout(() => {
      listCloudChats({
        limit: 20,
        query: trimmed,
        signal: controller.signal,
      })
        .then((page) => {
          const serverMatches = page.chats.map(mapToCommandPaletteChat);
          setFilteredChats((current) => {
            const existingIds = new Set(current.map((c) => c.id));
            const newMatches = serverMatches.filter((c) => !existingIds.has(c.id));
            if (newMatches.length === 0) return current;
            const merged = [...current, ...newMatches];
            return merged.sort((a, b) => {
              const timeA = a.updatedAt ?? a.createdAt;
              const timeB = b.updatedAt ?? b.createdAt;
              return timeB - timeA;
            });
          });
          setIsSearchingServer(false);
        })
        .catch((err) => {
          if (err?.name === 'AbortError') return;
          setIsSearchingServer(false);
        });
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, chats]);


  // Flat list of items mapping visual structure for perfect arrow navigation
  const flatItems = useMemo(() => {
    const items: CommandPaletteItem[] = [];
    const query = searchQuery.trim().toLowerCase();

    COMMAND_ACTIONS
      .filter((action) => {
        if (!query) return true;
        return action.title.toLowerCase().includes(query) || action.keywords.some((keyword) => keyword.includes(query));
      })
      .forEach((action) => items.push({ type: 'action', id: action.id, title: action.title }));

    // Date grouping categories
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const startOfYesterday = new Date(startOfToday);
    startOfYesterday.setDate(startOfYesterday.getDate() - 1);

    const todayList = filteredChats.filter((c) => (c.updatedAt ?? c.createdAt) >= startOfToday.getTime());
    const yesterdayList = filteredChats.filter(
      (c) =>
        (c.updatedAt ?? c.createdAt) < startOfToday.getTime() &&
        (c.updatedAt ?? c.createdAt) >= startOfYesterday.getTime()
    );
    const earlierList = filteredChats.filter((c) => (c.updatedAt ?? c.createdAt) < startOfYesterday.getTime());

    todayList.forEach((c) => items.push({ type: 'chat', id: c.id, parentChatId: c.parentChatId, title: c.title, updatedAt: c.updatedAt ?? c.createdAt, createdAt: c.createdAt }));
    yesterdayList.forEach((c) => items.push({ type: 'chat', id: c.id, parentChatId: c.parentChatId, title: c.title, updatedAt: c.updatedAt ?? c.createdAt, createdAt: c.createdAt }));
    earlierList.forEach((c) => items.push({ type: 'chat', id: c.id, parentChatId: c.parentChatId, title: c.title, updatedAt: c.updatedAt ?? c.createdAt, createdAt: c.createdAt }));

    return items;
  }, [filteredChats, searchQuery]);

  // Trigger select action
  const triggerAction = useCallback((index: number) => {
    const item = flatItems[index];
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
  }, [flatItems, onClose, onNavigate, onOpenSettings]);

  const {
    selectedIndex,
    setSelectedIndex,
    scrollContainerRef,
    handlePointerMove,
    highlightFromPointer,
    handleKeyDown,
    isPointerNavigationEnabled,
  } = useCommandPaletteNavigation({
    itemCount: flatItems.length,
    isOpen,
    onSelect: triggerAction,
  });

  // Date categories variables for rendering headers
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);

  const getCategory = (item: CommandPaletteItem) => {
    if (item.type === 'action') return 'Actions';
    if (item.updatedAt >= startOfToday.getTime()) return 'Today';
    if (item.updatedAt >= startOfYesterday.getTime()) return 'Yesterday';
    return 'Last 7 Days';
  };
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
                    'fixed inset-0 z-50 bg-black/20 backdrop-blur-[2px] dark:bg-black/60',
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
                    ? { opacity: 0, x: '-50%' }
                    : { opacity: 0, scale: 0.975, x: '-50%', y: -10 }}
                  animate={isOpen && entranceReady
                    ? { opacity: 1, scale: 1, x: '-50%', y: 0 }
                    : reduceMotion
                    ? { opacity: 0, x: '-50%' }
                    : { opacity: 0, scale: 0.985, x: '-50%', y: -6 }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.24, ease: MOTION_EASE_OUT }}
                  onAnimationComplete={() => {
                    if (!isOpen) setIsMounted(false);
                  }}
                  style={{ transformOrigin: 'top center', willChange: 'transform, opacity' }}
                  className={cn(
                    'fixed left-1/2 top-[14dvh] z-50 flex w-[calc(100vw-2rem)] max-w-[620px] flex-col overflow-hidden rounded-[14px] bg-white/[0.97] text-zinc-900 shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_24px_70px_rgba(0,0,0,0.28),0_8px_24px_rgba(0,0,0,0.14)] outline-none backdrop-blur-[28px] backdrop-saturate-[1.25] dark:bg-[hsl(var(--surface-panel)/0.99)] dark:text-zinc-100 dark:shadow-[0_1px_0_rgba(255,255,255,0.06)_inset,0_28px_80px_rgba(0,0,0,0.7),0_10px_30px_rgba(0,0,0,0.5)]',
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
          {flatItems.length === 0 ? (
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
          ) : flatItems.map((item, index) => {
            const isSelected = selectedIndex === index;
            const category = getCategory(item);
            const previousCategory = index > 0 ? getCategory(flatItems[index - 1]) : null;
            const categoryHeader = category !== previousCategory ? category : null;

            return (
              <div key={`${item.type}-${item.id}`}>
                {categoryHeader && (
                  <p className={cn('select-none px-3 pb-1 text-[11px] font-medium text-zinc-400/90 dark:text-zinc-600', index === 0 ? 'pt-1' : 'pt-2.5')}>
                    {categoryHeader}
                  </p>
                )}
                <CommandPaletteRow
                  item={item}
                  index={index}
                  isSelected={isSelected}
                  reduceMotion={Boolean(reduceMotion)}
                  isPointerNavigationEnabled={isPointerNavigationEnabled}
                  onSelect={() => triggerAction(index)}
                  onHighlight={() => highlightFromPointer(index)}
                />
              </div>
            );
          })}
        </div>

        <div className="flex h-9 shrink-0 select-none items-center justify-between border-t border-black/[0.05] px-4 text-[10.5px] text-zinc-400 dark:border-white/[0.05] dark:text-zinc-600">
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1.5">
              <kbd className="inline-flex h-4.5 select-none items-center rounded border border-foreground/[0.08] bg-foreground/[0.03] px-1 text-[9.5px] font-medium">↑↓</kbd>
              navigate
            </span>
            <span className="flex items-center gap-1.5">
              <kbd className="inline-flex h-4.5 select-none items-center rounded border border-foreground/[0.08] bg-foreground/[0.03] px-1 text-[9.5px] font-medium">↵</kbd>
              select
            </span>
          </span>
          {isSearchingServer && flatItems.length > 0 && (
            <span className="flex items-center gap-1.5 text-zinc-400 dark:text-zinc-500">
              <Spinner className="!h-3 !w-3" />
              <span className={cn('text-[10.5px]', reduceMotion ? 'text-zinc-400 dark:text-zinc-500' : 'thinking-shine')}>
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
