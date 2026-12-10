"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useMobileBackDismiss } from '@/hooks/use-mobile-back-dismiss';
import type { SettingsTabId } from './types';

export function useSettingsModalController({
  isOpen,
  isMobile,
  onClose,
}: {
  isOpen: boolean;
  isMobile: boolean;
  onClose: () => void;
}) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const mobileViewRef = useRef<SettingsTabId | null>(null);
  const mobileViewHistoryEntryRef = useRef<string | null>(null);
  const [activeTab, setActiveTab] = useState<SettingsTabId>('appearance');
  const [mobileView, setMobileView] = useState<SettingsTabId | null>(null);

  useEffect(() => {
    mobileViewRef.current = mobileView;
  }, [mobileView]);

  useEffect(() => {
    if (isOpen) {
      mobileViewRef.current = null;
      mobileViewHistoryEntryRef.current = null;
      setActiveTab('appearance');
      setMobileView(null);
    }
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const beforeDismiss = useCallback((event: PopStateEvent) => {
    const viewEntryId = mobileViewHistoryEntryRef.current;
    if (
      mobileViewRef.current
      && viewEntryId
      && event.state?.paradoxModalView !== viewEntryId
    ) {
      mobileViewHistoryEntryRef.current = null;
      setMobileView(null);
      return true;
    }
    return false;
  }, []);

  const getDismissHistoryDelta = useCallback(() => {
    const viewEntryId = mobileViewHistoryEntryRef.current;
    if (
      viewEntryId
      && typeof window !== 'undefined'
      && window.history.state?.paradoxModalView === viewEntryId
    ) {
      return -2;
    }
    return -1;
  }, []);

  const { runAfterHistoryDismiss } = useMobileBackDismiss({
    isOpen,
    isMobile,
    stateKey: 'paradoxModal',
    entryPrefix: 'settings',
    onDismiss: onClose,
    onBeforeDismiss: beforeDismiss,
    getDismissHistoryDelta,
  });

  useEffect(() => {
    if (!isOpen || !isMobile || !mobileView || typeof window === 'undefined') return;
    if (mobileViewHistoryEntryRef.current) return;
    const entryId = `settings-view-${mobileView}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    mobileViewHistoryEntryRef.current = entryId;
    window.history.pushState(
      { ...(window.history.state || {}), paradoxModalView: entryId },
      '',
      window.location.href
    );
  }, [isOpen, isMobile, mobileView]);

  const closeMobileView = () => {
    if (mobileViewHistoryEntryRef.current && window.history.state?.paradoxModalView) {
      window.history.back();
    } else {
      setMobileView(null);
    }
  };

  const close = useCallback(() => {
    if (isOpen) runAfterHistoryDismiss(onClose);
  }, [isOpen, onClose, runAfterHistoryDismiss]);

  return {
    contentRef,
    activeTab,
    setActiveTab,
    mobileView,
    setMobileView,
    close,
    closeMobileView,
  };
}

export type SettingsModalController = ReturnType<typeof useSettingsModalController>;
