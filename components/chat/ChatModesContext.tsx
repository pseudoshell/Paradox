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
  searchEnabled: boolean;
  researchEnabled: boolean;
  searchEnabledRef: { current: boolean };
  researchEnabledRef: { current: boolean };
  handleToggleSearch: (enabled: boolean) => void;
  handleToggleResearch: (enabled: boolean) => void;
  resetChatModes: () => void;
}

const ChatModesContext = createContext<ChatModesContextValue | null>(null);

export function ChatModesProvider({ children }: { children: ReactNode }) {
  const [searchEnabled, setSearchEnabled] = useState(false);
  const [researchEnabled, setResearchEnabled] = useState(false);
  const searchEnabledRef = useRef(false);
  const researchEnabledRef = useRef(false);

  const resetChatModes = useCallback(() => {
    setSearchEnabled(false);
    setResearchEnabled(false);
    searchEnabledRef.current = false;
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

  const handleToggleSearch = useCallback((enabled: boolean) => {
    setSearchEnabled(enabled);
    searchEnabledRef.current = enabled;

    if (enabled) {
      setResearchEnabled(false);
      researchEnabledRef.current = false;
    }
  }, []);

  const handleToggleResearch = useCallback((enabled: boolean) => {
    setResearchEnabled(enabled);
    researchEnabledRef.current = enabled;

    if (enabled) {
      setSearchEnabled(false);
      searchEnabledRef.current = false;
    }
  }, []);

  const value = useMemo<ChatModesContextValue>(() => ({
    searchEnabled,
    researchEnabled,
    searchEnabledRef,
    researchEnabledRef,
    handleToggleSearch,
    handleToggleResearch,
    resetChatModes,
  }), [
    searchEnabled,
    researchEnabled,
    handleToggleSearch,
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
