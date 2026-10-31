"use client";

import { forwardRef, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { CHAT_CANVAS_WIDTH_VAR, CHAT_COLUMN_WIDTH_VAR } from './use-chat-canvas-width';

const canvasWidth = `var(${CHAT_CANVAS_WIDTH_VAR}, 100%)`;
const columnWidth = `var(${CHAT_COLUMN_WIDTH_VAR}, 100%)`;

/**
 * Escapes the message column to the right: a wide table is read out to the edge
 * of the chat canvas instead of inside the readable measure. The surface starts
 * level with the prose so the horizontal scrollbar never runs across the empty
 * gutter, and the table's own min-width keeps a narrow table as wide as the
 * text.
 *
 * Without the canvas variables every term collapses to zero and the surface
 * behaves like a plain scroller.
 */
const gutter = `calc((${canvasWidth} - ${columnWidth}) / 2)`;

const breakoutStyle: CSSProperties = {
  width: `calc(${canvasWidth} - ${gutter})`,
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
