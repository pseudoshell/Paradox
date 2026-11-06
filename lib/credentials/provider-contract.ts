import type {
  ModelCredentialProvider,
  SearchCredentialProvider,
} from './provider-selection';

const MAX_SECRET_BYTES = 65_536;

export const PLATFORM_CREDENTIAL_ENVIRONMENT_KEYS = {
  model: {
    google: 'PARADOX_PLATFORM_GOOGLE_API_KEY',
    inception: 'PARADOX_PLATFORM_INCEPTION_API_KEY',
    mistral: 'PARADOX_PLATFORM_MISTRAL_API_KEY',
    nvidia: 'PARADOX_PLATFORM_NVIDIA_API_KEY',
    openrouter: 'PARADOX_PLATFORM_OPENROUTER_API_KEY',
    perplexity: 'PARADOX_PLATFORM_PERPLEXITY_API_KEY',
    zenmux: 'PARADOX_PLATFORM_ZENMUX_API_KEY',
  },
  search: {
    exa: 'PARADOX_PLATFORM_EXA_API_KEY',
    firecrawl: 'PARADOX_PLATFORM_FIRECRAWL_API_KEY',
    tavily: 'PARADOX_PLATFORM_TAVILY_API_KEY',
  },
} as const;

type PlatformEnvironmentKey =
  | (typeof PLATFORM_CREDENTIAL_ENVIRONMENT_KEYS.model)[ModelCredentialProvider]
  | (typeof PLATFORM_CREDENTIAL_ENVIRONMENT_KEYS.search)[SearchCredentialProvider];

export type PlatformCredentialEnvironment = Partial<
  Record<PlatformEnvironmentKey, string | undefined>
>;

export interface PlatformCredentialAvailability {
  model: Record<ModelCredentialProvider, boolean>;
  search: Record<SearchCredentialProvider, boolean>;
}

export class PlatformCredentialError extends Error {
  readonly code = 'PLATFORM_CREDENTIAL_UNAVAILABLE';
  readonly retryable = false;

  constructor() {
    super('The platform provider credential is unavailable.');
    this.name = 'PlatformCredentialError';
  }
}

/**
 * Framework-independent core used by the server-only environment adapter.
 * It never enumerates, serializes, or logs credential values.
 */
export class PlatformCredentialStore {
  private readonly environment: PlatformCredentialEnvironment;

  constructor(environment: PlatformCredentialEnvironment) {
    this.environment = environment;
  }

  resolveModelProvider(provider: ModelCredentialProvider): string {
    return this.resolve(PLATFORM_CREDENTIAL_ENVIRONMENT_KEYS.model[provider]);
  }

  resolveSearchProvider(provider: SearchCredentialProvider): string {
    return this.resolve(PLATFORM_CREDENTIAL_ENVIRONMENT_KEYS.search[provider]);
  }

  availability(): PlatformCredentialAvailability {
    return {
      model: Object.fromEntries(
        (Object.keys(
          PLATFORM_CREDENTIAL_ENVIRONMENT_KEYS.model,
        ) as ModelCredentialProvider[]).map((provider) => [
          provider,
          this.isConfigured(
            PLATFORM_CREDENTIAL_ENVIRONMENT_KEYS.model[provider],
          ),
        ]),
      ) as Record<ModelCredentialProvider, boolean>,
      search: Object.fromEntries(
        (Object.keys(
          PLATFORM_CREDENTIAL_ENVIRONMENT_KEYS.search,
        ) as SearchCredentialProvider[]).map((provider) => [
          provider,
          this.isConfigured(
            PLATFORM_CREDENTIAL_ENVIRONMENT_KEYS.search[provider],
          ),
        ]),
      ) as Record<SearchCredentialProvider, boolean>,
    };
  }

  private isConfigured(environmentKey: PlatformEnvironmentKey): boolean {
    try {
      this.resolve(environmentKey);
      return true;
    } catch {
      return false;
    }
  }

  private resolve(environmentKey: PlatformEnvironmentKey): string {
    const credential = this.environment[environmentKey];
    if (
      typeof credential !== 'string' ||
      credential.length === 0 ||
      credential.trim() !== credential ||
      new TextEncoder().encode(credential).byteLength > MAX_SECRET_BYTES
    ) {
      throw new PlatformCredentialError();
    }
    return credential;
  }
}
