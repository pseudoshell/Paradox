/**
 * Elevated-surface button style for auth screens, matching the reference
 * designs: solid fill slightly lighter than the page, hairline border,
 * ambient soft shadow, hover lift (brighter fill + larger shadow).
 */
export const AUTH_ELEVATED_BUTTON_CLASS =
  'inline-flex h-9 w-full items-center justify-center gap-2 rounded-md px-3 '
  + 'text-[13px] font-medium select-none whitespace-nowrap '
  + 'transition-[background-color,border-color,box-shadow] duration-200 '
  + 'border border-zinc-200 bg-white text-zinc-900 '
  + 'shadow-[0_1px_2px_rgba(0,0,0,0.06),0_4px_12px_rgba(0,0,0,0.06)] '
  + 'hover:bg-zinc-50 hover:shadow-[0_2px_4px_rgba(0,0,0,0.08),0_8px_24px_rgba(0,0,0,0.1)] '
  + 'dark:border-white/[0.06] dark:bg-zinc-900 dark:text-zinc-100 dark:shadow-none '
  + 'dark:hover:border-white/[0.1] dark:hover:bg-zinc-800/90 '
  + 'dark:hover:shadow-[0_2px_4px_rgba(0,0,0,0.5),0_8px_28px_rgba(0,0,0,0.45)] '
  + 'active:scale-[0.99] '
  + 'disabled:pointer-events-none disabled:opacity-50';
