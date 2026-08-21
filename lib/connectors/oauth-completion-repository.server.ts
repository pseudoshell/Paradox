import 'server-only';

import { z } from 'zod';
import type { ActorContext } from '@/lib/auth/context';
import { createProductId, type ProductId } from '@/lib/cloud/ids';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/database.types';
import {
  sealOAuthCredential,
  toOAuthRpcEnvelope,
} from './oauth-credential-envelope.server.ts';
import type { OAuthTokenSet } from './oauth-token-exchange.server.ts';
import {
  hashOAuthState,
  type ConsumedOAuthTransaction,
} from './oauth-transaction.ts';

const completionSchema = z.object({
  completed_at: z.string().datetime({ offset: true }),
  installation_id: z.string().uuid(),
  replayed: z.boolean(),
  status: z.literal('active'),
});

export interface OAuthCompletionReceipt {
  completedAt: string;
  installationId: ProductId;
  replayed: boolean;
  status: 'active';
}

export class OAuthCompletionError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = 'OAuthCompletionError';
    this.code = code;
    this.retryable = retryable;
  }
}

export class ConnectorOAuthCompletionRepository {
  async complete(
    context: ActorContext,
    transaction: ConsumedOAuthTransaction,
    tokens: OAuthTokenSet,
  ): Promise<OAuthCompletionReceipt> {
    const accessCredential = sealCredential(
      context.workspaceId,
      tokens.accessToken,
      'oauth-access-token',
    );
    const refreshCredential = tokens.refreshToken
      ? sealCredential(
        context.workspaceId,
        tokens.refreshToken,
        'oauth-refresh-token',
      )
      : null;
    const clientSecretBundle = transaction.clientSecret
      || transaction.registrationAccessToken
      ? JSON.stringify({
        clientSecret: transaction.clientSecret,
        registrationAccessToken: transaction.registrationAccessToken,
        version: 1,
      })
      : null;
    const clientCredential = clientSecretBundle
      ? sealCredential(
        context.workspaceId,
        clientSecretBundle,
        'oauth-client-registration',
      )
      : null;

    const data = await this.singleRpc('connector_oauth_complete', {
      proposed_access_audit_event_id: createProductId(),
      proposed_access_credential_id: accessCredential.id,
      proposed_client_audit_event_id: clientCredential ? createProductId() : null,
      proposed_client_credential_id: clientCredential?.id ?? null,
      proposed_refresh_audit_event_id: refreshCredential ? createProductId() : null,
      proposed_refresh_credential_id: refreshCredential?.id ?? null,
      target_access_envelope: toOAuthRpcEnvelope(accessCredential.envelope),
      target_access_token_expires_at: tokens.accessTokenExpiresAt,
      target_actor_id: context.actorId,
      target_client_envelope: clientCredential
        ? toOAuthRpcEnvelope(clientCredential.envelope)
        : null,
      target_granted_scopes: tokens.grantedScopes,
      target_refresh_envelope: refreshCredential
        ? toOAuthRpcEnvelope(refreshCredential.envelope)
        : null,
      target_session_id: context.sessionId,
      target_transaction_id: transaction.transactionId,
      target_workspace_id: context.workspaceId,
    });
    return parseCompletion(data);
  }

  async fail(
    context: ActorContext,
    transactionId: ProductId,
    failureCode: string,
  ): Promise<void> {
    const { error } = await createSupabaseAdminClient().rpc('connector_oauth_fail', {
      target_actor_id: context.actorId,
      target_failure_code: normalizeFailureCode(failureCode),
      target_session_id: context.sessionId,
      target_transaction_id: transactionId,
      target_workspace_id: context.workspaceId,
    });
    if (error) throw mapCompletionError(error);
  }

  async result(
    context: ActorContext,
    state: string,
  ): Promise<OAuthCompletionReceipt> {
    const data = await this.singleRpc('connector_oauth_completion_result', {
      target_actor_id: context.actorId,
      target_session_id: context.sessionId,
      target_state_hash: hashOAuthState(state),
      target_workspace_id: context.workspaceId,
    });
    return parseCompletion(data);
  }

  private async singleRpc<
    Name extends 'connector_oauth_complete' | 'connector_oauth_completion_result',
  >(
    name: Name,
    args: Database['public']['Functions'][Name]['Args'],
  ): Promise<unknown> {
    const { data, error } = await createSupabaseAdminClient().rpc(name, args).single();
    if (error || !data) throw mapCompletionError(error);
    return data;
  }
}

export const connectorOAuthCompletionRepository =
  new ConnectorOAuthCompletionRepository();

function sealCredential(
  workspaceId: ProductId,
  secret: string,
  purpose: 'oauth-access-token' | 'oauth-client-registration' | 'oauth-refresh-token',
) {
  const id = createProductId();
  return {
    envelope: sealOAuthCredential(workspaceId, id, secret, purpose),
    id,
  };
}

function parseCompletion(value: unknown): OAuthCompletionReceipt {
  try {
    const row = completionSchema.parse(value);
    return {
      completedAt: row.completed_at,
      installationId: row.installation_id as ProductId,
      replayed: row.replayed,
      status: row.status,
    };
  } catch {
    throw unavailableError();
  }
}

function mapCompletionError(error: { code?: string } | null) {
  if (error?.code === '42501') {
    return new OAuthCompletionError(
      'OAUTH_COMPLETION_FORBIDDEN',
      'OAuth completion is not permitted.',
    );
  }
  if (error?.code === 'P0002') {
    return new OAuthCompletionError(
      'OAUTH_COMPLETION_UNAVAILABLE',
      'The OAuth completion is unavailable.',
    );
  }
  if (error?.code === 'P0006') {
    return new OAuthCompletionError(
      'OAUTH_COMPLETION_FAILED',
      'The OAuth authorization failed.',
    );
  }
  return unavailableError();
}

function unavailableError() {
  return new OAuthCompletionError(
    'OAUTH_COMPLETION_PERSISTENCE_UNAVAILABLE',
    'OAuth completion is temporarily unavailable.',
    true,
  );
}

function normalizeFailureCode(value: string): string {
  const normalized = value.toUpperCase().replace(/[^A-Z0-9_]+/g, '_');
  return normalized.slice(0, 80) || 'OAUTH_TOKEN_EXCHANGE_FAILED';
}
