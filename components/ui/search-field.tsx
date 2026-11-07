"use client";

import { Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel?: string;
  className?: string;
}

/** The search pill every library-style page uses, so they read as one surface. */
export function SearchField({ value, onChange, placeholder, ariaLabel, className }: SearchFieldProps) {
  return (
    <div
      className={cn(
        'relative flex h-9 w-full items-center rounded-full border border-zinc-200/80 bg-zinc-100/70 pl-3.5 pr-3',
        'transition-[background-color,border-color,box-shadow] duration-200',
        'hover:border-zinc-300 hover:bg-zinc-100',
        'focus-within:border-blue-500/80 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/25',
        'dark:border-transparent dark:bg-white/[0.05] dark:hover:bg-white/[0.08]',
        'dark:focus-within:border-blue-500/80 dark:focus-within:bg-transparent',
        'sm:w-60',
        className,
      )}
    >
      <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className="min-w-0 flex-1 border-0 bg-transparent py-0 pl-2.5 pr-1 text-xs text-zinc-900 outline-none placeholder:text-zinc-400 focus:outline-none focus:ring-0 dark:text-zinc-100 dark:placeholder:text-zinc-500 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="ml-1 cursor-pointer text-zinc-500 transition-colors hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
