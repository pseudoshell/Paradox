"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCloudConnectors } from '@/hooks/use-cloud-connectors';

const storageKey = (chatId: string) => `paradox_active_mcp_${chatId}`;
const MAX_SELECTED_CONNECTORS = 5;

export function useChatIntegrations(chatId: string | null) {
  const [selectedMcpIds, setSelectedMcpIds] = useState<string[]>([]);
  const selectedMcpIdsRef = useRef(selectedMcpIds);
  const { integrations, loading, error } = useCloudConnectors();
  const lastRestoredChatIdRef = useRef<string | null | undefined>(undefined);

  const setSelection = useCallback((nextOrUpdater: string[] | ((prev: string[]) => string[])) => {
    setSelectedMcpIds(prev => {
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
      selectedMcpIdsRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    selectedMcpIdsRef.current = selectedMcpIds;
  }, [selectedMcpIds]);

  // Enabled connector IDs: stable set that does NOT change when tool definitions hydrate
  const enabledIds = useMemo(() => {
    return new Set(
      integrations
        .filter(server => server.isEnabled)
        .map(server => server.id),
    );
  }, [integrations]);

  // Restoration effect: runs ONLY when chatId changes (or initial mount)
  useEffect(() => {
    // Navigating to a new chat (chatId is null):
    if (!chatId) {
      // Only clear if transitioning from an existing chat, not if user already made selections in new chat
      if (lastRestoredChatIdRef.current !== null && lastRestoredChatIdRef.current !== undefined) {
        setSelection([]);
      }
      lastRestoredChatIdRef.current = null;
      return;
    }

    if (lastRestoredChatIdRef.current === chatId) return;
    lastRestoredChatIdRef.current = chatId;
    try {
      const stored = localStorage.getItem(storageKey(chatId));
      if (!stored) {
        setSelection([]);
        return;
      }
      const parsed: unknown = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        const validIds = parsed.filter((id): id is string => typeof id === 'string');
        if (!loading && !error) {
          // If metadata is already loaded, filter against enabledIds immediately
          setSelection(
            validIds.filter(id => enabledIds.has(id)).slice(0, MAX_SELECTED_CONNECTORS),
          );
        } else {
          // On cold start while installations are loading, tentatively retain stored IDs
          // to prevent dropping selections before metadata arrives
          setSelection(validIds.slice(0, MAX_SELECTED_CONNECTORS));
        }
      } else {
        setSelection([]);
      }
    } catch (error) {
      console.error('Failed to parse active MCPs:', error);
      setSelection([]);
    }
  }, [chatId, enabledIds, loading, error, setSelection]);

  // Deferred pruning effect: runs when installations finish loading or when enabled connectors change.
  // Only prunes IDs that are revoked/disabled; NEVER resets selection to empty in a new chat.
  useEffect(() => {
    if (loading || error) return;

    setSelection(previous => {
      if (previous.length === 0) return previous;
      const next = previous.filter(id => enabledIds.has(id));
      if (next.length !== previous.length) {
        if (chatId) {
          localStorage.setItem(storageKey(chatId), JSON.stringify(next));
        }
        return next;
      }
      return previous;
    });
  }, [loading, error, enabledIds, chatId, setSelection]);

  const handleToggleMcpId = useCallback((id: string) => {
    setSelection(previous => {
      const next = previous.includes(id)
        ? previous.filter(currentId => currentId !== id)
        : previous.length < MAX_SELECTED_CONNECTORS
          ? [...previous, id]
          : previous;
      if (chatId) {
        localStorage.setItem(storageKey(chatId), JSON.stringify(next));
      }
      return next;
    });
  }, [chatId, setSelection]);

  const persistForChat = useCallback((nextChatId: string) => {
    if (!nextChatId) return;
    localStorage.setItem(storageKey(nextChatId), JSON.stringify(selectedMcpIdsRef.current));
    lastRestoredChatIdRef.current = nextChatId;
  }, []);

  return {
    selectedMcpIds,
    selectedMcpIdsRef,
    handleToggleMcpId,
    persistForChat,
  };
}
