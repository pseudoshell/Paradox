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

/**
 * Older deployments hold a key under the provider's own name. The canonical
 * name always wins; these are only read when it is unset.
 */
const LEGACY_CREDENTIAL_ENVIRONMENT_KEYS: Record<
  PlatformEnvironmentKey,
  readonly string[]
> = {
  PARADOX_PLATFORM_EXA_API_KEY: ['EXA_API_KEY'],
  PARADOX_PLATFORM_FIRECRAWL_API_KEY: ['FIRECRAWL_API_KEY'],
  PARADOX_PLATFORM_GOOGLE_API_KEY: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  PARADOX_PLATFORM_INCEPTION_API_KEY: ['INCEPTION_API_KEY'],
  PARADOX_PLATFORM_MISTRAL_API_KEY: ['MISTRAL_API_KEY'],
  PARADOX_PLATFORM_NVIDIA_API_KEY: ['NVIDIA_API_KEY'],
  PARADOX_PLATFORM_OPENROUTER_API_KEY: ['OPENROUTER_API_KEY'],
  PARADOX_PLATFORM_PERPLEXITY_API_KEY: ['PERPLEXITY_API_KEY'],
  PARADOX_PLATFORM_TAVILY_API_KEY: ['TAVILY_API_KEY'],
  PARADOX_PLATFORM_ZENMUX_API_KEY: ['ZENMUX_API_KEY'],
};

/** Every key the store can serve, model providers first. */
export const PLATFORM_CREDENTIAL_ENVIRONMENT_KEY_LIST: readonly PlatformEnvironmentKey[] = [
  ...Object.values(PLATFORM_CREDENTIAL_ENVIRONMENT_KEYS.model),
  ...Object.values(PLATFORM_CREDENTIAL_ENVIRONMENT_KEYS.search),
];

/**
 * The deployment's provider keys under their canonical names. Every key in the
 * contract is read here, so adding a provider to the contract cannot leave it
 * unreadable at runtime, which is how OpenRouter was silently unavailable
 * while its key sat in the environment.
 */
export function readPlatformCredentialEnvironment(
  source: Record<string, string | undefined>,
): PlatformCredentialEnvironment {
  const environment: PlatformCredentialEnvironment = {};
  for (const key of PLATFORM_CREDENTIAL_ENVIRONMENT_KEY_LIST) {
    const value = [key, ...LEGACY_CREDENTIAL_ENVIRONMENT_KEYS[key]]
      .map((name) => source[name])
      .find((candidate) => candidate !== undefined);
    if (value !== undefined) {
      environment[key] = value;
    }
  }
  return environment;
}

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
