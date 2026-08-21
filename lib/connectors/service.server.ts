import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import { computeCanonicalSha256 } from '@/lib/cloud/canonical-hash';
import { createProductId } from '@/lib/cloud/ids';
import {
  createCredentialHint,
  encryptCredential,
} from '@/lib/credentials/crypto';
import { getCredentialKeyring } from '@/lib/credentials/keyring.server';
import { resolveMcpEgressTarget } from './egress-policy';
import {
  inspectConnectorAuth,
} from './auth-detection.server';
import type { ConnectorAuthInspection } from './auth-detection';
import { connectorMcpConnectionService } from './mcp-connection.server';
import { pingMcpServer } from './mcp-execution.server';
import {
  ConnectorRepositoryError,
  type CloudConnectorRepository,
} from './repository';
import { cloudConnectorRepository } from './repository.server';
import {
  parseConnectorInstallationId,
  parseInstallConnectorRequest,
  parseInspectConnectorAuthRequest,
  parseListConnectorCatalogQuery,
  parseListConnectorInstallationsQuery,
  parseRegisterCustomConnectorRequest,
} from './validation';

type ActorContextResolver = () => Promise<ActorContext>;

export class CloudConnectorService {
  constructor(
    private readonly repository: CloudConnectorRepository =
      cloudConnectorRepository,
    private readonly resolveContext: ActorContextResolver =
      requireServerActorContext,
  ) {}

  async install(input: unknown) {
    const request = parseInstallConnectorRequest(input);
    const context = await this.resolveContext();
    return this.repository.install(context, {
      ...request,
      installationId: createProductId(),
      requestHash: await computeCanonicalSha256(request),
    });
  }

  async registerCustom(input: unknown) {
    const request = parseRegisterCustomConnectorRequest(input);
    const context = await this.resolveContext();
    const resolved = await resolveMcpEgressTarget(request.endpointUrl, {
      allowLocalhost: allowLocalConnectorEgress(),
    });
    const installationId = createProductId();
    const catalogId = `custom_${installationId.replaceAll('-', '')}`;
    const credentialId = request.authType === 'api-key' ? createProductId() : null;
    const credential = credentialId && request.apiKey
      ? {
          ...encryptCredential(request.apiKey, {
            credentialId,
            purpose: 'connector-api-key',
            workspaceId: context.workspaceId,
          }, getCredentialKeyring()),
          hint: createCredentialHint(request.apiKey),
        }
      : null;
    const canonicalRequest = {
      ...request,
      apiKey: request.apiKey
        ? await computeCanonicalSha256(request.apiKey)
        : undefined,
      endpointUrl: resolved.url.href,
    };
    return this.repository.registerCustom(context, {
      auditEventId: credentialId ? createProductId() : null,
      authType: request.authType,
      catalogId,
      credential,
      credentialId,
      description: request.description,
      displayName: request.displayName,
      endpointUrl: resolved.url.href,
      idempotencyKey: request.idempotencyKey,
      installationId,
      requestHash: await computeCanonicalSha256(canonicalRequest),
      scopes: request.scopes,
    });
  }

  async inspectAuth(input: unknown): Promise<ConnectorAuthInspection> {
    const request = parseInspectConnectorAuthRequest(input);
    await this.resolveContext();
    return inspectConnectorAuth(request.endpointUrl, {
      allowLocalhost: allowLocalConnectorEgress(),
    });
  }

  async disconnect(installationId: unknown) {
    const parsedId = parseConnectorInstallationId(installationId);
    const context = await this.resolveContext();
    return this.repository.disconnect(
      context,
      parsedId,
      Array.from({ length: 4 }, () => createProductId()),
    );
  }

  async checkHealth(installationId: unknown) {
    const parsedId = parseConnectorInstallationId(installationId);
    const context = await this.resolveContext();
    const initial = await this.repository.readInstallation(context, parsedId);
    if (!['active', 'degraded'].includes(initial.status)) {
      throw new ConnectorRepositoryError(
        'CONNECTOR_INVALID_STATE',
        'The connector is not ready for a health check.',
        false,
      );
    }

    const checkedAt = new Date().toISOString();
    let healthy = false;
    try {
      const connection = await connectorMcpConnectionService.resolve(context, parsedId);
      await pingMcpServer(connection);
      healthy = true;
    } catch {
      healthy = false;
    }

    const latest = await this.repository.readInstallation(context, parsedId);
    if (!['active', 'degraded'].includes(latest.status)) {
      return { checkedAt, healthy: false, installation: latest };
    }
    const installation = await this.repository.recordHealth(
      context,
      parsedId,
      latest.revision,
      healthy,
      checkedAt,
    );
    return { checkedAt, healthy, installation };
  }

  async readInstallation(installationId: unknown) {
    const parsedId = parseConnectorInstallationId(installationId);
    const context = await this.resolveContext();
    return this.repository.readInstallation(context, parsedId);
  }

  async listCatalog(query: unknown) {
    const parsedQuery = parseListConnectorCatalogQuery(query);
    const context = await this.resolveContext();
    return this.repository.listCatalog(context, parsedQuery);
  }

  async listInstallations(query: unknown) {
    const parsedQuery = parseListConnectorInstallationsQuery(query);
    const context = await this.resolveContext();
    return this.repository.listInstallations(context, parsedQuery);
  }
}

export const cloudConnectorService = new CloudConnectorService();

function allowLocalConnectorEgress(): boolean {
  return process.env.NODE_ENV === 'development'
    && process.env.ALLOW_LOCAL_MCP === 'true';
}
