import 'server-only';

import type { CredentialActorScope } from './repository.server';
import {
  type PlatformCredentialStore,
} from './provider-contract';
import type {
  ModelCredentialProvider,
  ProviderCredentialSelection,
  SearchCredentialProvider,
} from './provider-selection';
import {
  getPlatformCredentialStore,
} from './platform-credentials.server';
import {
  credentialVaultRepository,
  type CredentialVaultRepository,
} from './repository.server';

export interface ResolvedProviderCredential {
  apiKey: string;
  source: ProviderCredentialSelection['source'];
}

export class ProviderCredentialResolutionError extends Error {
  readonly code = 'PROVIDER_CREDENTIAL_UNAVAILABLE';
  readonly retryable = false;

  constructor() {
    super('The selected provider credential is unavailable.');
    this.name = 'ProviderCredentialResolutionError';
  }
}

export class ProviderCredentialResolver {
  constructor(
    private readonly repository: CredentialVaultRepository =
      credentialVaultRepository,
    private readonly platformCredentials: PlatformCredentialStore =
      getPlatformCredentialStore(),
  ) {}

  async resolveModelProvider(
    context: CredentialActorScope,
    provider: ModelCredentialProvider,
    selection: ProviderCredentialSelection,
  ): Promise<ResolvedProviderCredential> {
    try {
      if (selection.source === 'platform') {
        return {
          apiKey: this.platformCredentials.resolveModelProvider(provider),
          source: selection.source,
        };
      }
      return {
        apiKey: await this.repository.resolveForProvider(
          context,
          selection.credentialId,
          'model-provider-key',
          provider,
        ),
        source: selection.source,
      };
    } catch {
      throw new ProviderCredentialResolutionError();
    }
  }

  async resolveSearchProvider(
    context: CredentialActorScope,
    provider: SearchCredentialProvider,
    selection: ProviderCredentialSelection,
  ): Promise<ResolvedProviderCredential> {
    try {
      if (selection.source === 'platform') {
        return {
          apiKey: this.platformCredentials.resolveSearchProvider(provider),
          source: selection.source,
        };
      }
      return {
        apiKey: await this.repository.resolveForProvider(
          context,
          selection.credentialId,
          'search-provider-key',
          provider,
        ),
        source: selection.source,
      };
    } catch {
      throw new ProviderCredentialResolutionError();
    }
  }
}

export const providerCredentialResolver = new ProviderCredentialResolver();
