"use client";

import { cn } from '@/lib/utils';

interface PlainCodeBodyProps {
  languageLabel: string;
  codeString: string;
  layoutClass: string;
}

/**
 * Untokenised code. Used while a reply is still streaming and as the fallback
 * while the highlighter loads, so both states are the same box the highlighted
 * body later occupies.
 */
export function PlainCodeBody({ languageLabel, codeString, layoutClass }: PlainCodeBodyProps) {
  return (
    <pre
      className={cn(
        layoutClass,
        'm-0 bg-transparent p-4 font-mono text-[13px] leading-[1.65] text-zinc-800 custom-scrollbar dark:text-zinc-100',
      )}
      style={{
        tabSize: 2,
        fontFamily: 'var(--font-jetbrains-mono), monospace',
      }}
      tabIndex={0}
      aria-label={`${languageLabel} code`}
    >
      <code>{codeString}</code>
    </pre>
  );
}
