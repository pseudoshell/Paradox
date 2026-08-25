"use client";

import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';

import { Search } from 'lucide-react';
import { listCloudChats } from '@/lib/chats/client';
import { cn } from '@/lib/utils';
import { motion, useReducedMotion } from 'framer-motion';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { MOTION_EASE_OUT } from '@/lib/motion';
import { usePreparedEntrance } from '@/hooks/use-prepared-entrance';
import {
  CommandPaletteRow,
  type CommandPaletteItem,
} from '@/components/chat/command-palette/CommandPaletteRow';
import {
  COMMAND_ACTIONS,
  COMMAND_ACTIONS_BY_ID,
} from '@/components/chat/command-palette/registry';

export interface CommandPaletteChat {
  createdAt: number;
  id: string;
  modelMode: string;
  title: string;
  updatedAt?: number;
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
  const [chats, setChats] = useState<CommandPaletteChat[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [filteredChats, setFilteredChats] = useState<CommandPaletteChat[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isMounted, setIsMounted] = useState(isOpen);
  const [isPointerNavigationEnabled, setIsPointerNavigationEnabled] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const pointerNavigationEnabledRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    listCloudChats({ limit: 50 })
      .then((page) => {
        if (!active) return;
        const mapped = page.chats.map((c) => ({
          createdAt: new Date(c.createdAt).getTime(),
          id: c.id,
          modelMode: c.modelId,
          title: c.title,
          updatedAt: new Date(c.updatedAt).getTime(),
        }));
        setChats(mapped);
        setTotalCount(mapped.length);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [isOpen]);



  useLayoutEffect(() => {
    if (!isOpen) return;

    pointerNavigationEnabledRef.current = false;
    setIsPointerNavigationEnabled(false);
  }, [isOpen]);

  const enablePointerNavigation = useCallback(() => {
    if (pointerNavigationEnabledRef.current) return;

    pointerNavigationEnabledRef.current = true;
    setIsPointerNavigationEnabled(true);
  }, []);

  const highlightFromPointer = useCallback((index: number) => {
    if (!pointerNavigationEnabledRef.current) return;
    setSelectedIndex(index);
  }, []);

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

  // Reset transient palette state when it opens.
  useEffect(() => {
    if (!isOpen) return;

    setSearchQuery('');
    setSelectedIndex(0);

    // Focus input on open
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 50);

    return () => clearTimeout(timer);
  }, [isOpen]);

  // Update filteredChats dynamically (searches loaded threads when query is entered)
  useEffect(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      setFilteredChats(chats.slice(0, 5));
      return;
    }

    const filtered = chats.filter((c) =>
      c.title.toLowerCase().includes(query),
    );
    const sorted = [...filtered].sort((a, b) => {
      const timeA = a.updatedAt ?? a.createdAt;
      const timeB = b.updatedAt ?? b.createdAt;
      return timeB - timeA;
    });
    setFilteredChats(sorted);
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

    todayList.forEach((c) => items.push({ type: 'chat', id: c.id, title: c.title, updatedAt: c.updatedAt ?? c.createdAt, createdAt: c.createdAt }));
    yesterdayList.forEach((c) => items.push({ type: 'chat', id: c.id, title: c.title, updatedAt: c.updatedAt ?? c.createdAt, createdAt: c.createdAt }));
    earlierList.forEach((c) => items.push({ type: 'chat', id: c.id, title: c.title, updatedAt: c.updatedAt ?? c.createdAt, createdAt: c.createdAt }));

    return items;
  }, [filteredChats, searchQuery]);

  useEffect(() => {
    setSelectedIndex((index) => {
      if (flatItems.length === 0) return 0;
      return Math.min(index, flatItems.length - 1);
    });
  }, [flatItems.length]);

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

  // Radix handles Escape; this listener owns list navigation and selection.
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (flatItems.length === 0) return;
        setSelectedIndex((previous) => (previous + 1) % flatItems.length);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (flatItems.length === 0) return;
        setSelectedIndex((previous) => (previous - 1 + flatItems.length) % flatItems.length);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        triggerAction(selectedIndex);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [flatItems.length, isOpen, selectedIndex, triggerAction]);

  // Scroll selected active item into view
  useEffect(() => {
    const element = containerRef.current?.querySelector(`[data-index="${selectedIndex}"]`);
    if (element) {
      element.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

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
                  ref={containerRef}
                  onPointerMoveCapture={enablePointerNavigation}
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
        <div className="relative flex h-[52px] items-center gap-2.5 border-b border-black/[0.065] px-4 dark:border-white/[0.075]">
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
            className="min-w-0 flex-1 border-none bg-transparent text-[14px] font-normal tracking-normal text-zinc-900 outline-none placeholder:text-zinc-400/90 dark:text-zinc-100 dark:placeholder:text-zinc-600"
          />
          <kbd className="pointer-events-none inline-flex h-5 select-none items-center rounded-[6px] border border-foreground/[0.08] bg-foreground/[0.03] px-1.5 text-[10px] font-medium text-muted-foreground">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div className="relative min-h-0 flex-1">
        <div className="sidebar-scroll max-h-[min(420px,calc(100dvh-150px))] space-y-px overflow-y-auto px-1.5 pb-10 pt-1.5">
          {flatItems.length === 0 ? (
            <div className="flex min-h-32 flex-col items-center justify-center px-4 py-8 text-center select-none">
              <Search className="mb-3 h-5 w-5 text-zinc-300 dark:text-zinc-700" strokeWidth={1.6} />
              <span className="text-sm font-medium text-zinc-600 dark:text-zinc-400">No matching chats or commands</span>
            </div>
          ) : flatItems.map((item, index) => {
            const isSelected = selectedIndex === index;
            const category = getCategory(item);
            const previousCategory = index > 0 ? getCategory(flatItems[index - 1]) : null;
            const categoryHeader = category !== previousCategory ? category : null;

            return (
              <div key={`${item.type}-${item.id}`}>
                {categoryHeader && (
                  <p className={cn('select-none px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-zinc-400/80 dark:text-zinc-600', index === 0 ? 'pt-1.5' : 'pt-3')}>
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

        <div className="command-palette-footer-blur pointer-events-none absolute inset-x-0 bottom-0 z-10 h-12" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex h-9 select-none items-center justify-between px-4 text-[10.5px] text-zinc-400 dark:text-zinc-600">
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
          <span>
            {totalCount} {totalCount === 1 ? 'thread' : 'threads'}
          </span>
        </div>
        </div>

          </motion.div>
              </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
