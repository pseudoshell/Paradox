"use client";

import type { Ref } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel?: string;
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** `lg` is the page-level field; `md` is the toolbar pill. */
  size?: 'md' | 'lg';
}

/** The search pill every library-style page uses, so they read as one surface. */
export function SearchField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
  inputRef,
  size = 'md',
}: SearchFieldProps) {
  const isLarge = size === 'lg';

  return (
    <div
      className={cn(
        'relative flex w-full items-center rounded-full border border-zinc-200/80 bg-zinc-100/70',
        'transition-[background-color,border-color,box-shadow] duration-200',
        'hover:border-zinc-300 hover:bg-zinc-100',
        'focus-within:bg-zinc-100',
        'dark:border-transparent dark:bg-white/[0.05] dark:hover:bg-white/[0.08]',
        'dark:focus-within:bg-white/[0.08]',
        isLarge ? 'h-11 pl-4 pr-3.5' : 'h-9 pl-3.5 pr-3',
        className,
      )}
    >
      <Search
        className={cn(
          'shrink-0 text-zinc-500 dark:text-zinc-400',
          isLarge ? 'h-4 w-4' : 'h-3.5 w-3.5',
        )}
      />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className={cn(
          'min-w-0 flex-1 border-0 bg-transparent py-0 pl-2.5 pr-1 text-zinc-900 outline-none placeholder:text-zinc-400 focus:outline-none focus:ring-0 dark:text-zinc-100 dark:placeholder:text-zinc-500 [&::-webkit-search-cancel-button]:hidden',
          isLarge ? 'text-[13px]' : 'text-xs',
        )}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="ml-1 cursor-pointer text-zinc-500 transition-colors hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300"
        >
          <X className={isLarge ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
        </button>
      )}
    </div>
  );
}
