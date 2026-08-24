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
  + 'bg-zinc-100 text-zinc-900 hover:bg-zinc-50 '
  + 'dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800/80 '
  + 'active:scale-[0.99] '
  + 'disabled:pointer-events-none disabled:opacity-50';
