import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import {
  CredentialVaultError,
  credentialVaultRepository,
  type CredentialVaultRepository,
} from '@/lib/credentials/repository.server';
import type { CloudConnectorRepository } from './repository';
import { cloudConnectorRepository } from './repository.server';
import {
  connectorOAuthRefreshRepository,
  type ConnectorOAuthRefreshRepository,
} from './oauth-refresh-repository.server';
import {
  McpExecutionError,
  type McpConnectionResolver,
  type ResolvedMcpConnection,
} from './mcp-execution';

export class ConnectorMcpConnectionService implements McpConnectionResolver {
  private readonly connectorRepository: CloudConnectorRepository;
  private readonly refreshRepository: ConnectorOAuthRefreshRepository;
  private readonly vault: CredentialVaultRepository;

  constructor(
    connectorRepository: CloudConnectorRepository = cloudConnectorRepository,
    refreshRepository: ConnectorOAuthRefreshRepository =
      connectorOAuthRefreshRepository,
    vault: CredentialVaultRepository = credentialVaultRepository,
  ) {
    this.connectorRepository = connectorRepository;
    this.refreshRepository = refreshRepository;
    this.vault = vault;
  }

  async resolve(
    context: ActorContext,
    installationId: ProductId,
  ): Promise<ResolvedMcpConnection> {
    const initial = await this.connectorRepository.readInstallation(
      context,
      installationId,
    );
    const allowLocalhost = allowLocalConnectorEgress();
    if (initial.authType === 'none') {
      if (!['pending', 'active', 'degraded'].includes(initial.status)) {
        throw unavailable();
      }
      return {
        accessToken: null,
        allowLocalhost,
        endpointUrl: initial.endpointUrl,
        installationId,
      };
    }
    if (initial.authType === 'api-key') {
      if (
        !['pending', 'active', 'degraded'].includes(initial.status)
        || !initial.credentialId
      ) {
        throw unavailable();
      }
      try {
        const accessToken = await this.vault.resolveForProvider(
          context,
          initial.credentialId,
          'connector-api-key',
          initial.catalogId,
        );
        return {
          accessToken,
          allowLocalhost,
          endpointUrl: initial.endpointUrl,
          installationId,
        };
      } catch (error) {
        throw mapConnectionError(error);
      }
    }
    if (
      initial.authType !== 'oauth'
      || !['active', 'degraded'].includes(initial.status)
    ) {
      throw unavailable();
    }
    try {
      await this.refreshRepository.refresh(context, installationId, {
        allowLocalhost,
      });
    } catch (error) {
      throw mapConnectionError(error);
    }
    const current = await this.readExecutable(context, installationId);
    if (current.endpointUrl !== initial.endpointUrl || !current.credentialId) {
      throw reauthorizationRequired();
    }
    try {
      const accessToken = await this.vault.resolveForProvider(
        context,
        current.credentialId,
        'oauth-access-token',
        'connector-oauth',
      );
      return {
        accessToken,
        allowLocalhost,
        endpointUrl: current.endpointUrl,
        installationId,
      };
    } catch (error) {
      throw mapConnectionError(error);
    }
  }

  private async readExecutable(
    context: ActorContext,
    installationId: ProductId,
  ) {
    const installation = await this.connectorRepository.readInstallation(
      context,
      installationId,
    );
    if (
      installation.authType !== 'oauth'
      || !['active', 'degraded'].includes(installation.status)
    ) {
      throw unavailable();
    }
    return installation;
  }
}

export const connectorMcpConnectionService = new ConnectorMcpConnectionService();

function unavailable(): McpExecutionError {
  return new McpExecutionError(
    'MCP_INSTALLATION_UNAVAILABLE',
    'The connector is not available for execution.',
  );
}

function mapConnectionError(error: unknown): McpExecutionError {
  if (error instanceof McpExecutionError) return error;
  if (error instanceof CredentialVaultError) return reauthorizationRequired();
  const candidate = error as { code?: unknown; retryable?: unknown } | null;
  const code = typeof candidate?.code === 'string' ? candidate.code : '';
  if (code === 'OAUTH_REAUTHORIZATION_REQUIRED') return reauthorizationRequired();
  if (code === 'OAUTH_REFRESH_IN_PROGRESS') {
    return new McpExecutionError(
      code,
      'Connector authorization is currently refreshing.',
      true,
    );
  }
  return new McpExecutionError(
    'MCP_CONNECTION_UNAVAILABLE',
    'The connector connection is temporarily unavailable.',
    candidate?.retryable === true,
  );
}

function reauthorizationRequired(): McpExecutionError {
  return new McpExecutionError(
    'OAUTH_REAUTHORIZATION_REQUIRED',
    'Connector authorization must be renewed.',
  );
}

function allowLocalConnectorEgress(): boolean {
  return process.env.NODE_ENV === 'development'
    && process.env.ALLOW_LOCAL_MCP === 'true';
}
