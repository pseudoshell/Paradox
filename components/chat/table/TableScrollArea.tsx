"use client";

import { forwardRef, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { CHAT_CANVAS_WIDTH_VAR, CHAT_COLUMN_WIDTH_VAR } from './use-chat-canvas-width';

const canvasWidth = `var(${CHAT_CANVAS_WIDTH_VAR}, 100%)`;
const columnWidth = `var(${CHAT_COLUMN_WIDTH_VAR}, 100%)`;

/**
 * Escapes the message column: the scroll surface spans the whole chat canvas so
 * a wide table can be read across the window instead of inside the readable
 * measure. The leading gutter keeps the first column lined up with the prose at
 * rest, and the table's own min-width keeps a narrow table as wide as the text.
 *
 * Without the canvas variables every term collapses to zero and the surface
 * behaves like a plain scroller.
 */
const breakoutStyle: CSSProperties = {
  width: canvasWidth,
  marginInline: `calc((${columnWidth} - ${canvasWidth}) / 2)`,
  paddingInlineStart: `calc((${canvasWidth} - ${columnWidth}) / 2)`,
  paddingInlineEnd: '1rem',
};

export const TableScrollArea = forwardRef<HTMLDivElement, {
  children: ReactNode;
  className?: string;
}>(function TableScrollArea({ children, className }, ref) {
  return (
    <div
      ref={ref}
      style={breakoutStyle}
      className={cn('overflow-x-auto custom-scrollbar', className)}
      tabIndex={0}
      role="region"
      aria-label="Scrollable table"
    >
      {children}
    </div>
  );
});
