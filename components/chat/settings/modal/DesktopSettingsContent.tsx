"use client";

import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ModalCloseButton } from '@/components/ui/modal-close-button';
import { cn } from '@/lib/utils';
import { SETTINGS_TABS } from './settings-modal-config';
import { SettingsTabContent } from './SettingsTabContent';
import type { SettingsModalController } from './use-settings-modal-controller';

export function DesktopSettingsContent({ controller }: { controller: SettingsModalController }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeTab = SETTINGS_TABS.find(tab => tab.id === controller.activeTab);
  const showSave = controller.activeTab !== 'cloud-byok' && controller.activeTab !== 'profile';

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [controller.activeTab]);

  return (
    <>
      <DialogPrimitive.Title className="sr-only">Settings</DialogPrimitive.Title>
      <DialogPrimitive.Description className="sr-only">
        Configure your API credentials and appearance preferences
      </DialogPrimitive.Description>

      <aside className="flex w-[184px] shrink-0 select-none flex-col bg-foreground/[0.03] px-2.5 py-4">
        <div className="px-2 pb-3.5">
          <span className="text-[12px] font-semibold tracking-[0.01em] text-foreground/70">Settings</span>
        </div>
        <nav className="flex flex-col gap-px" aria-label="Settings sections">
          {SETTINGS_TABS.map(tab => {
            const Icon = tab.icon;
            const isActive = controller.activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => controller.setActiveTab(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13px] outline-none transition-colors duration-fast',
                  isActive
                    ? 'bg-foreground/[0.07] font-medium text-foreground'
                    : 'text-foreground/60 hover:bg-foreground/[0.04] hover:text-foreground',
                )}
              >
                <Icon className="size-[15px] shrink-0" strokeWidth={1.7} />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-start justify-between gap-4 px-6 pb-3.5 pt-5">
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold leading-5 tracking-[-0.01em] text-foreground">
              {activeTab?.label}
            </h2>
            <p className="mt-1 text-[12px] leading-[17px] text-foreground/60">{activeTab?.description}</p>
          </div>
          <DialogPrimitive.Close asChild>
            <ModalCloseButton aria-label="Close settings" className="-mr-1.5" />
          </DialogPrimitive.Close>
        </header>

        <div
          ref={scrollRef}
          className="sidebar-scroll min-h-0 flex-1 overflow-y-auto px-6 pb-5"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={controller.activeTab}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14, ease: 'easeOut' }}
            >
              <SettingsTabContent activeTab={controller.activeTab} />
            </motion.div>
          </AnimatePresence>
        </div>

        <footer className="relative flex h-[52px] shrink-0 items-center justify-between gap-4 px-6 before:pointer-events-none before:absolute before:inset-x-0 before:-top-5 before:h-5 before:bg-gradient-to-t before:from-white before:to-transparent dark:before:from-[hsl(var(--surface-panel))]">
          <p className="truncate text-[12px] leading-4 text-foreground/60">
            {showSave
              ? 'Saved on this device.'
              : controller.activeTab === 'cloud-byok'
                ? 'Keys are encrypted before storage.'
                : 'Account details come from your sign-in.'}
          </p>
          <div className="flex shrink-0 items-center gap-1">
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                className="h-8 cursor-pointer rounded-full px-3.5 text-[12px] text-foreground/60 outline-none transition-colors duration-fast hover:bg-foreground/[0.05] hover:text-foreground"
              >
                {showSave ? 'Cancel' : 'Done'}
              </button>
            </DialogPrimitive.Close>
            {showSave ? (
              <button
                type="button"
                onClick={controller.save}
                className="h-8 cursor-pointer rounded-full bg-foreground px-3.5 text-[12px] font-medium text-background outline-none transition-opacity duration-fast hover:opacity-90"
              >
                Save changes
              </button>
            ) : null}
          </div>
        </footer>
      </div>
    </>
  );
}
