"use client";

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useTheme } from 'next-themes';
import { Check, Image as ImageIcon, Trash2 } from 'lucide-react';
import { useAnswerFont } from '@/components/answer-font-provider';
import { useAppearanceBackground } from '@/hooks/use-appearance-background';
import { SettingsRow } from '../modal/settings-primitives';
import { useCustomToast } from '@/components/ui/custom-toast';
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
  const { resolvedTheme, theme, setTheme } = useTheme();
  const { answerFont, setAnswerFont } = useAnswerFont();
  const { background, error, isSaving, remove, upload } = useAppearanceBackground();
  const { showToast } = useCustomToast();
  const [mounted, setMounted] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setMounted(true), []);

  const handleBackgroundFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      await upload(file);
      showToast({ message: 'Chat background updated', type: 'success' });
    } catch {
      // The hook keeps the message; the row reads it back to the person.
    }
  };

  const handleRemoveBackground = async () => {
    try {
      await remove();
      showToast({ message: 'Chat background removed', type: 'success' });
    } catch {
      // Same here.
    }
  };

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
            {ANSWER_FONT_OPTIONS.map((option) => {
              const isSelected = answerFont === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => setAnswerFont(option.id)}
                  className={cn(
                    'flex h-[44px] w-full cursor-pointer items-center justify-between gap-4 px-3 text-left outline-none transition-colors duration-fast',
                    isSelected
                      ? 'bg-foreground/[0.05]'
                      : 'hover:bg-foreground/[0.02] focus-visible:bg-foreground/[0.03]',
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

      <SettingsSection title="Background">
        <SettingsGroup>
          <SettingsRow icon={ImageIcon} label="Chat background">
            <div className="flex items-center gap-2">
              {background ? (
                <button
                  type="button"
                  onClick={() => void handleRemoveBackground()}
                  disabled={isSaving}
                  aria-label="Remove chat background"
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-foreground/[0.06] text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-600 disabled:opacity-50 dark:hover:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isSaving}
                className="h-8 cursor-pointer rounded-full bg-foreground/[0.06] px-3.5 text-[12px] font-medium text-foreground transition-colors hover:bg-foreground/[0.1] disabled:opacity-50"
              >
                {isSaving ? 'Saving…' : background ? 'Replace image' : 'Add image'}
              </button>
            </div>
          </SettingsRow>
          {background ? (
            <div className="px-3 pb-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={resolvedTheme === 'dark' ? background.urls.dark : background.urls.light}
                alt="Current chat background"
                className="h-[84px] w-full rounded-xl object-cover"
              />
            </div>
          ) : null}
        </SettingsGroup>
        <p className="mt-2 px-1 text-[13px] leading-[19px] text-foreground/60">
          {error
            ? error
            : 'Shown behind a new chat. Your image is stored with your account and appears on every device you sign in on.'}
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(event) => void handleBackgroundFile(event)}
        />
      </SettingsSection>
    </SettingsStack>
  );
}
