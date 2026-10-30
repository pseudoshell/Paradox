"use client";

import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SETTINGS_TABS } from './settings-modal-config';
import { SettingsTabContent } from './SettingsTabContent';
import type { SettingsModalController } from './use-settings-modal-controller';
import styles from './DesktopSettingsContent.module.css';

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

      <aside className="flex w-[176px] shrink-0 select-none flex-col border-r border-border/60 px-2.5 py-3.5">
        <div className="px-2 pb-3.5">
          <span className="text-[13px] font-semibold tracking-tight text-foreground">Settings</span>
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
                  'flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-[7px] px-2 text-left text-[13px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isActive
                    ? 'bg-foreground/[0.06] font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground',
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
            <h2 className="text-[15px] font-semibold leading-5 tracking-[-0.01em] text-foreground">
              {activeTab?.label}
            </h2>
            <p className="mt-1 text-[12px] leading-4 text-muted-foreground">{activeTab?.description}</p>
          </div>
          <DialogPrimitive.Close asChild>
            <button
              type="button"
              aria-label="Close settings"
              className="-mr-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-muted-foreground transition-colors duration-150 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" strokeWidth={1.8} />
            </button>
          </DialogPrimitive.Close>
        </header>

        <div
          ref={scrollRef}
          className="sidebar-scroll min-h-0 flex-1 overflow-y-auto px-6 pb-5"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={controller.activeTab}
              className={styles.content}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14, ease: 'easeOut' }}
            >
              <SettingsTabContent activeTab={controller.activeTab} />
            </motion.div>
          </AnimatePresence>
        </div>

        <footer className="flex h-[46px] shrink-0 items-center justify-between gap-4 border-t border-border/60 px-6">
          <p className="truncate text-[11.5px] leading-4 text-muted-foreground/75">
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
                className="h-7 cursor-pointer rounded-[7px] px-2 text-[12px] text-muted-foreground transition-colors duration-150 hover:bg-foreground/[0.05] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {showSave ? 'Cancel' : 'Done'}
              </button>
            </DialogPrimitive.Close>
            {showSave ? (
              <button
                type="button"
                onClick={controller.save}
                className="h-7 cursor-pointer rounded-[7px] bg-foreground px-2.5 text-[12px] font-medium text-background transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
