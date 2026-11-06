"use client";

import {
  useState,
  useRef,
  useEffect,
  useCallback,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';

interface UseCommandPaletteNavigationOptions {
  itemCount: number;
  isOpen: boolean;
  onSelect: (index: number) => void;
}

export function useCommandPaletteNavigation({
  itemCount,
  isOpen,
  onSelect,
}: UseCommandPaletteNavigationOptions) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isPointerNavigationEnabled, setIsPointerNavigationEnabled] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isKeyboardNavActiveRef = useRef(false);
  const lastMousePosRef = useRef({ x: -1, y: -1 });

  // Reset navigation state whenever the palette opens or closes
  useEffect(() => {
    if (!isOpen) return;

    setSelectedIndex(0);
    isKeyboardNavActiveRef.current = false;
    setIsPointerNavigationEnabled(false);
    lastMousePosRef.current = { x: -1, y: -1 };

    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [isOpen]);

  // A query change re-sorts the list, so the selection starts at the top again.
  useEffect(() => {
    if (!isOpen) return;
    isKeyboardNavActiveRef.current = false;
  }, [isOpen, itemCount]);

  // Keep selectedIndex within bounds when the filtered itemCount changes
  useEffect(() => {
    setSelectedIndex((current) => {
      if (itemCount === 0) return 0;
      return Math.min(Math.max(0, current), itemCount - 1);
    });
  }, [itemCount]);

  // Keep the keyboard selection in view. Only keyboard navigation moves the
  // list: scrolling that followed the pointer would fight the wheel, because
  // rows passing under a still cursor still count as hover.
  useEffect(() => {
    if (!isKeyboardNavActiveRef.current) return;
    const container = scrollContainerRef.current;
    if (!container || itemCount === 0) return;

    const element = container.querySelector<HTMLElement>(`[data-index="${selectedIndex}"]`);
    if (!element) return;

    const containerRect = container.getBoundingClientRect();
    const elementRect = element.getBoundingClientRect();

    // 8px padding keeps category headers and edge items comfortably visible
    const PADDING = 8;

    if (elementRect.top < containerRect.top + PADDING) {
      container.scrollTop -= containerRect.top + PADDING - elementRect.top;
    } else if (elementRect.bottom > containerRect.bottom - PADDING) {
      container.scrollTop += elementRect.bottom - (containerRect.bottom - PADDING);
    }
  }, [selectedIndex, itemCount]);

  // Pointer move handler: only activates pointer selection if the user genuinely moved the mouse
  const handlePointerMove = useCallback((e: PointerEvent) => {
    // Ignore synthetic scroll-induced pointer events where the cursor remained stationary
    if (
      e.clientX === lastMousePosRef.current.x &&
      e.clientY === lastMousePosRef.current.y
    ) {
      return;
    }

    lastMousePosRef.current = { x: e.clientX, y: e.clientY };
    isKeyboardNavActiveRef.current = false;
    setIsPointerNavigationEnabled(true);
  }, []);

  // Row highlight handler: ignored while keyboard navigation is actively in
  // flight, and a no-op when the row is already selected, so a hover across
  // the list cannot cause a render it does not need.
  const highlightFromPointer = useCallback((index: number) => {
    if (isKeyboardNavActiveRef.current) return;
    setSelectedIndex((current) => (current === index ? current : index));
  }, []);

  // Keyboard navigation: supports arrows, Home, End, PageUp, PageDown, Enter, and Emacs keys
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (itemCount === 0) return;

      const isEmacsNext = event.ctrlKey && (event.key === 'n' || event.key === 'j');
      const isEmacsPrev = event.ctrlKey && (event.key === 'p' || event.key === 'k');

      if (event.key === 'ArrowDown' || isEmacsNext) {
        event.preventDefault();
        event.stopPropagation();
        isKeyboardNavActiveRef.current = true;
        setIsPointerNavigationEnabled(false);
        setSelectedIndex((prev) => Math.min(prev + 1, itemCount - 1));
      } else if (event.key === 'ArrowUp' || isEmacsPrev) {
        event.preventDefault();
        event.stopPropagation();
        isKeyboardNavActiveRef.current = true;
        setIsPointerNavigationEnabled(false);
        setSelectedIndex((prev) => Math.max(prev - 1, 0));
      } else if (event.key === 'Home') {
        event.preventDefault();
        event.stopPropagation();
        isKeyboardNavActiveRef.current = true;
        setIsPointerNavigationEnabled(false);
        setSelectedIndex(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        event.stopPropagation();
        isKeyboardNavActiveRef.current = true;
        setIsPointerNavigationEnabled(false);
        setSelectedIndex(itemCount - 1);
      } else if (event.key === 'PageDown') {
        event.preventDefault();
        event.stopPropagation();
        isKeyboardNavActiveRef.current = true;
        setIsPointerNavigationEnabled(false);
        setSelectedIndex((prev) => Math.min(prev + 5, itemCount - 1));
      } else if (event.key === 'PageUp') {
        event.preventDefault();
        event.stopPropagation();
        isKeyboardNavActiveRef.current = true;
        setIsPointerNavigationEnabled(false);
        setSelectedIndex((prev) => Math.max(prev - 5, 0));
      } else if (event.key === 'Enter') {
        if (!event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          onSelect(selectedIndex);
        }
      }
    },
    [itemCount, onSelect, selectedIndex],
  );

  return {
    selectedIndex,
    setSelectedIndex,
    scrollContainerRef,
    handlePointerMove,
    highlightFromPointer,
    handleKeyDown,
    isPointerNavigationEnabled,
  };
}
