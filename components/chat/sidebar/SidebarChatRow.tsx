"use client";

import { memo } from 'react';
import { motion } from 'framer-motion';
import { Edit3, MoreVertical, Share2, Trash2 } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { MOTION_EASE_OUT } from '@/lib/motion';
import { BranchOffIcon } from '@/components/chat/BranchOffIcon';
import { cleanChatTitle, isBranchSession } from '@/lib/chats/title-utils';
import type { SidebarChatSession } from './types';

interface SidebarChatRowProps {
  chat: SidebarChatSession;
  isActive: boolean;
  highlighted?: boolean;
  reduceMotion?: boolean;
  onHighlight?: (chatId: string) => void;
  onSelectChat: (chatId: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onDeleteChat: (id: string) => void;
  onShareChat: (id: string) => void;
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

/** The menu rows read like a command palette row: same height, type and fill. */
const CHAT_MENU_ITEM_CLASS =
  "flex h-[34px] cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium text-zinc-700 outline-none transition-[background-color,color] duration-fast ease-out hover:bg-black/[0.05] hover:text-zinc-950 focus:bg-black/[0.05] focus:text-zinc-950 data-[highlighted]:bg-black/[0.05] data-[highlighted]:text-zinc-950 dark:text-zinc-300 dark:hover:bg-white/[0.05] dark:hover:text-zinc-50 dark:focus:bg-white/[0.05] dark:focus:text-zinc-50 dark:data-[highlighted]:bg-white/[0.05] dark:data-[highlighted]:text-zinc-50";

export const SidebarChatRow = memo(function SidebarChatRow({
  chat,
  isActive,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onShareChat,
}: SidebarChatRowProps) {
  const timestamp = formatRowTimestamp(chat.updatedAt ?? chat.createdAt);
  const isBranch = isBranchSession(chat);
  const displayTitle = cleanChatTitle(chat.title);

  return (
    <div
      onClick={() => onSelectChat(chat.id)}
      className={cn(
        "group relative flex h-10 w-full cursor-pointer select-none items-center justify-between overflow-hidden rounded-[10px] px-3 text-[13px] transition-[background-color,color] duration-fast ease-motion-out",
        isActive
          ? "bg-foreground/[0.07] font-medium text-foreground"
          : "text-foreground/75 dark:text-foreground/85 hover:bg-foreground/[0.045] hover:text-foreground"
      )}
    >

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
          <span className="text-[11px] tabular-nums text-muted-foreground transition-opacity duration-fast md:group-hover:hidden">
            {timestamp}
          </span>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              onClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
              aria-label={`Chat options for ${displayTitle}`}
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground outline-none transition-[background-color,color,opacity] duration-fast hover:bg-foreground/[0.06] hover:text-foreground focus-visible:bg-foreground/[0.06] focus-visible:text-foreground data-[state=open]:bg-foreground/[0.06] data-[state=open]:text-foreground data-[state=open]:opacity-100",
                isActive
                  ? "opacity-100"
                  : "md:opacity-0 md:group-hover:opacity-100"
              )}
              title="More options"
            >
              <MoreVertical className="h-4 w-4" strokeWidth={1.8} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={6}
            className="w-[176px] rounded-xl border-0 bg-white p-1 text-zinc-900 shadow-[0_10px_32px_-6px_rgba(0,0,0,0.18),0_2px_8px_rgba(0,0,0,0.06)] outline-none dark:bg-[hsl(var(--surface-panel))] dark:text-zinc-100 dark:shadow-[0_14px_40px_-8px_rgba(0,0,0,0.7),0_2px_10px_rgba(0,0,0,0.4)]"
          >
            <DropdownMenuItem
              onClick={(event) => {
                event.stopPropagation();
                onRenameChat(chat.id, displayTitle);
              }}
              className={CHAT_MENU_ITEM_CLASS}
            >
              <Edit3 className="h-[14px] w-[14px] shrink-0 text-zinc-400 dark:text-zinc-500" strokeWidth={1.9} />
              <span className="truncate">Rename</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={(event) => {
                event.stopPropagation();
                onShareChat(chat.id);
              }}
              className={CHAT_MENU_ITEM_CLASS}
            >
              <Share2 className="h-[14px] w-[14px] shrink-0 text-zinc-400 dark:text-zinc-500" strokeWidth={1.9} />
              <span className="truncate">Share</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={(event) => {
                event.stopPropagation();
                onDeleteChat(chat.id);
              }}
              className={cn(CHAT_MENU_ITEM_CLASS, 'text-red-600 dark:text-red-400')}
            >
              <Trash2 className="h-[14px] w-[14px] shrink-0" strokeWidth={1.9} />
              <span className="truncate">Delete</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
});

SidebarChatRow.displayName = 'SidebarChatRow';
