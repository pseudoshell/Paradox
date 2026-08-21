import 'server-only';

import { z } from 'zod';
import type { ActorContext } from '@/lib/auth/context';
import { createProductId, type ProductId } from '@/lib/cloud/ids';
import {
  CredentialVaultError,
  credentialVaultRepository,
  type CredentialVaultRepository,
} from '@/lib/credentials/repository.server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/database.types';
import {
  sealOAuthCredential,
  toOAuthRpcEnvelope,
} from './oauth-credential-envelope.server.ts';
import { auditOAuthRefreshFailed } from './audit.server.ts';
import {
  OAuthTokenExchangeError,
  refreshOAuthAccessToken,
  type OAuthRefreshGrant,
  type OAuthTokenExchangeOptions,
  type OAuthTokenSet,
} from './oauth-token-exchange.server.ts';


const claimSchema = z.object({
  access_credential_id: z.string().uuid(),
  access_token_expires_at: z.string().datetime({ offset: true }).nullable(),
  binding_revision: z.number().int().positive(),
  client_credential_id: z.string().uuid().nullable(),
  client_id: z.string().min(1).max(1024),
  disposition: z.enum(['busy', 'claimed', 'ready', 'reauth_required']),
  granted_scopes: z.array(z.string().min(1).max(160)).max(64),
  installation_id: z.string().uuid(),
  lease_token: z.string().uuid().nullable(),
  refresh_credential_id: z.string().uuid().nullable(),
  resource: z.string().url().max(2048),
  token_endpoint: z.string().url().max(2048),
  token_endpoint_auth_method: z.enum([
    'none',
    'client_secret_basic',
    'client_secret_post',
  ]),
});
const completionSchema = z.object({
  binding_revision: z.number().int().positive(),
  installation_id: z.string().uuid(),
  refreshed_at: z.string().datetime({ offset: true }),
});
const clientBundleSchema = z.object({
  clientSecret: z.string().min(1).max(8192).nullable(),
  registrationAccessToken: z.string().min(1).max(32768).nullable(),
  version: z.literal(1),
}).strict();

export interface OAuthRefreshReceipt {
  installationId: ProductId;
  refreshed: boolean;
  refreshedAt: string | null;
}

export class OAuthRefreshError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = 'OAuthRefreshError';
    this.code = code;
    this.retryable = retryable;
  }
}

type TokenRefresher = (
  grant: OAuthRefreshGrant,
  options: OAuthTokenExchangeOptions,
) => Promise<OAuthTokenSet>;

export class ConnectorOAuthRefreshRepository {
  constructor(
    private readonly vault: CredentialVaultRepository = credentialVaultRepository,
    private readonly refreshToken: TokenRefresher = refreshOAuthAccessToken,
  ) {}

  async refresh(
    context: ActorContext,
    installationId: ProductId,
    options: { allowLocalhost: boolean; force?: boolean },
  ): Promise<OAuthRefreshReceipt> {
    const claim = await this.claim(
      context,
      installationId,
      options.force === true,
    );
    if (claim.disposition === 'ready') {
      return { installationId, refreshed: false, refreshedAt: null };
    }
    if (claim.disposition === 'busy') {
      throw new OAuthRefreshError(
        'OAUTH_REFRESH_IN_PROGRESS',
        'Connector authorization is currently refreshing.',
        true,
      );
    }
    if (claim.disposition === 'reauth_required') {
      throw new OAuthRefreshError(
        'OAUTH_REAUTHORIZATION_REQUIRED',
        'Connector authorization must be renewed.',
      );
    }
    if (!claim.lease_token || !claim.refresh_credential_id) {
      throw unavailableError();
    }

    let tokens: OAuthTokenSet;
    try {
      const refreshToken = await this.vault.resolveForProvider(
        context,
        claim.refresh_credential_id as ProductId,
        'oauth-refresh-token',
        'connector-oauth',
      );
      const clientSecret = await this.resolveClientSecret(context, claim);
      tokens = await this.refreshToken(
        {
          clientId: claim.client_id,
          clientSecret,
          grantedScopes: claim.granted_scopes,
          refreshToken,
          resource: claim.resource,
          tokenEndpoint: claim.token_endpoint,
          tokenEndpointAuthMethod: claim.token_endpoint_auth_method,
        },
        { allowLocalhost: options.allowLocalhost },
      );
    } catch (error) {
      const failure = classifyRefreshFailure(error);
      await auditOAuthRefreshFailed(
        context,
        installationId,
        error,
        failure.code,
      ).catch(() => undefined);
      await this.fail(context, claim, failure.code, failure.requiresReauth)
        .catch(() => undefined);
      throw failure.error;
    }


    return this.complete(context, claim, tokens);
  }

  private async claim(
    context: ActorContext,
    installationId: ProductId,
    force: boolean,
  ) {
    const data = await this.singleRpc('connector_oauth_refresh_claim', {
      proposed_lease_token: createProductId(),
      target_actor_id: context.actorId,
      target_force: force,
      target_installation_id: installationId,
      target_session_id: context.sessionId,
      target_workspace_id: context.workspaceId,
    });
    try {
      return claimSchema.parse(data);
    } catch {
      throw unavailableError();
    }
  }

