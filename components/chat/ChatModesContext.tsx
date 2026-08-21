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

const SEARCH_STORAGE_KEY = 'search-enabled';
const RESEARCH_STORAGE_KEY = 'research-enabled';

/**
 * Retired browser-local provider keys (model + search). Credentials now live
 * exclusively in the server-side vault or platform environment; stale copies
 * are wiped from storage on boot.
 */
const LEGACY_PROVIDER_KEY_STORAGE_ENTRIES = [
  'gemini-api-key',
  'perplexity-api-key',
  'mistral-api-key',
  'inception-api-key',
  'zenmux-api-key',
  'nvidia-api-key',
  'tavily-api-key',
  'exa-api-key',
  'firecrawl-api-key',
] as const;

function purgeLegacyProviderKeys(): void {
  for (const storageKey of LEGACY_PROVIDER_KEY_STORAGE_ENTRIES) {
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
}

const ChatModesContext = createContext<ChatModesContextValue | null>(null);

export function ChatModesProvider({ children }: { children: ReactNode }) {
  const [searchEnabled, setSearchEnabled] = useState(false);
  const [researchEnabled, setResearchEnabled] = useState(false);
  const searchEnabledRef = useRef(false);
  const researchEnabledRef = useRef(false);

  useEffect(() => {
    purgeLegacyProviderKeys();
    const storedResearch = localStorage.getItem(RESEARCH_STORAGE_KEY) === 'true';
    const storedSearch = !storedResearch && localStorage.getItem(SEARCH_STORAGE_KEY) === 'true';

    setSearchEnabled(storedSearch);
    setResearchEnabled(storedResearch);
    searchEnabledRef.current = storedSearch;
    researchEnabledRef.current = storedResearch;
  }, []);

  const handleToggleSearch = useCallback((enabled: boolean) => {
    setSearchEnabled(enabled);
    searchEnabledRef.current = enabled;
    localStorage.setItem(SEARCH_STORAGE_KEY, String(enabled));

    if (enabled) {
      setResearchEnabled(false);
      researchEnabledRef.current = false;
      localStorage.setItem(RESEARCH_STORAGE_KEY, 'false');
    }
  }, []);

  const handleToggleResearch = useCallback((enabled: boolean) => {
    setResearchEnabled(enabled);
    researchEnabledRef.current = enabled;
    localStorage.setItem(RESEARCH_STORAGE_KEY, String(enabled));

    if (enabled) {
      setSearchEnabled(false);
      searchEnabledRef.current = false;
      localStorage.setItem(SEARCH_STORAGE_KEY, 'false');
    }
  }, []);

  const value = useMemo<ChatModesContextValue>(() => ({
    searchEnabled,
    researchEnabled,
    searchEnabledRef,
    researchEnabledRef,
    handleToggleSearch,
    handleToggleResearch,
  }), [
    searchEnabled,
    researchEnabled,
    handleToggleSearch,
    handleToggleResearch,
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
