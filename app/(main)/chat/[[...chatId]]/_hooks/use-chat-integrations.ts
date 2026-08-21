"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useCloudConnectors } from '@/hooks/use-cloud-connectors';

const storageKey = (chatId: string) => `paradox_active_mcp_${chatId}`;
const MAX_SELECTED_CONNECTORS = 5;

export function useChatIntegrations(chatId: string | null) {
  const [selectedMcpIds, setSelectedMcpIds] = useState<string[]>([]);
  const selectedMcpIdsRef = useRef(selectedMcpIds);
  const { integrations } = useCloudConnectors();

  useEffect(() => {
    selectedMcpIdsRef.current = selectedMcpIds;
  }, [selectedMcpIds]);

  useEffect(() => {
    const loadSelectedMcps = async () => {
      const allEnabled = integrations
        .filter(server => server.isEnabled)
        .map(server => server.id);

      if (chatId) {
        const stored = localStorage.getItem(storageKey(chatId));
        if (stored) {
          try {
            const parsed: unknown = JSON.parse(stored);
            if (Array.isArray(parsed)) {
              setSelectedMcpIds(parsed.filter((id): id is string => (
                typeof id === 'string' && allEnabled.includes(id)
              )).slice(0, MAX_SELECTED_CONNECTORS));
              return;
            }
          } catch (error) {
            console.error('Failed to parse active MCPs:', error);
          }
        }
      }
      setSelectedMcpIds([]);
    };

    void loadSelectedMcps();
  }, [chatId, integrations]);

  const handleToggleMcpId = useCallback((id: string) => {
    setSelectedMcpIds(previous => {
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
  }, [chatId]);

  const persistForChat = useCallback((nextChatId: string) => {
    localStorage.setItem(storageKey(nextChatId), JSON.stringify(selectedMcpIdsRef.current));
  }, []);

  return {
    selectedMcpIds,
    selectedMcpIdsRef,
    handleToggleMcpId,
    persistForChat,
  };
}

