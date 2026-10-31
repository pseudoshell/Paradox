"use client";

import { forwardRef, useRef, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { TableScrollbar } from './TableScrollbar';
import { CHAT_CANVAS_WIDTH_VAR, CHAT_COLUMN_WIDTH_VAR } from './use-chat-canvas-width';

const canvasWidth = `var(${CHAT_CANVAS_WIDTH_VAR}, 100%)`;
const columnWidth = `var(${CHAT_COLUMN_WIDTH_VAR}, 100%)`;

/**
 * Escapes the message column: the surface spans the whole chat canvas so a wide
 * table can be read across the window instead of inside the readable measure,
 * while the leading gutter keeps the first column lined up with the prose at
 * rest and lets the table travel into that gap as it scrolls.
 *
 * The native scrollbar is off - it would span the empty gutter too - and
 * TableScrollbar draws in its place, pinned to the table's own box.
 *
 * Without the canvas variables every term collapses to zero and the surface
 * behaves like a plain scroller.
 */
const gutter = `calc((${canvasWidth} - ${columnWidth}) / 2)`;

const shellStyle: CSSProperties = {
  width: canvasWidth,
  marginInline: `calc(${gutter} * -1)`,
};

const surfaceStyle: CSSProperties = {
  paddingInlineStart: gutter,
  paddingInlineEnd: '1rem',
};

export const TableScrollArea = forwardRef<HTMLDivElement, {
  children: ReactNode;
  className?: string;
}>(function TableScrollArea({ children, className }, ref) {
  const surfaceRef = useRef<HTMLDivElement>(null);

  return (
    <div ref={ref} style={shellStyle} className="relative">
      <div
        ref={surfaceRef}
        style={surfaceStyle}
        className={cn('table-scroll-surface', className)}
        tabIndex={0}
        role="region"
        aria-label="Scrollable table"
      >
        {children}
      </div>
      <TableScrollbar scrollRef={surfaceRef} insetStart={gutter} insetEnd="1rem" />
    </div>
  );
});
