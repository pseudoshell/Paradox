"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';

interface Options {
  chatId: string | null;
  isInitialView: boolean;
  isLoadingRef: MutableRefObject<boolean>;
  messagesCount?: number;
}

export const chatScrollPositions = new Map<string, number>();

export function saveChatScrollPosition(chatId: string | null, scrollTop: number) {
  if (!chatId) return;
  chatScrollPositions.set(chatId, scrollTop);
}

export function useChatScroll({ chatId, isInitialView, isLoadingRef, messagesCount = 0 }: Options) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const isAutoScrollLockedRef = useRef(true);
  const initialScrollDoneRef = useRef<string | null>(null);
  const showButtonRef = useRef(false);
  const userTouchingRef = useRef(false);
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
      isAutoScrollLockedRef.current = isAtBottom;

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

  // Synchronous layout anchor to saved position or bottom before browser paint
  useLayoutEffect(() => {
    if (!chatId || isInitialView || messagesCount === 0) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    if (initialScrollDoneRef.current !== chatId) {
      initialScrollDoneRef.current = chatId;
      const savedScroll = chatScrollPositions.get(chatId);
      if (typeof savedScroll === 'number' && savedScroll >= 0) {
        container.scrollTop = savedScroll;
        const atBottom = container.scrollHeight - (savedScroll + container.clientHeight) <= 80;
        isAutoScrollLockedRef.current = atBottom;
      } else {
        // Default: anchor completely to the bottom showing the latest answer
        container.scrollTop = container.scrollHeight;
        isAutoScrollLockedRef.current = true;
      }
    }
  }, [chatId, isInitialView, messagesCount]);

  useEffect(() => {
    if (isInitialView) return;
    const handleScroll = () => {
      const container = scrollContainerRef.current;
      if (container && chatId) {
        const isAtBottom = container.scrollHeight - (container.scrollTop + container.clientHeight) <= 80;
        chatScrollPositions.set(chatId, isAtBottom ? -1 : container.scrollTop);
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
    const touchStart = () => { userTouchingRef.current = true; };
    const touchEnd = () => { userTouchingRef.current = false; };
    const container = scrollContainerRef.current;
    if (!container) return;
    measureScrollState();
    container.addEventListener('scroll', handleScroll, { passive: true });
    container.addEventListener('touchstart', touchStart, { passive: true });
    container.addEventListener('touchend', touchEnd, { passive: true });
    container.addEventListener('touchcancel', touchEnd, { passive: true });
    return () => {
      container.removeEventListener('scroll', handleScroll);
      container.removeEventListener('touchstart', touchStart);
      container.removeEventListener('touchend', touchEnd);
      container.removeEventListener('touchcancel', touchEnd);
    };
  }, [chatId, isInitialView, isLoadingRef, measureScrollState]);

  useEffect(() => {
    if (!chatId || isInitialView) return;
    const container = scrollContainerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;

    let resizeFrame: number | null = null;
    const observer = new ResizeObserver(() => {
      if (resizeFrame !== null) return;
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = null;
        const c = scrollContainerRef.current;
        if (!c) return;

        // When actively streaming new assistant tokens OR locked to the bottom, keep pinned to bottom as content expands
        if (isLoadingRef.current || isAutoScrollLockedRef.current) {
          c.scrollTop = c.scrollHeight;
          isAutoScrollLockedRef.current = true;
        }
        measureScrollState();
      });
    });
    observer.observe(content);
    return () => {
      if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
      observer.disconnect();
    };
  }, [chatId, isInitialView, isLoadingRef, measureScrollState]);

  useEffect(() => () => {
    if (measurementFrameRef.current !== null) {
      cancelAnimationFrame(measurementFrameRef.current);
    }
  }, []);

  const scrollToBottom = useCallback(() => {
    isAutoScrollLockedRef.current = true;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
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
