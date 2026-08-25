"use client";

import { motion } from 'framer-motion';
import { Folder, MessageSquare, Puzzle, Settings, SquarePen } from 'lucide-react';
import { MOTION_EASE_OUT } from '@/lib/motion';
import { cn } from '@/lib/utils';
import type { CommandActionId } from './registry';

export type CommandPaletteItem =
  | { type: 'action'; id: CommandActionId; title: string }
  | { type: 'chat'; id: string; title: string; updatedAt: number; createdAt: number };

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
  return (
    <button
      type="button"
      data-index={index}
      tabIndex={-1}
      aria-label={item.title}
      aria-current={isSelected ? 'true' : undefined}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onSelect}
      onMouseEnter={onHighlight}
      onPointerMove={onHighlight}
      className={cn(
        'group relative flex h-11 w-full cursor-pointer select-none items-center justify-between overflow-hidden rounded-[10px] px-2.5 text-left outline-none',
        'text-zinc-600 transition-colors duration-[var(--motion-duration-fast)] ease-[var(--motion-ease-out)] dark:text-zinc-400',
        !isSelected && isPointerNavigationEnabled && 'hover:text-zinc-900 dark:hover:text-zinc-100',
        isSelected && 'text-zinc-950 dark:text-zinc-50',
      )}
    >
      {isSelected && (
        <motion.span
          layoutId="command-palette-selection"
          className="pointer-events-none absolute inset-0 rounded-[10px] bg-black/[0.07] dark:bg-white/[0.08]"
          transition={reduceMotion ? { duration: 0 } : { duration: 0.16, ease: MOTION_EASE_OUT }}
        />
      )}

      <div className="relative z-10 flex min-w-0 items-center gap-3">
        <span
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border transition-colors duration-[var(--motion-duration-fast)]',
            isSelected
              ? 'border-foreground/[0.09] bg-foreground/[0.06] text-zinc-700 dark:border-white/[0.08] dark:bg-white/[0.07] dark:text-zinc-200'
              : 'border-foreground/[0.05] bg-foreground/[0.03] text-zinc-400 dark:border-white/[0.05] dark:bg-white/[0.03] dark:text-zinc-500',
          )}
        >
          {item.type === 'action' ? (
            <CommandActionIcon id={item.id} />
          ) : (
            <MessageSquare className="h-[13px] w-[13px]" strokeWidth={1.9} />
          )}
        </span>
        <span
          className={cn(
            'min-w-0 truncate',
            item.type === 'action' ? 'text-[13px] font-medium' : 'text-[13px] font-normal',
          )}
        >
          {item.title}
        </span>
      </div>

      {item.type === 'chat' ? (
        <span
          className={cn(
            'relative z-10 shrink-0 pl-4 text-[10.5px] tabular-nums transition-colors duration-[var(--motion-duration-fast)]',
            isSelected ? 'text-zinc-500 dark:text-zinc-400' : 'text-zinc-400/90 dark:text-zinc-600',
          )}
        >
          {getRelativeTime(item.updatedAt)}
        </span>
      ) : null}
    </button>
  );
}
