"use client";

import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import { AttachmentControls } from './chat-input/AttachmentControls';
import { AttachmentPreviews } from './chat-input/AttachmentPreviews';
import { ComposerCommandMenu } from './chat-input/command-menu/ComposerCommandMenu';
import { ComposerSubmitButton } from './chat-input/ComposerSubmitButton';
import { ComposerTextarea } from './chat-input/ComposerTextarea';
import { DropOverlay } from './chat-input/DropOverlay';
import { ModeCapsules } from './chat-input/ModeCapsules';
import type { ChatInputProps } from './chat-input/types';
import { useChatInputController } from './chat-input/use-chat-input-controller';

export const ChatInput = ({
  isInitialView = false,
  shouldFocus = false,
  searchEnabled = false,
  researchEnabled = false,
  selectedMcpIds = [],
  onToggleMcpId = () => {},
  ...rest
}: ChatInputProps) => {
  const props: ChatInputProps = {
    ...rest,
    isInitialView,
    shouldFocus,
    searchEnabled,
    researchEnabled,
    selectedMcpIds,
    onToggleMcpId,
  };
  const controller = useChatInputController(props);

  return (
    <div className="w-full">
      {props.error && (
        <div className={cn(
          'mb-3 p-3 bg-destructive/10 border border-destructive rounded-xl text-destructive text-xs sm:text-sm',
          !isInitialView && 'backdrop-blur-sm',
        )}>
          {props.error}
        </div>
      )}
      <div className="relative isolate w-full">
        <ComposerCommandMenu
          isOpen={controller.commandMenu.isOpen}
          listboxId={controller.commandMenu.listboxId}
          commands={controller.commandMenu.commands}
          activeCommandId={controller.commandMenu.activeCommandId}
          activeChangeSource={controller.commandMenu.activeChangeSource}
          activeMode={searchEnabled ? 'search' : researchEnabled ? 'research' : null}
          selectedMcpIds={selectedMcpIds}
          onActiveCommandChange={controller.commandMenu.setActiveCommandFromPointer}
          onSelectCommand={controller.commandMenu.selectCommand}
        />
        <div className={cn(
          'relative z-10 w-full flex flex-col border group transition-colors duration-150 ease-out',
          'rounded-[26px]',
          'bg-white dark:bg-[hsl(var(--surface-raised))]',
          'shadow-[0_1px_2px_rgba(0,0,0,0.04),0_4px_16px_-6px_rgba(0,0,0,0.06)] dark:shadow-none',
          controller.isDragging
            ? 'border-dashed border-foreground/25 overflow-hidden py-5'
            : 'border-black/[0.07] dark:border-white/[0.06] overflow-visible',
        )}>
          {controller.isDragging ? (
            <DropOverlay />
          ) : (
            <>
              <AttachmentPreviews
                attachments={props.attachments}
                removeAttachment={props.removeAttachment}
                images={props.selectedImages}
                pdfs={props.selectedPDFs}
                removeImage={props.removeImage}
                removePDF={props.removePDF}
              />
              <motion.div
                layout
                transition={{
                  layout: { duration: 0.22, ease: [0.16, 1, 0.3, 1] },
                }}
                className={cn(
                  'w-full relative flex motion-reduce:transition-none',
                  controller.expanded
                    ? 'flex-col px-4 pt-3 pb-12'
                    : 'flex-row items-center gap-1.5 px-1.5 py-1.5 min-h-12',
                )}
              >
                <motion.div
                  layout="position"
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className={cn(
                    'flex items-center gap-1.5 shrink-0 max-w-[calc(100%-4rem)]',
                    controller.expanded ? 'absolute bottom-2 left-2 h-8' : '',
                  )}
                >
                  <AttachmentControls
                    fileInputRef={controller.fileInputRef}
                    isMobile={controller.isMobile}
                    isLoading={props.isLoading}
                    showDropdown={controller.showAttachDropdown}
                    setShowDropdown={controller.setShowAttachDropdown}
                    showMobileSheet={controller.showMobileAttachSheet}
                    setShowMobileSheet={controller.setShowMobileAttachSheet}
                    showAppsSubmenu={controller.showAppsSubmenu}
                    setShowAppsSubmenu={controller.setShowAppsSubmenu}
                    activeApps={controller.activeApps}
                    selectedMcpIds={selectedMcpIds}
                    searchEnabled={searchEnabled}
                    researchEnabled={researchEnabled}
                    onFileUpload={props.handleFileUpload}
                    onAttach={controller.attach}
                    onToggleSearch={props.onToggleSearch}
                    onToggleResearch={props.onToggleResearch}
                    onToggleMcpId={onToggleMcpId}
                    onManageConnectors={() => props.onOpenSettingsTab?.('integrations')}
                    isIncognito={props.isIncognito}
                  />
                  <ModeCapsules
                    searchEnabled={searchEnabled}
                    researchEnabled={researchEnabled}
                    searchHovered={controller.isSearchCapsuleHovered}
                    researchHovered={controller.isResearchCapsuleHovered}
                    setSearchHovered={controller.setIsSearchCapsuleHovered}
                    setResearchHovered={controller.setIsResearchCapsuleHovered}
                    toggleSearch={props.onToggleSearch}
                    toggleResearch={props.onToggleResearch}
                  />
                </motion.div>
                <ComposerTextarea
                  textareaRef={controller.textareaRef}
                  value={controller.localMessage}
                  expanded={controller.expanded}
                  isMobile={controller.isMobile}
                  isLoading={props.isLoading}
                  isSendDisabled={controller.isSendDisabled}
                  isInputDisabled={controller.isInputDisabled}
                  searchEnabled={searchEnabled}
                  researchEnabled={researchEnabled}
                  commandMenuOpen={controller.commandMenu.isOpen}
                  commandMenuListboxId={controller.commandMenu.listboxId}
                  commandMenuActiveOptionId={controller.commandMenu.activeOptionId}
                  onChange={controller.handleTextChange}
                  onSelectionChange={controller.handleSelectionChange}
                  onCommandKeyDown={controller.commandMenu.handleKeyDown}
                  onFocus={controller.handleFocus}
                  onBlur={controller.handleBlur}
                  onPaste={controller.handlePaste}
                  onSubmit={controller.submit}
                />
                <ComposerSubmitButton
                  expanded={controller.expanded}
                  isLoading={props.isLoading}
                  isSendDisabled={controller.isSendDisabled}
                  onStop={props.onStop}
                  onSubmit={controller.submit}
                />
              </motion.div>
            </>
          )}
        </div>
      </div>
      {isInitialView && controller.isInputDisabled && (
        <p className="text-center text-muted-foreground mt-4 text-xs sm:text-sm">
          Please set your API keys in the settings to start chatting
        </p>
      )}
    </div>
  );
};
