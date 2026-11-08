"use client";

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Check } from 'lucide-react';
import { useAnswerFont } from '@/components/answer-font-provider';
import type { AnswerFont } from '@/lib/answer-font';
import { cn } from '@/lib/utils';
import { SegmentedTabs, type SegmentedTab } from '@/components/ui/segmented-tabs';
import { SettingsGroup, SettingsSection, SettingsStack } from '../modal/settings-primitives';

const THEME_OPTIONS: SegmentedTab<'system' | 'light' | 'dark'>[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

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
  const { theme, setTheme } = useTheme();
  const { answerFont, setAnswerFont } = useAnswerFont();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  // next-themes resolves on the client; until then no option is claimed as
  // selected so the control never contradicts the rendered page.
  const activeTheme = mounted ? theme ?? 'system' : null;

  return (
    <SettingsStack>
      <SettingsSection title="Theme">
        <SettingsGroup>
          <div className="flex min-h-[44px] items-center justify-between gap-4 px-3">
            <span className="text-[13px] text-foreground">Color scheme</span>
            {activeTheme ? (
              <SegmentedTabs
                tabs={THEME_OPTIONS}
                activeTab={activeTheme}
                onChange={setTheme}
                ariaLabel="Color scheme"
                layoutId="settings-theme-indicator"
              />
            ) : (
              <div className="h-9 w-[184px] rounded-full bg-foreground/[0.04]" aria-hidden="true" />
            )}
          </div>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Answer font">
        <SettingsGroup>
          <div role="radiogroup" aria-label="Answer font" className="flex flex-col">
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
                    'flex h-[44px] w-full cursor-pointer items-center justify-between gap-4 px-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                    index > 0 && 'border-t border-border/40',
                    isSelected ? '' : 'hover:bg-foreground/[0.02]',
                  )}
                >
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className={cn('text-[13px] text-foreground', option.previewClassName)}>
                      {option.label}
                    </span>
                    <span className="truncate text-[12px] text-foreground/60">
                      {option.description}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex size-[16px] shrink-0 items-center justify-center rounded-full transition-colors',
                      isSelected
                        ? 'bg-foreground text-background'
                        : 'bg-foreground/[0.08]',
                    )}
                  >
                    {isSelected ? <Check className="size-2" strokeWidth={4} /> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </SettingsGroup>
      </SettingsSection>
    </SettingsStack>
  );
}
