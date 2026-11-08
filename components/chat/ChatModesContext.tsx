"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

/**
 * Retired browser-local provider keys and legacy prompt mode toggles.
 * Prompt modes are transient composer states, and provider credentials live
 * exclusively in the server-side vault or platform environment. Stale copies
 * are wiped from storage on boot and during auth cleanup.
 */
const LEGACY_STORAGE_ENTRIES = [
  'gemini-api-key',
  'perplexity-api-key',
  'mistral-api-key',
  'inception-api-key',
  'zenmux-api-key',
  'nvidia-api-key',
  'openrouter-api-key',
  'tavily-api-key',
  'exa-api-key',
  'firecrawl-api-key',
  'search-enabled',
  'research-enabled',
] as const;

function purgeLegacyStorageEntries(): void {
  for (const storageKey of LEGACY_STORAGE_ENTRIES) {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Storage unavailable; nothing to purge.
    }
  }
}

interface ChatModesContextValue {
  /**
   * Deep research is the one explicit mode: it replaces the chat pipeline with
   * the research one. Web search has no switch — the model decides per turn.
   */
  researchEnabled: boolean;
  researchEnabledRef: { current: boolean };
  handleToggleResearch: (enabled: boolean) => void;
  resetChatModes: () => void;
}

const ChatModesContext = createContext<ChatModesContextValue | null>(null);

export function ChatModesProvider({ children }: { children: ReactNode }) {
  const [researchEnabled, setResearchEnabled] = useState(false);
  const researchEnabledRef = useRef(false);

  const resetChatModes = useCallback(() => {
    setResearchEnabled(false);
    researchEnabledRef.current = false;
  }, []);

  useEffect(() => {
    purgeLegacyStorageEntries();

    const handleAuthChanged = () => {
      resetChatModes();
    };

    window.addEventListener('paradox:auth-changed', handleAuthChanged);
    return () => {
      window.removeEventListener('paradox:auth-changed', handleAuthChanged);
    };
  }, [resetChatModes]);

  const handleToggleResearch = useCallback((enabled: boolean) => {
    setResearchEnabled(enabled);
    researchEnabledRef.current = enabled;
  }, []);

  const value = useMemo<ChatModesContextValue>(() => ({
    researchEnabled,
    researchEnabledRef,
    handleToggleResearch,
    resetChatModes,
  }), [
    researchEnabled,
    handleToggleResearch,
    resetChatModes,
  ]);

  return (
    <ChatModesContext.Provider value={value}>
      {children}
    </ChatModesContext.Provider>
  );
}

export function useChatModesContext() {
  const context = useContext(ChatModesContext);
  if (!context) {
    throw new Error('useChatModesContext must be used within ChatModesProvider');
  }
  return context;
}
