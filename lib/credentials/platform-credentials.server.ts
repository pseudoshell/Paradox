import 'server-only';

import {
  PlatformCredentialStore,
  type PlatformCredentialEnvironment,
} from './provider-contract';

let platformCredentialStore: PlatformCredentialStore | undefined;

/**
 * Reads deployment-held provider keys only inside trusted server code.
 * Keys are deliberately not prefixed with NEXT_PUBLIC_ and are never exposed
 * through the availability metadata.
 */
export function getPlatformCredentialStore(): PlatformCredentialStore {
  if (platformCredentialStore) {
    return platformCredentialStore;
  }

  const environment: PlatformCredentialEnvironment = {
    PARADOX_PLATFORM_EXA_API_KEY:
      process.env.PARADOX_PLATFORM_EXA_API_KEY ?? process.env.EXA_API_KEY,
    PARADOX_PLATFORM_FIRECRAWL_API_KEY:
      process.env.PARADOX_PLATFORM_FIRECRAWL_API_KEY ?? process.env.FIRECRAWL_API_KEY,
    PARADOX_PLATFORM_GOOGLE_API_KEY:
      process.env.PARADOX_PLATFORM_GOOGLE_API_KEY ?? process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY,
    PARADOX_PLATFORM_INCEPTION_API_KEY:
      process.env.PARADOX_PLATFORM_INCEPTION_API_KEY ?? process.env.INCEPTION_API_KEY,
    PARADOX_PLATFORM_MISTRAL_API_KEY:
      process.env.PARADOX_PLATFORM_MISTRAL_API_KEY ?? process.env.MISTRAL_API_KEY,
    PARADOX_PLATFORM_NVIDIA_API_KEY:
      process.env.PARADOX_PLATFORM_NVIDIA_API_KEY ?? process.env.NVIDIA_API_KEY,
    PARADOX_PLATFORM_PERPLEXITY_API_KEY:
      process.env.PARADOX_PLATFORM_PERPLEXITY_API_KEY ?? process.env.PERPLEXITY_API_KEY,
    PARADOX_PLATFORM_TAVILY_API_KEY:
      process.env.PARADOX_PLATFORM_TAVILY_API_KEY ?? process.env.TAVILY_API_KEY,
    PARADOX_PLATFORM_ZENMUX_API_KEY:
      process.env.PARADOX_PLATFORM_ZENMUX_API_KEY ?? process.env.ZENMUX_API_KEY,
  };


  platformCredentialStore = new PlatformCredentialStore(environment);
  return platformCredentialStore;
}
