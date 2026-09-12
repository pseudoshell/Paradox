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

function BranchOffIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M6.02,5.78m0,15.31V4.55m0,0v-1.91m0,3.14v-1.23m0,1.23c0,1.61,1.21,3.11,3.2,3.94l4.58,1.92c1.98,.83,3.2,2.32,3.2,3.94v3.84"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M20.53,17.59l-3.41,3.66-3.66-3.41"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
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
  const isBranch = Boolean(chat.parentChatId) || /(?:\s*[\(\[](?:branch|branched)[\)\]]\s*)+$/i.test(chat.title);
  const cleanTitle = chat.title.replace(/(?:\s*[\(\[](?:branch|branched)[\)\]]\s*)+$/i, '').trim();
  const displayTitle = cleanTitle || 'Branch';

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

      <div className="relative z-10 flex min-w-0 flex-1 items-center gap-1.5 pr-2">
        <span className="min-w-0 truncate">{displayTitle}</span>
        {isBranch && (
          <span
            className={cn(
              "flex-shrink-0 transition-colors duration-150",
              isActive ? "text-foreground/70" : "text-muted-foreground/60 group-hover:text-muted-foreground"
            )}
            title="Branched conversation"
          >
            <BranchOffIcon className="h-3.5 w-3.5" />
          </span>
        )}
      </div>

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
                "flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-[background-color,color,opacity] duration-[var(--motion-duration-fast)] hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:bg-foreground/[0.06] focus-visible:text-foreground data-[state=open]:opacity-100",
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
            sideOffset={4}
            className="w-[164px] rounded-[12px] border border-foreground/[0.07] bg-popover/95 p-1 shadow-[0_4px_16px_rgba(0,0,0,0.14),0_16px_48px_-12px_rgba(0,0,0,0.35)] backdrop-blur-xl outline-none dark:border-white/[0.08] dark:shadow-[0_4px_20px_rgba(0,0,0,0.5)]"
          >
            <DropdownMenuItem
              onClick={(event) => {
                event.stopPropagation();
                onRenameChat(chat.id, displayTitle);
              }}
              className="flex h-8 cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 text-[12.5px] text-foreground/80 transition-colors duration-150 hover:bg-foreground/[0.05] hover:text-foreground focus:bg-foreground/[0.05] focus:text-foreground"
            >
              <Edit3 className="h-[15px] w-[15px] text-muted-foreground" strokeWidth={1.8} />
              <span>Rename</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={(event) => {
                event.stopPropagation();
                onDeleteChat(chat.id);
              }}
              className="flex h-8 cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 text-[12.5px] text-red-500/90 transition-colors duration-150 hover:bg-red-500/[0.09] hover:text-red-500 focus:bg-red-500/[0.09] focus:text-red-500"
            >
              <Trash2 className="h-[15px] w-[15px]" strokeWidth={1.8} />
              <span>Delete</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
});

SidebarChatRow.displayName = 'SidebarChatRow';
