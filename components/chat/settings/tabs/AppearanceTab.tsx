"use client";

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Check, Moon } from 'lucide-react';
import { useAnswerFont } from '@/components/answer-font-provider';
import { Switch } from '@/components/ui/switch';
import type { AnswerFont } from '@/lib/answer-font';
import { cn } from '@/lib/utils';
import {
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsStack,
} from '../modal/settings-primitives';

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
    <SettingsStack>
      <SettingsSection
        title="Theme"
        description="Applied to every page on this device."
      >
        <SettingsCard>
          <SettingsRow icon={Moon} label="Dark mode" hint="Use a darker interface in low light">
            <Switch
              checked={isDark}
              onCheckedChange={handleThemeToggle}
              aria-label="Dark mode"
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection
        title="Answer font"
        description="The typeface used for assistant responses."
      >
        <SettingsCard>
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
                    'flex min-h-[46px] w-full cursor-pointer items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                    index > 0 && 'border-t border-border/60',
                    isSelected ? 'bg-foreground/[0.03]' : 'hover:bg-foreground/[0.025]',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex size-7 shrink-0 items-center justify-center rounded-md border border-border/70 bg-background text-[14px] leading-none text-foreground',
                      option.previewClassName,
                    )}
                  >
                    Aa
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] leading-5 text-foreground">{option.label}</span>
                    <span className="block text-[11.5px] leading-4 text-muted-foreground/80">
                      {option.description}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                      isSelected
                        ? 'border-foreground bg-foreground text-background'
                        : 'border-border',
                    )}
                  >
                    {isSelected ? <Check className="size-2.5" strokeWidth={3} /> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </SettingsCard>
      </SettingsSection>
    </SettingsStack>
  );
}
