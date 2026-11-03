"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';

interface Options {
  chatId: string | null;
  isInitialView: boolean;
  isLoadingRef: MutableRefObject<boolean>;
  isLoading?: boolean;
  messagesCount?: number;
}

export const chatScrollPositions = new Map<string, number>();

export function saveChatScrollPosition(chatId: string | null, scrollTop: number) {
  if (!chatId) return;
  chatScrollPositions.set(chatId, scrollTop);
}

export function useChatScroll({ chatId, isInitialView, isLoadingRef, isLoading, messagesCount = 0 }: Options) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const isAutoScrollLockedRef = useRef(true);
  const initialScrollDoneRef = useRef<string | null>(null);
  const showButtonRef = useRef(false);
  const userTouchingRef = useRef(false);
  const isProgrammaticScrollingRef = useRef(false);
  const programmaticScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const measurementFrameRef = useRef<number | null>(null);
  const [showScrollButton, setShowScrollButton] = useState(false);

  const measureScrollState = useCallback(() => {
    if (measurementFrameRef.current !== null) return;

    measurementFrameRef.current = requestAnimationFrame(() => {
      measurementFrameRef.current = null;
      const container = scrollContainerRef.current;
      if (!container) return;

      const distance = Math.max(
        0,
        container.scrollHeight - (container.scrollTop + container.clientHeight),
      );
      const isAtBottom = distance <= 80;
      if (!isProgrammaticScrollingRef.current) {
        isAutoScrollLockedRef.current = isAtBottom;
      }

      const next = distance > 200 && container.scrollHeight > container.clientHeight + 200;
      if (next !== showButtonRef.current) {
        showButtonRef.current = next;
        setShowScrollButton(next);
      }
    });
  }, []);

  useEffect(() => {
    if (measurementFrameRef.current !== null) {
      cancelAnimationFrame(measurementFrameRef.current);
      measurementFrameRef.current = null;
    }
    showButtonRef.current = false;
    setShowScrollButton(false);
    isAutoScrollLockedRef.current = true;
  }, [chatId]);

  // When a new generation begins, re-lock auto-scroll to bottom
  const prevLoadingRef = useRef(false);
  useEffect(() => {
    if (isLoading && !prevLoadingRef.current) {
      isAutoScrollLockedRef.current = true;
      const c = scrollContainerRef.current;
      if (c) {
        c.scrollTop = c.scrollHeight;
      }
    }
    prevLoadingRef.current = !!isLoading;
  }, [isLoading]);

  // Synchronous layout anchor to saved position or bottom before browser paint
  useLayoutEffect(() => {
    if (!chatId || isInitialView || messagesCount === 0) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    if (initialScrollDoneRef.current !== chatId) {
      initialScrollDoneRef.current = chatId;
      const savedScroll = chatScrollPositions.get(chatId);
      isProgrammaticScrollingRef.current = true;
      if (typeof savedScroll === 'number' && savedScroll >= 0) {
        container.scrollTop = savedScroll;
        const atBottom = container.scrollHeight - (savedScroll + container.clientHeight) <= 80;
        isAutoScrollLockedRef.current = atBottom;
      } else {
        // Default: anchor completely to the bottom showing the latest answer
        container.scrollTop = container.scrollHeight;
        isAutoScrollLockedRef.current = true;
      }
      requestAnimationFrame(() => {
        isProgrammaticScrollingRef.current = false;
      });
    }
  }, [chatId, isInitialView, messagesCount]);

  useEffect(() => {
    if (isInitialView) return;
    const handleScroll = () => {
      const container = scrollContainerRef.current;
      if (container) {
        const distance = Math.max(
          0,
          container.scrollHeight - (container.scrollTop + container.clientHeight),
        );
        const isAtBottom = distance <= 80;
        if (!isProgrammaticScrollingRef.current) {
          isAutoScrollLockedRef.current = isAtBottom;
        } else if (isAtBottom) {
          isProgrammaticScrollingRef.current = false;
          isAutoScrollLockedRef.current = true;
        }

        if (chatId) {
          chatScrollPositions.set(chatId, isAtBottom ? -1 : container.scrollTop);
        }
      }

      const isTouchViewport = window.innerWidth < 1024
        || /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
        || 'ontouchstart' in window
        || navigator.maxTouchPoints > 0;
      if (isTouchViewport && !isLoadingRef.current && userTouchingRef.current) {
        const activeElement = document.activeElement;
        if (activeElement && ['INPUT', 'TEXTAREA', 'BUTTON'].includes(activeElement.tagName)) {
          (activeElement as HTMLElement).blur();
        }
      }
      measureScrollState();
    };

    const handleWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) {
        // Explicit user intent to scroll upward
        isProgrammaticScrollingRef.current = false;
        isAutoScrollLockedRef.current = false;
      }
    };

    let touchStartY = 0;
    const touchStart = (e: TouchEvent) => {
      userTouchingRef.current = true;
      if (e.touches.length > 0) {
        touchStartY = e.touches[0].clientY;
      }
    };
    const touchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        const deltaY = e.touches[0].clientY - touchStartY;
        // Finger dragging downward scrolls viewport upward
        if (deltaY > 8) {
          isProgrammaticScrollingRef.current = false;
          isAutoScrollLockedRef.current = false;
        }
      }
    };
    const touchEnd = () => {
      userTouchingRef.current = false;
    };

    const container = scrollContainerRef.current;
    if (!container) return;
    measureScrollState();
    container.addEventListener('scroll', handleScroll, { passive: true });
    container.addEventListener('wheel', handleWheel, { passive: true });
    container.addEventListener('touchstart', touchStart, { passive: true });
    container.addEventListener('touchmove', touchMove, { passive: true });
    container.addEventListener('touchend', touchEnd, { passive: true });
    container.addEventListener('touchcancel', touchEnd, { passive: true });
    return () => {
      container.removeEventListener('scroll', handleScroll);
      container.removeEventListener('wheel', handleWheel);
      container.removeEventListener('touchstart', touchStart);
      container.removeEventListener('touchmove', touchMove);
      container.removeEventListener('touchend', touchEnd);
      container.removeEventListener('touchcancel', touchEnd);
    };
  }, [chatId, isInitialView, isLoadingRef, measureScrollState]);

  useEffect(() => {
    if (!chatId || isInitialView) return;
    const container = scrollContainerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;

    const observer = new ResizeObserver(() => {
      const c = scrollContainerRef.current;
      if (!c) return;

      // Keep pinned to the bottom ONLY when auto-scroll is locked (user has not scrolled up).
      // This callback runs after layout and before paint, so the height change and the scroll
      // that answers it land in the same frame. Deferring the write to an animation frame
      // painted the growth first and pulled it back a frame later - a hop on every height change.
      if (isAutoScrollLockedRef.current) {
        isProgrammaticScrollingRef.current = true;
        c.scrollTop = c.scrollHeight;
        requestAnimationFrame(() => {
          isProgrammaticScrollingRef.current = false;
        });
      }
      measureScrollState();
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [chatId, isInitialView, measureScrollState]);

  useEffect(() => () => {
    if (measurementFrameRef.current !== null) {
      cancelAnimationFrame(measurementFrameRef.current);
    }
    if (programmaticScrollTimerRef.current !== null) {
      clearTimeout(programmaticScrollTimerRef.current);
    }
  }, []);

  const scrollToBottom = useCallback(() => {
    isAutoScrollLockedRef.current = true;
    isProgrammaticScrollingRef.current = true;
    if (programmaticScrollTimerRef.current !== null) {
      clearTimeout(programmaticScrollTimerRef.current);
    }
    programmaticScrollTimerRef.current = setTimeout(() => {
      isProgrammaticScrollingRef.current = false;
    }, 600);

    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
    } else {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
    measureScrollState();
  }, [measureScrollState]);

  return {
    messagesEndRef,
    scrollContainerRef,
    contentRef,
    showScrollButton,
    scrollToBottom,
  };
}
