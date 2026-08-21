"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';

interface Options {
  chatId: string | null;
  isInitialView: boolean;
  isLoadingRef: MutableRefObject<boolean>;
}

export function useChatScroll({ chatId, isInitialView, isLoadingRef }: Options) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const isAutoScrollLockedRef = useRef(true);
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

  useEffect(() => {
    if (isInitialView) return;
    const handleScroll = () => {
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
  }, [isInitialView, isLoadingRef, measureScrollState]);

  useEffect(() => {
    if (!chatId || isInitialView) return;
    const container = scrollContainerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;
    container.scrollTop = container.scrollHeight;
    isAutoScrollLockedRef.current = true;

    const observer = new ResizeObserver(() => {
      if (isAutoScrollLockedRef.current) {
        container.scrollTop = container.scrollHeight;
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
