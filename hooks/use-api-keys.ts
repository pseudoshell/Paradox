import { useState, useEffect } from 'react';

/**
 * Search-provider keys supplied by the user. Model-provider credentials are
 * resolved server-side from the encrypted vault and never transit the browser.
 */
export interface ApiKeys {
  tavilyApiKey: string | null;
  exaApiKey: string | null;
  firecrawlApiKey: string | null;
}

/** Legacy browser-local model-provider keys made dormant by the cloud vault. */
const LEGACY_MODEL_KEY_STORAGE_ENTRIES = [
  'gemini-api-key',
  'perplexity-api-key',
  'mistral-api-key',
  'inception-api-key',
  'zenmux-api-key',
  'nvidia-api-key',
] as const;

function purgeLegacyModelKeys(): void {
  for (const storageKey of LEGACY_MODEL_KEY_STORAGE_ENTRIES) {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Storage unavailable (private mode); nothing to purge.
    }
  }
}

export function useApiKeys() {
  const [keys, setKeys] = useState<ApiKeys>({
    tavilyApiKey: null,
    exaApiKey: null,
    firecrawlApiKey: null,
  });

  useEffect(() => {
    purgeLegacyModelKeys();
    setKeys({
      tavilyApiKey: localStorage.getItem('tavily-api-key'),
      exaApiKey: localStorage.getItem('exa-api-key'),
      firecrawlApiKey: localStorage.getItem('firecrawl-api-key'),
    });
  }, []);

  const updateKey = (keyName: keyof ApiKeys, value: string | null) => {
    setKeys(prev => ({ ...prev, [keyName]: value }));
  };

  return { keys, updateKey };
}