  private async complete(
    context: ActorContext,
    claim: z.infer<typeof claimSchema>,
    tokens: OAuthTokenSet,
  ): Promise<OAuthRefreshReceipt> {
    if (!claim.lease_token) throw unavailableError();
    const accessCredentialId = createProductId();
    const accessEnvelope = sealOAuthCredential(
      context.workspaceId,
      accessCredentialId,
      tokens.accessToken,
      'oauth-access-token',
    );
    const refreshCredentialId = tokens.refreshToken ? createProductId() : null;
    const refreshEnvelope = tokens.refreshToken && refreshCredentialId
      ? sealOAuthCredential(
        context.workspaceId,
        refreshCredentialId,
        tokens.refreshToken,
        'oauth-refresh-token',
      )
      : null;
    const data = await this.singleRpc('connector_oauth_refresh_complete', {
      proposed_access_create_audit_id: createProductId(),
      proposed_access_credential_id: accessCredentialId,
      proposed_access_revoke_audit_id: createProductId(),
      proposed_refresh_create_audit_id: refreshEnvelope ? createProductId() : null,
      proposed_refresh_credential_id: refreshCredentialId,
      proposed_refresh_revoke_audit_id: refreshEnvelope ? createProductId() : null,
      target_access_envelope: toOAuthRpcEnvelope(accessEnvelope),
      target_access_token_expires_at: tokens.accessTokenExpiresAt,
      target_actor_id: context.actorId,
      target_binding_revision: claim.binding_revision,
      target_granted_scopes: tokens.grantedScopes,
      target_installation_id: claim.installation_id,
      target_lease_token: claim.lease_token,
      target_refresh_envelope: refreshEnvelope
        ? toOAuthRpcEnvelope(refreshEnvelope)
        : null,
      target_session_id: context.sessionId,
      target_workspace_id: context.workspaceId,
    });
    try {
      const receipt = completionSchema.parse(data);
      return {
        installationId: receipt.installation_id as ProductId,
        refreshed: true,
        refreshedAt: receipt.refreshed_at,
      };
    } catch {
      throw unavailableError();
    }
  }

  private async fail(
    context: ActorContext,
    claim: z.infer<typeof claimSchema>,
    failureCode: string,
    requiresReauthorization: boolean,
  ) {
    if (!claim.lease_token) return;
    const { error } = await createSupabaseAdminClient().rpc(
      'connector_oauth_refresh_fail',
      {
        proposed_refresh_revoke_audit_id: requiresReauthorization
          ? createProductId()
          : null,
        target_actor_id: context.actorId,
        target_binding_revision: claim.binding_revision,
        target_failure_code: normalizeFailureCode(failureCode),
        target_installation_id: claim.installation_id,
        target_lease_token: claim.lease_token,
        target_requires_reauthorization: requiresReauthorization,
        target_session_id: context.sessionId,
        target_workspace_id: context.workspaceId,
      },
    );
    if (error) throw mapPersistenceError(error);
  }

  private async resolveClientSecret(
    context: ActorContext,
    claim: z.infer<typeof claimSchema>,
  ): Promise<string | null> {
    if (claim.token_endpoint_auth_method === 'none') return null;
    if (!claim.client_credential_id) {
      throw new CredentialVaultError();
    }
    const serialized = await this.vault.resolveForProvider(
      context,
      claim.client_credential_id as ProductId,
      'oauth-client-registration',
      'connector-oauth',
    );
    try {
      const bundle = clientBundleSchema.parse(JSON.parse(serialized));
      if (!bundle.clientSecret) throw new Error();
      return bundle.clientSecret;
    } catch {
      throw new CredentialVaultError();
    }
  }

  private async singleRpc<
    Name extends 'connector_oauth_refresh_claim' | 'connector_oauth_refresh_complete',
  >(
    name: Name,
    args: Database['public']['Functions'][Name]['Args'],
  ): Promise<unknown> {
    const { data, error } = await createSupabaseAdminClient().rpc(name, args).single();
    if (error || !data) throw mapPersistenceError(error);
    return data;
  }
}

export const connectorOAuthRefreshRepository =
  new ConnectorOAuthRefreshRepository();

function classifyRefreshFailure(error: unknown) {
  const code = error instanceof OAuthTokenExchangeError
    ? error.code
    : error instanceof CredentialVaultError
      ? 'OAUTH_REFRESH_CREDENTIAL_UNAVAILABLE'
      : 'OAUTH_REFRESH_UNAVAILABLE';
  const requiresReauth = [
    'OAUTH_CLIENT_SECRET_UNAVAILABLE',
    'OAUTH_PROVIDER_INVALID_CLIENT',
    'OAUTH_PROVIDER_INVALID_GRANT',
    'OAUTH_PROVIDER_UNAUTHORIZED_CLIENT',
    'OAUTH_REFRESH_CREDENTIAL_UNAVAILABLE',
  ].includes(code);
  return {
    code,
    error: requiresReauth
      ? new OAuthRefreshError(
        'OAUTH_REAUTHORIZATION_REQUIRED',
        'Connector authorization must be renewed.',
      )
      : error instanceof OAuthTokenExchangeError
        ? error
        : new OAuthRefreshError(
          'OAUTH_REFRESH_UNAVAILABLE',
          'Connector authorization refresh is temporarily unavailable.',
          true,
        ),
    requiresReauth,
  };
}

function mapPersistenceError(error: { code?: string } | null) {
  if (error?.code === '42501') {
    return new OAuthRefreshError(
      'OAUTH_REFRESH_FORBIDDEN',
      'OAuth refresh is not permitted.',
    );
  }
  if (error?.code === 'P0006') {
    return new OAuthRefreshError(
      'OAUTH_REAUTHORIZATION_REQUIRED',
      'Connector authorization must be renewed.',
    );
  }
  return unavailableError();
}

function unavailableError() {
  return new OAuthRefreshError(
    'OAUTH_REFRESH_PERSISTENCE_UNAVAILABLE',
    'OAuth refresh is temporarily unavailable.',
    true,
  );
}

function normalizeFailureCode(value: string) {
  const normalized = value.toUpperCase().replace(/[^A-Z0-9_]+/g, '_');
  return normalized.slice(0, 80) || 'OAUTH_REFRESH_FAILED';
}
