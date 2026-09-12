"use client";

import { motion } from 'framer-motion';
import { Folder, Puzzle, Settings, SquarePen } from 'lucide-react';
import { MOTION_EASE_OUT } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { BranchOffIcon } from '@/components/chat/BranchOffIcon';
import { cleanChatTitle, isBranchSession } from '@/lib/chats/title-utils';
import type { CommandActionId } from './registry';

export type CommandPaletteItem =
  | { type: 'action'; id: CommandActionId; title: string }
  | {
      type: 'chat';
      id: string;
      title: string;
      updatedAt: number;
      createdAt: number;
      parentChatId?: string | null;
    };

interface CommandPaletteRowProps {
  item: CommandPaletteItem;
  index: number;
  isSelected: boolean;
  reduceMotion: boolean;
  isPointerNavigationEnabled: boolean;
  onSelect: () => void;
  onHighlight: () => void;
}

function getRelativeTime(timestamp: number) {
  const diff = Date.now() - timestamp;
  const mins = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);

  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (hours < 36) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  return `${days} days ago`;
}

function CommandActionIcon({ id }: { id: CommandActionId }) {
  const iconProps = { className: 'h-[14px] w-[14px]', strokeWidth: 1.9 };

  switch (id) {
    case 'library':
      return <Folder {...iconProps} />;
    case 'apps-tools':
      return <Puzzle {...iconProps} />;
    case 'settings':
      return <Settings {...iconProps} />;
    default:
      return <SquarePen {...iconProps} />;
  }
}

export function CommandPaletteRow({
  item,
  index,
  isSelected,
  reduceMotion,
  isPointerNavigationEnabled,
  onSelect,
  onHighlight,
}: CommandPaletteRowProps) {
  const isBranch = item.type === 'chat' && isBranchSession(item);
  const displayTitle = item.type === 'chat' ? cleanChatTitle(item.title) : item.title;

  return (
    <button
      type="button"
      data-index={index}
      tabIndex={-1}
      aria-label={displayTitle}
      aria-current={isSelected ? 'true' : undefined}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onSelect}
      onMouseEnter={onHighlight}
      onPointerMove={onHighlight}
      className={cn(
        'group relative flex h-9 w-full cursor-pointer select-none items-center justify-between overflow-hidden rounded-lg px-2.5 text-left outline-none',
        'text-zinc-700 transition-colors duration-[var(--motion-duration-fast)] ease-[var(--motion-ease-out)] dark:text-zinc-300',
        !isSelected && isPointerNavigationEnabled && 'hover:text-zinc-900 dark:hover:text-zinc-100',
        isSelected && 'text-zinc-950 dark:text-zinc-50',
      )}
    >
      {isSelected && (
        <motion.span
          layoutId="command-palette-selection"
          className="pointer-events-none absolute inset-0 rounded-lg bg-black/[0.05] dark:bg-white/[0.05]"
          transition={reduceMotion ? { duration: 0 } : { duration: 0.16, ease: MOTION_EASE_OUT }}
        />
      )}

      {item.type === 'action' ? (
        <div className="relative z-10 flex min-w-0 items-center gap-2.5">
          <span
            className={cn(
              'shrink-0 transition-colors duration-[var(--motion-duration-fast)]',
              isSelected ? 'text-zinc-800 dark:text-zinc-100' : 'text-zinc-400 dark:text-zinc-500',
            )}
          >
            <CommandActionIcon id={item.id} />
          </span>
          <span className="truncate text-[13px] font-medium">{item.title}</span>
        </div>
      ) : (
        <>
          <div className="relative z-10 flex min-w-0 flex-1 items-center gap-1.5 pr-4 text-[13px]">
            <span className="min-w-0 truncate">{displayTitle}</span>
            {isBranch && (
              <span
                className={cn(
                  'flex-shrink-0 transition-colors duration-150',
                  isSelected
                    ? 'text-zinc-700 dark:text-zinc-200'
                    : 'text-zinc-400/80 group-hover:text-zinc-600 dark:text-zinc-500 dark:group-hover:text-zinc-300',
                )}
                title="Branched conversation"
              >
                <BranchOffIcon className="h-3.5 w-3.5" />
              </span>
            )}
          </div>
          <span
            className={cn(
              'relative z-10 shrink-0 text-[10.5px] tabular-nums transition-colors duration-[var(--motion-duration-fast)]',
              isSelected ? 'text-zinc-500 dark:text-zinc-400' : 'text-zinc-400/90 dark:text-zinc-600',
            )}
          >
            {getRelativeTime(item.updatedAt)}
          </span>
        </>
      )}
    </button>
  );
}
