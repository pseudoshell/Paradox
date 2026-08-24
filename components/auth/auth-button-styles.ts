/**
 * Auth button styles, matching the reference designs: borderless fills, no
 * strokes, no shadows. Primary is the high-contrast light CTA; secondary is
 * the dark elevated surface used for social and alternate-method buttons.
 */

export const AUTH_PRIMARY_BUTTON_CLASS =
  'inline-flex h-10 w-full items-center justify-center gap-2 rounded-[8px] px-3 '
  + 'text-[13px] font-medium select-none whitespace-nowrap '
  + 'transition-colors duration-200 '
  + 'bg-primary text-primary-foreground hover:bg-primary/90 '
  + 'active:scale-[0.99] '
  + 'disabled:pointer-events-none disabled:opacity-50';

export const AUTH_SECONDARY_BUTTON_CLASS =
  'inline-flex h-9 w-full items-center justify-center gap-2 rounded-[8px] px-3 '
  + 'text-[13px] font-medium select-none whitespace-nowrap '
  + 'transition-colors duration-200 '
  + 'border border-zinc-300/80 bg-white text-zinc-900 shadow-[0_1px_2px_rgba(0,0,0,0.04)] '
  + 'hover:bg-zinc-50 hover:border-zinc-400/60 '
  + 'dark:border-transparent dark:bg-zinc-900 dark:text-zinc-100 dark:shadow-none dark:hover:bg-zinc-800/80 '
  + 'active:scale-[0.99] '
  + 'disabled:pointer-events-none disabled:opacity-50';
