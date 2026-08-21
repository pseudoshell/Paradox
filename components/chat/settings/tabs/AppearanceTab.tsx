"use client";

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Check, Moon } from 'lucide-react';
import { useAnswerFont } from '@/components/answer-font-provider';
import { Switch } from '@/components/ui/switch';
import type { AnswerFont } from '@/lib/answer-font';
import { cn } from '@/lib/utils';

const ANSWER_FONT_OPTIONS: Array<{
  id: AnswerFont;
  label: string;
  description: string;
  previewClassName: string;
}> = [
  {
    id: 'sans',
    label: 'Switzer',
    description: 'Clean and familiar',
    previewClassName: "font-sans",
  },
  {
    id: 'serif',
    label: 'Source Serif',
    description: 'Editorial and readable',
    previewClassName: "font-[family-name:var(--font-source-serif)]",
  },
];

export function AppearanceTab() {
  const { resolvedTheme, setTheme } = useTheme();
  const { answerFont, setAnswerFont } = useAnswerFont();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  // Direct next-themes switch: no local mirror state or deferred setTheme.
  const isDark = mounted && resolvedTheme === 'dark';

  const handleThemeToggle = () => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  return (
    <section className="space-y-7">
      <div>
        <div className="mb-4">
          <h3 className="text-[13px] font-semibold text-zinc-800 dark:text-zinc-200">Color scheme</h3>
          <p className="mt-1 text-[11px] leading-4 text-zinc-400 dark:text-zinc-600">Choose how Paradox appears on this device.</p>
        </div>

        <div className="overflow-hidden rounded-[14px] border border-zinc-200/70 bg-zinc-50/40 dark:border-white/[0.08] dark:bg-white/[0.025]">
          <div className="flex min-h-[72px] items-center justify-between gap-4 px-4 py-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] bg-white text-zinc-500 shadow-sm ring-1 ring-zinc-950/[0.05] dark:bg-white/[0.06] dark:text-zinc-400 dark:shadow-none dark:ring-white/[0.05]">
                <Moon className="h-4 w-4" strokeWidth={1.9} />
              </div>
              <div className="min-w-0">
                <span className="block text-[13px] font-semibold leading-5 text-zinc-900 dark:text-zinc-100">Dark mode</span>
                <span className="mt-0.5 block text-[11px] leading-4 text-zinc-400 dark:text-zinc-600">
                  Use a darker interface in low-light environments
                </span>
              </div>
            </div>

            <Switch
              checked={isDark}
              onCheckedChange={handleThemeToggle}
              aria-label="Dark mode"
              className="border-0 data-[state=checked]:bg-emerald-600 data-[state=checked]:[&>span]:translate-x-[23px] data-[state=unchecked]:bg-zinc-300 dark:data-[state=unchecked]:bg-zinc-700 [&>span]:h-[18px] [&>span]:w-[18px] [&>span]:bg-white [&>span]:shadow-sm"
            />
          </div>
        </div>
      </div>

      <div>
        <div className="mb-4">
          <h3 className="text-[13px] font-semibold text-zinc-800 dark:text-zinc-200">Answer font</h3>
          <p className="mt-1 text-[11px] leading-4 text-zinc-400 dark:text-zinc-600">
            Choose the typeface used for assistant responses.
          </p>
        </div>

        <div
          className="overflow-hidden rounded-[14px] border border-zinc-200/70 bg-zinc-50/40 dark:border-white/[0.08] dark:bg-white/[0.025]"
          role="radiogroup"
          aria-label="Answer font"
        >
          {ANSWER_FONT_OPTIONS.map((option, index) => {
            const isSelected = answerFont === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => setAnswerFont(option.id)}
                className={cn(
                  'flex min-h-[66px] w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground/15',
                  index > 0 && 'border-t border-zinc-200/60 dark:border-white/[0.065]',
                  isSelected
                    ? 'bg-white/85 dark:bg-white/[0.045]'
                    : 'hover:bg-white/55 dark:hover:bg-white/[0.025]',
                )}
              >
                <span
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-white text-[17px] text-zinc-700 shadow-sm ring-1 ring-zinc-950/[0.05] dark:bg-white/[0.06] dark:text-zinc-300 dark:shadow-none dark:ring-white/[0.05]',
                    option.previewClassName,
                  )}
                  aria-hidden="true"
                >
                  Aa
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold leading-5 text-zinc-900 dark:text-zinc-100">
                    {option.label}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-zinc-400 dark:text-zinc-600">
                    {option.description}
                  </span>
                </span>
                <span
                  className={cn(
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                    isSelected
                      ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950'
                      : 'border-zinc-300 text-transparent dark:border-zinc-700',
                  )}
                  aria-hidden="true"
                >
                  <Check className="h-3 w-3" strokeWidth={2.5} />
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
