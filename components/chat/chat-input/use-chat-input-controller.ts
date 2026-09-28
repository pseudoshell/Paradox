"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
import { useCloudConnectors } from '@/hooks/use-cloud-connectors';
import {
  buildComposerCommands,
  type ComposerCommandDefinition,
} from './command-menu/registry';
import { useComposerCommandMenu } from './command-menu/use-composer-command-menu';
import { isMobileOrTablet } from './icons';
import type { ChatInputProps } from './types';

export function useChatInputController(props: ChatInputProps) {
  const {
    handleFileUpload,
    handleSubmit,
    onExpandedChange,
    onOpenSettingsTab,
    onToggleMcpId,
    onToggleResearch,
    onToggleSearch,
    selectedImages,
    selectedPDFs,
    setMessage: setExternalMessage,
  } = props;
  const [localMessage, setLocalMessage] = useState(props.message || '');
  const [caretPosition, setCaretPosition] = useState((props.message || '').length);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragCounterRef = useRef(0);
  const wasLoadingRef = useRef(props.isLoading);
  const [isDragging, setIsDragging] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [showAttachDropdown, setShowAttachDropdown] = useState(false);
  const [showMobileAttachSheet, setShowMobileAttachSheet] = useState(false);
  const [showAppsSubmenu, setShowAppsSubmenu] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isSearchCapsuleHovered, setIsSearchCapsuleHovered] = useState(false);
  const [isResearchCapsuleHovered, setIsResearchCapsuleHovered] = useState(false);
  const { integrations: mcpServers } = useCloudConnectors();
  const activeApps = useMemo(
    () => mcpServers.filter(server => server.isEnabled && server.status === 'connected'),
    [mcpServers],
  );
  const composerCommands = useMemo(
    () => buildComposerCommands(activeApps, { isIncognito: props.isIncognito }),
    [activeApps, props.isIncognito],
  );

  useEffect(() => {
    const nextMessage = props.message || '';
    setLocalMessage(nextMessage);
    setCaretPosition(nextMessage.length);
  }, [props.message]);

  const expanded = useMemo(() => {
    if (isMobile) {
      return (isFocused && localMessage.length > 0)
        || props.selectedImages.length > 0
        || props.selectedPDFs.length > 0
        || Boolean(props.searchEnabled)
        || Boolean(props.researchEnabled);
    }
    return localMessage.length > 0
      || props.selectedImages.length > 0
      || props.selectedPDFs.length > 0
      || Boolean(props.searchEnabled)
      || Boolean(props.researchEnabled);
  }, [isFocused, isMobile, localMessage.length, props.researchEnabled, props.searchEnabled, props.selectedImages.length, props.selectedPDFs.length]);

  useEffect(() => {
    onExpandedChange?.(expanded);
  }, [expanded, onExpandedChange]);

  const previousLengthRef = useRef(0);
  const adjustTextareaHeight = useCallback((forceShrink = false) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    if (!expanded) {
      if (textarea.style.height !== '24px') {
        textarea.style.height = '24px';
      }
      return;
    }
    const currentLen = textarea.value.length;
    if (currentLen === 0) {
      textarea.style.height = 'auto';
      previousLengthRef.current = 0;
      return;
    }

    const isShrinking = forceShrink || currentLen < previousLengthRef.current;
    previousLengthRef.current = currentLen;

    if (isShrinking) {
      textarea.style.height = 'auto';
    }
    const maxHeight = props.isInitialView ? 240 : 160;
    const newHeight = Math.min(textarea.scrollHeight, maxHeight);
    const targetHeightStr = `${newHeight}px`;
    if (textarea.style.height !== targetHeightStr) {
      textarea.style.height = targetHeightStr;
    }
  }, [expanded, props.isInitialView]);

  useIsomorphicLayoutEffect(() => {
    adjustTextareaHeight(true);
    const textarea = textareaRef.current;
    if (!textarea || expanded) return;
    textarea.scrollTop = 0;
    textarea.scrollLeft = 0;
  }, [adjustTextareaHeight, expanded, localMessage]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (showAttachDropdown && !target.closest('.attach-dropdown-container')) {
        setShowAttachDropdown(false);
      }
    };
    document.addEventListener('click', handleOutsideClick);
    return () => document.removeEventListener('click', handleOutsideClick);
  }, [showAttachDropdown]);

  useEffect(() => {
    if (!isMobileOrTablet() && wasLoadingRef.current && !props.isLoading && !props.isInitialView) {
      textareaRef.current?.focus();
    }
    wasLoadingRef.current = props.isLoading;
  }, [props.isInitialView, props.isLoading]);
  useEffect(() => {
    if (!isMobileOrTablet() && props.shouldFocus) textareaRef.current?.focus();
  }, [props.shouldFocus]);
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  useEffect(() => {
    const dragEnter = (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      dragCounterRef.current++;
      if (dragCounterRef.current === 1) setIsDragging(true);
    };
    const dragLeave = (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      dragCounterRef.current--;
      if (dragCounterRef.current === 0) setIsDragging(false);
    };
    const dragOver = (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const drop = (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setIsDragging(false);
      dragCounterRef.current = 0;
      const files = Array.from(event.dataTransfer?.files || []);
      if (files.length === 0) return;
      handleFileUpload({ target: { files } } as unknown as React.ChangeEvent<HTMLInputElement>);
    };
    window.addEventListener('dragenter', dragEnter);
    window.addEventListener('dragleave', dragLeave);
    window.addEventListener('dragover', dragOver);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', dragEnter);
      window.removeEventListener('dragleave', dragLeave);
      window.removeEventListener('dragover', dragOver);
      window.removeEventListener('drop', drop);
    };
  }, [handleFileUpload]);

  useEffect(() => {
    if (!props.searchEnabled) setIsSearchCapsuleHovered(false);
  }, [props.searchEnabled]);
  useEffect(() => {
    if (!props.researchEnabled) setIsResearchCapsuleHovered(false);
  }, [props.researchEnabled]);

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const hasPendingAttachments = Boolean(
    props.attachments && props.attachments.some((a) => a.status === 'uploading' || a.status === 'compressing')
  );

  const isSendDisabled = useMemo(() => {
    if (!mounted) return false;
    if (hasPendingAttachments) return true;
    const hasAttachments = Boolean(props.attachments && props.attachments.length > 0);
    return !(localMessage.trim() || props.selectedImages.length > 0 || props.selectedPDFs.length > 0 || hasAttachments);
  }, [mounted, hasPendingAttachments, localMessage, props.selectedImages.length, props.selectedPDFs.length, props.attachments]);
  const isInputDisabled = false;

  const updateMessage = useCallback((value: string, nextCaretPosition: number) => {
    setLocalMessage(value);
    setCaretPosition(nextCaretPosition);
    setExternalMessage?.(value);
  }, [setExternalMessage]);

  const executeComposerCommand = useCallback((command: ComposerCommandDefinition) => {
    if (command.disabled) return;
    switch (command.action.type) {
      case 'set-mode':
        if (command.action.mode === 'search') onToggleSearch?.(true);
        if (command.action.mode === 'research') onToggleResearch?.(true);
        break;
      case 'toggle-app':
        onToggleMcpId?.(command.action.appId);
        break;
      case 'manage-apps':
        onOpenSettingsTab?.('integrations');
        break;
    }
  }, [onOpenSettingsTab, onToggleMcpId, onToggleResearch, onToggleSearch]);

  const commandMenu = useComposerCommandMenu({
    value: localMessage,
    caretPosition,
    disabled: !isFocused
      || props.isLoading
      || isDragging
      || showAttachDropdown
      || showMobileAttachSheet
      || isInputDisabled,
    availableCommands: composerCommands,
    textareaRef,
    onValueChange: updateMessage,
    onExecute: executeComposerCommand,
  });
  const dismissCommandMenu = commandMenu.dismiss;

  const setAttachDropdownOpen = useCallback((show: boolean) => {
    if (show) dismissCommandMenu();
    setShowAttachDropdown(show);
  }, [dismissCommandMenu]);
  const setMobileAttachSheetOpen = useCallback((show: boolean) => {
    if (show) dismissCommandMenu();
    setShowMobileAttachSheet(show);
  }, [dismissCommandMenu]);
  const setAppsSubmenuOpen = useCallback((show: boolean) => {
    if (show) dismissCommandMenu();
    setShowAppsSubmenu(show);
  }, [dismissCommandMenu]);

  const submit = useCallback(() => {
    if (hasPendingAttachments) return;
    const hasAttachments = Boolean(props.attachments && props.attachments.length > 0);
    dismissCommandMenu();
    if (isMobileOrTablet()) textareaRef.current?.blur();
    void Promise.resolve(handleSubmit(localMessage)).catch(() => {});
    setLocalMessage('');
    setCaretPosition(0);
    previousLengthRef.current = 0;
    if (textareaRef.current) {
      textareaRef.current.value = '';
      textareaRef.current.style.height = expanded ? 'auto' : '24px';
    }
  }, [dismissCommandMenu, expanded, handleSubmit, hasPendingAttachments, localMessage, selectedImages.length, selectedPDFs.length, props.attachments]);

  const attach = useCallback((type: 'image' | 'pdf' | 'all') => {
    if (fileInputRef.current) {
      fileInputRef.current.accept = type === 'image'
        ? '.png,.jpg,.jpeg,.gif,.webp,.svg,.mp4,.webm,.mov'
        : type === 'pdf'
        ? '.pdf,.txt,.md,.py,.ts,.tsx,.js,.jsx,.json,.csv,.sql,.yaml,.yml,.xml,.sh,.env,.xyz'
        : '.png,.jpg,.jpeg,.gif,.webp,.svg,.mp4,.webm,.mov,.mp3,.wav,.m4a,.ogg,.pdf,.txt,.md,.py,.ts,.tsx,.js,.jsx,.json,.csv,.sql,.yaml,.yml,.xml,.sh,.env,.xyz';
      fileInputRef.current.click();
    }
    setShowAttachDropdown(false);
    setShowMobileAttachSheet(false);
    dismissCommandMenu();
  }, [dismissCommandMenu]);

  const handleTextChange = useCallback((value: string, nextCaretPosition: number) => {
    updateMessage(value, nextCaretPosition);
    adjustTextareaHeight();
  }, [adjustTextareaHeight, updateMessage]);
  const handleSelectionChange = useCallback((nextCaretPosition: number) => {
    setCaretPosition(nextCaretPosition);
  }, []);
  const handleFocus = useCallback(() => {
    setIsFocused(true);
    const textarea = textareaRef.current;
    if (!textarea) return;

    const selectionStart = textarea.selectionStart;
    const selectionEnd = textarea.selectionEnd;
    setCaretPosition(selectionStart);

    // Preserve deliberate pointer, touch, and programmatic selections. The
    // delayed reset is only needed for the legacy auto-focus-at-zero case.
    if (textarea.value.length === 0 || selectionStart !== 0 || selectionEnd !== 0) return;

    const length = textarea.value.length;
    const moveToEnd = () => {
      textarea.setSelectionRange(length, length);
      textarea.scrollTop = textarea.scrollHeight;
      setCaretPosition(length);
    };
    setTimeout(moveToEnd, 50);
    setTimeout(moveToEnd, 150);
    setTimeout(moveToEnd, 350);
  }, []);
  const handleBlur = useCallback(() => {
    setIsFocused(false);
    const textarea = textareaRef.current;
    if (!textarea) return;
    const moveToStart = () => {
      textarea.scrollTop = 0;
      textarea.scrollLeft = 0;
    };
    setTimeout(moveToStart, 50);
    setTimeout(moveToStart, 150);
    setTimeout(moveToStart, 350);
  }, []);
  const handlePaste = useCallback((event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      event.preventDefault();
      handleFileUpload({ target: { files } } as unknown as React.ChangeEvent<HTMLInputElement>);
    }
  }, [handleFileUpload]);

  return {
    localMessage,
    textareaRef,
    fileInputRef,
    activeApps,
    isDragging,
    isMobile,
    expanded,
    showAttachDropdown,
    setShowAttachDropdown: setAttachDropdownOpen,
    showMobileAttachSheet,
    setShowMobileAttachSheet: setMobileAttachSheetOpen,
    showAppsSubmenu,
    setShowAppsSubmenu: setAppsSubmenuOpen,
    isSearchCapsuleHovered,
    setIsSearchCapsuleHovered,
    isResearchCapsuleHovered,
    setIsResearchCapsuleHovered,
    isSendDisabled,
    isInputDisabled,
    submit,
    attach,
    adjustTextareaHeight,
    handleTextChange,
    handleSelectionChange,
    handleFocus,
    handleBlur,
    handlePaste,
    commandMenu,
  };
}
