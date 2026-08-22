"use client";

import { memo } from 'react';
import { motion } from 'framer-motion';
import { Edit3, MoreVertical, Trash2 } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { MOTION_EASE_OUT } from '@/lib/motion';
import type { SidebarChatSession } from './types';

interface SidebarChatRowProps {
  chat: SidebarChatSession;
  isActive: boolean;
  highlighted: boolean;
  reduceMotion: boolean;
  onHighlight: (chatId: string) => void;
  onSelectChat: (chatId: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onDeleteChat: (id: string) => void;
}

function formatRowTimestamp(value: string | number | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return 'Yesterday';
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

// Hidden for now; the formatted timestamp is kept ready for a future surface.
const SHOW_ROW_TIMESTAMPS = false;

export const SidebarChatRow = memo(function SidebarChatRow({
  chat,
  isActive,
  highlighted,
  reduceMotion,
  onHighlight,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
}: SidebarChatRowProps) {
  const timestamp = formatRowTimestamp(chat.updatedAt ?? chat.createdAt);

  return (
    <div
      onClick={() => onSelectChat(chat.id)}
      onMouseEnter={() => onHighlight(chat.id)}
      className={cn(
        "group relative flex h-10 w-full cursor-pointer select-none items-center justify-between overflow-hidden rounded-[10px] px-3 text-[13px] transition-[background-color,color] duration-[var(--motion-duration-fast)] ease-[var(--motion-ease-out)]",
        isActive
          ? "bg-foreground/[0.07] font-medium text-foreground"
          : "text-foreground/70 hover:bg-foreground/[0.035] hover:text-foreground"
      )}
    >
      {highlighted && (
        <motion.span
          layoutId="sidebar-history-highlight"
          className="pointer-events-none absolute inset-0 rounded-[10px] bg-foreground/[0.04]"
          transition={reduceMotion ? { duration: 0 } : { duration: 0.16, ease: MOTION_EASE_OUT }}
        />
      )}

      <span className="relative z-10 min-w-0 flex-1 truncate pr-2">{chat.title}</span>

      <div className="relative z-10 flex flex-shrink-0 items-center gap-1">
        {SHOW_ROW_TIMESTAMPS && timestamp && !isActive ? (
          <span className="text-[11px] tabular-nums text-muted-foreground/80 transition-opacity duration-[var(--motion-duration-fast)] md:group-hover:hidden">
            {timestamp}
          </span>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              onClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-[background-color,color,opacity] duration-[var(--motion-duration-fast)] hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 data-[state=open]:opacity-100",
                isActive || highlighted
                  ? "opacity-100"
                  : "md:opacity-0 md:group-hover:opacity-100"
              )}
              title="More options"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={6}
            className="w-40 rounded-xl border border-foreground/[0.08] bg-popover/98 p-1.5 shadow-[0_12px_36px_rgba(0,0,0,0.12)] backdrop-blur-md dark:shadow-[0_12px_36px_rgba(0,0,0,0.45)]"
          >
            <DropdownMenuItem
              onClick={(event) => {
                event.stopPropagation();
                onRenameChat(chat.id, chat.title);
              }}
              className="flex h-9 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-[13px] font-medium text-foreground/78 transition-colors hover:bg-foreground/[0.05] focus:bg-foreground/[0.05]"
            >
              <Edit3 className="h-4 w-4 text-muted-foreground" strokeWidth={1.9} />
              <span>Rename</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={(event) => {
                event.stopPropagation();
                onDeleteChat(chat.id);
              }}
              className="flex h-9 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-[13px] font-medium text-red-500 transition-colors hover:bg-red-500/[0.08] focus:bg-red-500/[0.08] focus:text-red-500"
            >
              <Trash2 className="h-4 w-4" strokeWidth={1.9} />
              <span>Delete</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
});

SidebarChatRow.displayName = 'SidebarChatRow';
