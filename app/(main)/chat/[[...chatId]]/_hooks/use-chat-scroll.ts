"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

// Distance from the end of the transcript below which new content pulls the
// view down. Deliberately tighter than the save threshold: a reader a few
// pixels short of the end is still reading, and moving their viewport is what
// makes a chat look like it is jumping.
const PIN_SLACK_PX = 24;
const SAVE_SLACK_PX = 80;
const SMOOTH_WINDOW_MS = 400;
const MAX_SAVED_POSITIONS = 50;

/** Last offset per chat, bounded so a long session cannot accumulate them. */
export const chatScrollPositions = new Map<string, number>();

export function saveChatScrollPosition(chatId: string | null, scrollTop: number) {
  if (!chatId) return;
  chatScrollPositions.delete(chatId);
  chatScrollPositions.set(chatId, scrollTop);
  if (chatScrollPositions.size > MAX_SAVED_POSITIONS) {
    const oldest = chatScrollPositions.keys().next().value;
    if (oldest !== undefined) chatScrollPositions.delete(oldest);
  }
}

interface Options {
  chatId: string | null;
  hasMessages: boolean;
  isStreaming?: boolean;
}

/**
 * Owns every write to the transcript's scroll offset.
 *
 * The old set-up had the layout effect, a resize observer, a smooth
 * scrollIntoView from the action hooks, and a saved-position restore all
 * writing scrollTop in the same frames, each with its own idea of whether the
 * view was pinned to the end. This keeps one idea: the transcript is either
 * pinned to the bottom (content growth pulls it down) or detached (the view
 * never moves on its own).
 */
export function useChatScroll({ chatId, hasMessages, isStreaming = false }: Options) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const anchoredChatRef = useRef<string | null>(null);
  const ownWriteRef = useRef(false);
  const ownWriteFrameRef = useRef<number | null>(null);
  const smoothUntilRef = useRef(0);
  const saveFrameRef = useRef<number | null>(null);
  const prevStreamingRef = useRef(false);
  const showButtonRef = useRef(false);
  const [showScrollButton, setShowScrollButton] = useState(false);

  const distanceFromBottom = useCallback((el: HTMLElement) => Math.max(
    0,
    el.scrollHeight - (el.scrollTop + el.clientHeight),
  ), []);

  const writeScroll = useCallback((top: number) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    ownWriteRef.current = true;
    el.scrollTop = top;
    if (ownWriteFrameRef.current === null) {
      ownWriteFrameRef.current = requestAnimationFrame(() => {
        ownWriteFrameRef.current = null;
        ownWriteRef.current = false;
      });
    }
  }, []);

  const syncButton = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const next = distanceFromBottom(el) > 200 && el.scrollHeight > el.clientHeight + 200;
    if (next !== showButtonRef.current) {
      showButtonRef.current = next;
      setShowScrollButton(next);
    }
  }, [distanceFromBottom]);

  // Anchor on chat switch or when the first page of a chat lands. Runs in the
  // layout phase, so the browser's very first paint is already at the right
  // offset instead of showing the top of the transcript and correcting after.
  useLayoutEffect(() => {
    if (!chatId) {
      anchoredChatRef.current = null;
      return;
    }
    if (!hasMessages) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    if (anchoredChatRef.current === chatId) return;

    anchoredChatRef.current = chatId;
    const saved = chatScrollPositions.get(chatId);
    if (typeof saved === 'number' && saved >= 0) {
      pinnedRef.current = false;
      writeScroll(saved);
    } else {
      pinnedRef.current = true;
      writeScroll(el.scrollHeight);
    }
    syncButton();
  }, [chatId, hasMessages, writeScroll, syncButton]);

  // Content and viewport both drive height: a growing answer, a widening
  // table, a loading spinner disappearing, or the composer shrinking the
  // container. Correct inside the observer callback so the fix lands before
  // paint rather than as a visible correction a frame later.
  useEffect(() => {
    if (!chatId) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const observer = new ResizeObserver(() => {
      if (pinnedRef.current && Date.now() >= smoothUntilRef.current) {
        writeScroll(container.scrollHeight);
      }
      syncButton();
    });

    observer.observe(container);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => observer.disconnect();
    // hasMessages is a dependency because the content element only mounts once
    // the transcript replaces the empty state; without it the observer would be
    // created while contentRef is still null and the answer would grow unpinned.
  }, [chatId, hasMessages, writeScroll, syncButton]);

  // User intent. Pinning is derived from the real offset after the scroll
  // lands, so a wheel notch, a touch drag, a keyboard page-up, and dragging
  // the scrollbar all detach the same way instead of each needing a heuristic.
  useEffect(() => {
    if (!chatId) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const onScroll = () => {
      if (ownWriteRef.current) return;
      pinnedRef.current = distanceFromBottom(container) <= PIN_SLACK_PX;
      syncButton();
      if (saveFrameRef.current === null) {
        saveFrameRef.current = requestAnimationFrame(() => {
          saveFrameRef.current = null;
          const distance = distanceFromBottom(container);
          saveChatScrollPosition(chatId, distance <= SAVE_SLACK_PX ? -1 : container.scrollTop);
        });
      }
    };

    const detach = () => {
      if (Date.now() < smoothUntilRef.current) return;
      pinnedRef.current = false;
    };
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) detach();
    };
    let touchStartY = 0;
    const onTouchStart = (event: TouchEvent) => {
      touchStartY = event.touches[0]?.clientY ?? 0;
    };
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY ?? touchStartY;
      if (y - touchStartY > 8) detach();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) detach();
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    container.addEventListener('wheel', onWheel, { passive: true });
    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: true });
    container.addEventListener('keydown', onKeyDown);
    return () => {
      container.removeEventListener('scroll', onScroll);
      container.removeEventListener('wheel', onWheel);
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('keydown', onKeyDown);
      if (saveFrameRef.current !== null) {
        cancelAnimationFrame(saveFrameRef.current);
        saveFrameRef.current = null;
      }
    };
  }, [chatId, distanceFromBottom, syncButton]);

  // A new turn starts pinned: submitting a message is a request to watch it.
  useEffect(() => {
    if (isStreaming && !prevStreamingRef.current) {
      const el = scrollContainerRef.current;
      if (el) {
        pinnedRef.current = true;
        writeScroll(el.scrollHeight);
      }
    }
    prevStreamingRef.current = isStreaming;
  }, [isStreaming, writeScroll]);

  const scrollToBottom = useCallback((options?: { smooth?: boolean }) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    // Called by the scroll-to-latest button and by sending a message, so it
    // glides by default; the internal anchors write the offset directly.
    const smooth = options?.smooth ?? true;
    pinnedRef.current = true;
    ownWriteRef.current = true;
    smoothUntilRef.current = smooth ? Date.now() + SMOOTH_WINDOW_MS : 0;
    if (smooth) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
    if (ownWriteFrameRef.current === null) {
      ownWriteFrameRef.current = requestAnimationFrame(() => {
        ownWriteFrameRef.current = null;
        ownWriteRef.current = false;
      });
    }
    syncButton();
  }, [syncButton]);

  useEffect(() => () => {
    if (ownWriteFrameRef.current !== null) cancelAnimationFrame(ownWriteFrameRef.current);
    if (saveFrameRef.current !== null) cancelAnimationFrame(saveFrameRef.current);
  }, []);

  return {
    messagesEndRef,
    scrollContainerRef,
    contentRef,
    showScrollButton,
    scrollToBottom,
  };
}
