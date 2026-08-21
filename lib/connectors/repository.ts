import type { ActorContext } from '../auth/context.ts';
import type { ProductId } from '../cloud/ids.ts';
import type {
  ConnectorCatalogPage,
  ConnectorInstallationPage,
  ConnectorInstallationRecord,
  InstallConnectorCommand,
  ListConnectorCatalogQuery,
  ListConnectorInstallationsQuery,
  RegisterCustomConnectorCommand,
} from './types.ts';

export interface CloudConnectorRepository {
  disconnect(
    context: ActorContext,
    installationId: ProductId,
    credentialAuditIds: ProductId[],
  ): Promise<ConnectorInstallationRecord>;
  install(
    context: ActorContext,
    command: InstallConnectorCommand,
  ): Promise<ConnectorInstallationRecord>;
  listCatalog(
    context: ActorContext,
    query: ListConnectorCatalogQuery,
  ): Promise<ConnectorCatalogPage>;
  listInstallations(
    context: ActorContext,
    query: ListConnectorInstallationsQuery,
  ): Promise<ConnectorInstallationPage>;
  recordHealth(
    context: ActorContext,
    installationId: ProductId,
    expectedRevision: number,
    healthy: boolean,
    checkedAt: string,
  ): Promise<ConnectorInstallationRecord>;
  registerCustom(
    context: ActorContext,
    command: RegisterCustomConnectorCommand,
  ): Promise<ConnectorInstallationRecord>;
  readInstallation(
    context: ActorContext,
    installationId: ProductId,
  ): Promise<ConnectorInstallationRecord>;
}

export type ConnectorRepositoryErrorCode =
  | 'CONNECTOR_CONFLICT'
  | 'CONNECTOR_FORBIDDEN'
  | 'CONNECTOR_INVALID_STATE'
  | 'CONNECTOR_NOT_FOUND'
  | 'CONNECTOR_PERSISTENCE_UNAVAILABLE';

export class ConnectorRepositoryError extends Error {
  readonly code: ConnectorRepositoryErrorCode;
  readonly retryable: boolean;

  constructor(
    code: ConnectorRepositoryErrorCode,
    message: string,
    retryable: boolean,
  ) {
    super(message);
    this.name = 'ConnectorRepositoryError';
    this.code = code;
    this.retryable = retryable;
  }
}
