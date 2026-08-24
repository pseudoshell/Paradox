/**
 * Elevated-surface button style for auth screens, matching the reference
 * designs: borderless soft-radius fill slightly lighter than the page,
 * generous height, quiet hover brighten. No strokes, no shadows.
 */
export const AUTH_ELEVATED_BUTTON_CLASS =
  'inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl px-3 '
  + 'text-[15px] font-medium select-none whitespace-nowrap '
  + 'transition-colors duration-200 '
  + 'bg-zinc-100 text-zinc-900 hover:bg-zinc-50 '
  + 'dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800/80 '
  + 'active:scale-[0.99] '
  + 'disabled:pointer-events-none disabled:opacity-50';
