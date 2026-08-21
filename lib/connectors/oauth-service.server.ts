import 'server-only';

import { requireServerActorContext } from '@/lib/auth/server';
import type { ActorContext } from '@/lib/auth/context';
import type { CloudConnectorRepository } from './repository';
import { cloudConnectorRepository } from './repository.server';
import {
  connectorOAuthTransactionRepository,
  type ConnectorOAuthTransactionRepository,
} from './oauth-transaction-repository.server';
import { parseOAuthInstallationId, OAuthTransactionError } from './oauth-transaction';
import {
  discoverConnectorOAuthMetadata,
  OAuthDiscoveryError,
  type OAuthDiscoveryMetadata,
} from './oauth-discovery.server';
import {
  selectServerOAuthClient,
  type SelectedOAuthClient,
} from './oauth-client-selection.server';
import { allowsDevelopmentOAuthLoopback } from './oauth-client-config';
import { buildOAuthAuthorizationUrl } from './oauth-authorization';
import {
  exchangeOAuthAuthorizationCode,
  type OAuthTokenSet,
  OAuthTokenExchangeError,
} from './oauth-token-exchange.server';
import {
  connectorOAuthCompletionRepository,
  type ConnectorOAuthCompletionRepository,
} from './oauth-completion-repository.server';
import {
  connectorOAuthRefreshRepository,
  type ConnectorOAuthRefreshRepository,
} from './oauth-refresh-repository.server';

type ContextResolver = () => Promise<ActorContext>;
type OAuthDiscovery = (
  endpointUrl: string,
  options: { allowLocalhost: boolean },
) => Promise<OAuthDiscoveryMetadata>;
type OAuthClientSelection = (
  metadata: OAuthDiscoveryMetadata,
  options: { allowLocalhost: boolean; allowLoopbackRedirect: boolean },
) => Promise<SelectedOAuthClient>;
type OAuthTokenExchange = (
  transaction: Awaited<ReturnType<ConnectorOAuthTransactionRepository['consume']>>,
  code: unknown,
  options: { allowLocalhost: boolean },
) => Promise<OAuthTokenSet>;

export class ConnectorOAuthService {
  private readonly repository: ConnectorOAuthTransactionRepository;
  private readonly resolveContext: ContextResolver;
  private readonly connectorRepository: CloudConnectorRepository;
  private readonly discoverMetadata: OAuthDiscovery;
  private readonly selectClient: OAuthClientSelection;
  private readonly exchangeCode: OAuthTokenExchange;
  private readonly completionRepository: ConnectorOAuthCompletionRepository;
  private readonly refreshRepository: ConnectorOAuthRefreshRepository;

  constructor(
    repository: ConnectorOAuthTransactionRepository = connectorOAuthTransactionRepository,
    resolveContext: ContextResolver = requireServerActorContext,
    connectorRepository: CloudConnectorRepository = cloudConnectorRepository,
    discoverMetadata: OAuthDiscovery = discoverConnectorOAuthMetadata,
    selectClient: OAuthClientSelection = selectServerOAuthClient,
    exchangeCode: OAuthTokenExchange = exchangeOAuthAuthorizationCode,
    completionRepository: ConnectorOAuthCompletionRepository =
      connectorOAuthCompletionRepository,
    refreshRepository: ConnectorOAuthRefreshRepository =
      connectorOAuthRefreshRepository,
  ) {
    this.repository = repository;
    this.resolveContext = resolveContext;
    this.connectorRepository = connectorRepository;
    this.discoverMetadata = discoverMetadata;
    this.selectClient = selectClient;
    this.exchangeCode = exchangeCode;
    this.completionRepository = completionRepository;
    this.refreshRepository = refreshRepository;
  }

  async discover(installationId: unknown) {
    const parsedInstallationId = parseOAuthInstallationId(installationId);
    const context = await this.resolveContext();
    return this.discoverForContext(context, parsedInstallationId);
  }

  async prepareAuthorization(installationId: unknown) {
    const context = await this.resolveContext();
    const parsedInstallationId = parseOAuthInstallationId(installationId);
    const allowLocalhost = allowLocalConnectorEgress();
    const metadata = await this.discoverForContext(context, parsedInstallationId);
    const { redirectUri, registration } = await this.selectClient(metadata, {
      allowLocalhost,
      allowLoopbackRedirect: allowsDevelopmentOAuthLoopback(process.env.NODE_ENV),
    });
    const transaction = await this.repository.begin(context, {
      authorizationEndpoint: metadata.authorizationEndpoint,
      authorizationServer: metadata.authorizationServer,
      clientId: registration.clientId,
      clientSecret: registration.clientSecret,
      installationId: parsedInstallationId,
      redirectUri,
      registrationAccessToken: registration.registrationAccessToken,
      registrationClientUri: registration.registrationClientUri,
      resource: metadata.resource,
      scopes: metadata.scopesSupported,
      tokenEndpoint: metadata.tokenEndpoint,
      tokenEndpointAuthMethod: registration.tokenEndpointAuthMethod,
    });
    return {
      authorizationUrl: buildOAuthAuthorizationUrl(
        metadata,
        registration,
        transaction,
      ),
      expiresAt: transaction.expiresAt,
    };
  }

  async consume(state: unknown) {
    const context = await this.resolveContext();
    return this.repository.consume(context, String(state ?? ''));
  }

  async completeAuthorization(state: unknown, code: unknown) {
    const context = await this.resolveContext();
    const parsedState = String(state ?? '');
    let transaction;
    try {
      transaction = await this.repository.consume(context, parsedState);
    } catch (error) {
      if (
        error instanceof OAuthTransactionError
        && error.code === 'OAUTH_TRANSACTION_UNAVAILABLE'
      ) {
        return this.completionRepository.result(context, parsedState);
      }
      throw error;
    }

    try {
      const tokens = await this.exchangeCode(transaction, code, {
        allowLocalhost: allowLocalConnectorEgress(),
      });
      return await this.completionRepository.complete(
        context,
        transaction,
        tokens,
      );
    } catch (error) {
      if (error instanceof OAuthTokenExchangeError) {
        await this.completionRepository
          .fail(context, transaction.transactionId, error.code)
          .catch(() => undefined);
      }
      throw error;
    }
  }

  async refreshAuthorization(installationId: unknown, force = false) {
    const context = await this.resolveContext();
    const parsedInstallationId = parseOAuthInstallationId(installationId);
    return this.refreshRepository.refresh(context, parsedInstallationId, {
      allowLocalhost: allowLocalConnectorEgress(),
      force,
    });
  }

  private async discoverForContext(
    context: ActorContext,
    installationId: ReturnType<typeof parseOAuthInstallationId>,
  ) {
    const installation = await this.connectorRepository.readInstallation(
      context,
      installationId,
    );
    if (installation.authType !== 'oauth') {
      throw new OAuthDiscoveryError(
        'CONNECTOR_OAUTH_NOT_SUPPORTED',
        'The connector does not use OAuth authorization.',
      );
    }
    return this.discoverMetadata(installation.endpointUrl, {
      allowLocalhost: allowLocalConnectorEgress(),
    });
  }
}

export const connectorOAuthService = new ConnectorOAuthService();

function allowLocalConnectorEgress(): boolean {
  return process.env.NODE_ENV === 'development'
    && process.env.ALLOW_LOCAL_MCP === 'true';
}
