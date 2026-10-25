"use client";

import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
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

      <aside className="flex w-[196px] shrink-0 select-none flex-col border-r border-border bg-muted/30 px-4 py-7 xl:w-[216px]">
        <div className="px-3 pb-8">
          <h1 className="text-lg font-semibold text-foreground">Settings</h1>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Workspace preferences</p>
        </div>
        <nav className="flex flex-col gap-1.5" aria-label="Settings sections">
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
                  'flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isActive
                    ? 'bg-foreground/[0.06] text-foreground'
                    : 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground',
                )}
              >
                <Icon className="size-4 shrink-0" strokeWidth={1.7} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-start justify-between gap-5 px-6 pb-6 pt-7 lg:px-10 lg:pt-9">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold leading-7 text-foreground">{activeTab?.label}</h2>
            <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{activeTab?.description}</p>
          </div>
          <DialogPrimitive.Close asChild>
            <Button variant="ghost" size="icon" className="size-8 shrink-0 rounded-lg text-muted-foreground" aria-label="Close settings">
              <X className="size-4" />
            </Button>
          </DialogPrimitive.Close>
        </header>

        <div ref={scrollRef} className="sidebar-scroll min-h-0 flex-1 overflow-y-auto px-6 pb-8 lg:px-10">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={controller.activeTab}
              className={styles.content}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.15, ease: 'easeOut' }}
            >
              <SettingsTabContent activeTab={controller.activeTab} />
            </motion.div>
          </AnimatePresence>
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-4 border-t border-border px-6 py-5 lg:px-10">
          <p className="text-xs leading-5 text-muted-foreground">
            {showSave ? 'Preferences apply to this device.'
              : controller.activeTab === 'cloud-byok' ? 'Keys are encrypted before storage.'
                : 'Email visibility is saved on this device.'}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <DialogPrimitive.Close asChild>
              <Button variant="ghost" className="h-9 rounded-lg px-4 text-sm text-muted-foreground">
                {showSave ? 'Cancel' : 'Done'}
              </Button>
            </DialogPrimitive.Close>
            {showSave && (
              <Button onClick={controller.save} className="h-9 rounded-lg px-4 text-sm font-medium shadow-none">
                Save changes
              </Button>
            )}
          </div>
        </footer>
      </div>
    </>
  );
}
