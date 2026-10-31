"use client";

import { useEffect, type RefObject } from 'react';

/**
 * Wide content — tables today — breaks out of the centred message column to use
 * the whole chat canvas, which needs two lengths the CSS cannot derive on its
 * own: the canvas width and the column's content width. Publishing them as
 * custom properties instead of React state keeps the observer from re-rendering
 * the conversation every time the layout resizes.
 */
export const CHAT_CANVAS_WIDTH_VAR = '--chat-canvas-width';
export const CHAT_COLUMN_WIDTH_VAR = '--chat-column-width';

function contentWidth(element: HTMLElement) {
  const style = window.getComputedStyle(element);
  const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
  return Math.max(0, element.clientWidth - padding);
}

export function useChatCanvasWidth(
  canvasRef: RefObject<HTMLElement | null>,
  columnRef?: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const column = columnRef?.current;

    const publish = () => {
      canvas.style.setProperty(CHAT_CANVAS_WIDTH_VAR, `${canvas.clientWidth}px`);
      if (column) {
        canvas.style.setProperty(CHAT_COLUMN_WIDTH_VAR, `${contentWidth(column)}px`);
      }
    };

    publish();
    const observer = new ResizeObserver(publish);
    // content-box so a vertical scrollbar appearing also updates the width
    observer.observe(canvas, { box: 'content-box' });
    if (column) observer.observe(column, { box: 'content-box' });

    return () => {
      observer.disconnect();
      canvas.style.removeProperty(CHAT_CANVAS_WIDTH_VAR);
      canvas.style.removeProperty(CHAT_COLUMN_WIDTH_VAR);
    };
  }, [canvasRef, columnRef]);
}
