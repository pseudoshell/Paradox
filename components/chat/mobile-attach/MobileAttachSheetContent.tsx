"use client";

import { ChevronLeft } from 'lucide-react';
import { AnimatePresence } from 'framer-motion';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ModalCloseButton } from '@/components/ui/modal-close-button';
import type { MobileAttachSheetProps } from './types';
import type { MobileAttachController } from './use-mobile-attach-controller';
import { MobileAttachAppsView } from './MobileAttachAppsView';
import { MobileAttachMainView } from './MobileAttachMainView';

type MobileAttachSheetContentProps = Omit<MobileAttachSheetProps, 'isOpen' | 'onClose' | 'onManageConnectors'> & {
  controller: MobileAttachController;
};

export function MobileAttachSheetContent({
  controller,
  onAttachImage,
  onAttachDocument,
  searchEnabled,
  onToggleSearch,
  researchEnabled,
  onToggleResearch,
  activeApps,
  selectedMcpIds,
  onToggleMcpId,
  isIncognito,
}: MobileAttachSheetContentProps) {
  const { view, setView, selectedAppsCount, backToMain, manageConnectors } = controller;

  return (
    <>
      <DialogPrimitive.Title className="sr-only">Input actions</DialogPrimitive.Title>
      <DialogPrimitive.Description className="sr-only">
        Upload files, toggle modes, and manage apps
      </DialogPrimitive.Description>

      <div className="flex cursor-grab justify-center pb-2 pt-2.5">
        <div className="h-[4px] w-11 rounded-full bg-foreground/35" />
      </div>

      <div className="flex h-11 items-center justify-between px-4">
        {view === 'apps' ? (
          <button
            type="button"
            onClick={backToMain}
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:text-foreground transition-colors active:bg-foreground/[0.06]"
            aria-label="Back to actions"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={2} />
          </button>
        ) : (
          <div className="h-9 w-9" />
        )}

        <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
          {view === 'apps' ? 'Apps' : 'Add to chat'}
        </h2>

        <DialogPrimitive.Close asChild>
          <ModalCloseButton aria-label="Close actions" iconSize={15} />
        </DialogPrimitive.Close>
      </div>

      <div className="relative overflow-hidden">
        <AnimatePresence initial={false} mode="wait">
          {view === 'main' ? (
            <MobileAttachMainView
              onAttachImage={onAttachImage}
              onAttachDocument={onAttachDocument}
              searchEnabled={searchEnabled}
              onToggleSearch={onToggleSearch}
              researchEnabled={researchEnabled}
              onToggleResearch={onToggleResearch}
              activeApps={activeApps}
              selectedAppsCount={selectedAppsCount}
              onOpenApps={() => setView('apps')}
              isIncognito={isIncognito}
            />
          ) : (
            <MobileAttachAppsView
              activeApps={activeApps}
              selectedMcpIds={selectedMcpIds}
              onToggleMcpId={onToggleMcpId}
              onManageConnectors={manageConnectors}
            />
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
