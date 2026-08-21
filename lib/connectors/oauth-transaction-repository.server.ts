import 'server-only';

import { z } from 'zod';
import type { ActorContext } from '@/lib/auth/context';
import { createProductId, type ProductId } from '@/lib/cloud/ids';
import {
  decryptCredential,
  encryptCredential,
  type EncryptedCredentialEnvelope,
} from '@/lib/credentials/crypto';
import { getCredentialKeyring } from '@/lib/credentials/keyring.server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/database.types';
import { generatePkcePair } from './pkce';
import {
  type BeginOAuthTransactionInput,
  type ConsumedOAuthTransaction,
  type OAuthAuthorizationStart,
  OAuthTransactionError,
  createOpaqueOAuthState,
  hashOAuthState,
} from './oauth-transaction';

const TRANSACTION_TTL_MS = 10 * 60 * 1000;
const createdRowSchema = z.object({
  expires_at: z.string().datetime({ offset: true }),
  id: z.string().uuid(),
  installation_id: z.string().uuid(),
  redirect_uri: z.string(),
});
const consumedRowSchema = z.object({
  algorithm: z.literal('A256GCM'),
  authorization_endpoint: z.string().url(),
  authorization_server: z.string().url(),
  client_id: z.string().min(1).max(1024),
  ciphertext: z.string().min(1),
  data_nonce: z.string().min(1),
  data_tag: z.string().min(1),
  envelope_version: z.literal(1),
  id: z.string().uuid(),
  installation_id: z.string().uuid(),
  key_version: z.string().min(1).max(32),
  registration_client_uri: z.string().url().nullable(),
  redirect_uri: z.string(),
  resource: z.string().url(),
  scopes: z.array(z.string().min(1).max(160)).max(64),
  token_endpoint: z.string().url(),
  token_endpoint_auth_method: z.enum([
    'none', 'client_secret_basic', 'client_secret_post',
  ]),
  wrapped_key: z.string().min(1),
  wrapping_nonce: z.string().min(1),
  wrapping_tag: z.string().min(1),
});
const secretBundleSchema = z.object({
  clientSecret: z.string().min(1).max(8192).nullable(),
  codeVerifier: z.string().min(43).max(128),
  registrationAccessToken: z.string().min(1).max(32768).nullable(),
  version: z.literal(1),
});

export class ConnectorOAuthTransactionRepository {
  async begin(
    context: ActorContext,
    input: BeginOAuthTransactionInput,
  ): Promise<OAuthAuthorizationStart> {
    const transactionId = createProductId();
    const state = createOpaqueOAuthState();
    const pkce = generatePkcePair();
    const envelope = encryptCredential(
      JSON.stringify({
        clientSecret: input.clientSecret,
        codeVerifier: pkce.codeVerifier,
        registrationAccessToken: input.registrationAccessToken,
        version: 1,
      }),
      oauthBinding(context.workspaceId, transactionId),
      getCredentialKeyring(),
    );
    const expiresAt = new Date(Date.now() + TRANSACTION_TTL_MS).toISOString();
    const data = await this.singleRpc('connector_oauth_transaction_create', {
      proposed_transaction_id: transactionId,
      target_actor_id: context.actorId,
      target_algorithm: envelope.algorithm,
      target_authorization_endpoint: input.authorizationEndpoint,
      target_authorization_server: input.authorizationServer,
      target_client_id: input.clientId,
      target_ciphertext: envelope.ciphertext,
      target_data_nonce: envelope.dataNonce,
      target_data_tag: envelope.dataTag,
      target_envelope_version: envelope.version,
      target_expires_at: expiresAt,
      target_installation_id: input.installationId,
      target_key_version: envelope.keyVersion,
      target_registration_client_uri: input.registrationClientUri,
      target_redirect_uri: input.redirectUri,
      target_resource: input.resource,
      target_scopes: input.scopes,
      target_session_id: context.sessionId,
      target_state_hash: hashOAuthState(state),
      target_token_endpoint: input.tokenEndpoint,
      target_token_endpoint_auth_method: input.tokenEndpointAuthMethod,
      target_workspace_id: context.workspaceId,
      target_wrapped_key: envelope.wrappedKey,
      target_wrapping_nonce: envelope.wrappingNonce,
      target_wrapping_tag: envelope.wrappingTag,
    });
    const row = parseCreatedRow(data);
    return {
      codeChallenge: pkce.codeChallenge,
      codeChallengeMethod: pkce.codeChallengeMethod,
      expiresAt: row.expires_at,
      installationId: row.installation_id as ProductId,
      redirectUri: row.redirect_uri,
      state,
      transactionId: row.id as ProductId,
    };
  }

  async consume(
    context: ActorContext,
    state: string,
  ): Promise<ConsumedOAuthTransaction> {
    const data = await this.singleRpc('connector_oauth_transaction_consume', {
      target_actor_id: context.actorId,
      target_session_id: context.sessionId,
      target_state_hash: hashOAuthState(state),
      target_workspace_id: context.workspaceId,
    });
    const row = parseConsumedRow(data);
    const transactionId = row.id as ProductId;
    const secrets = parseSecretBundle(decryptCredential(
      toEnvelope(row),
      oauthBinding(context.workspaceId, transactionId),
      getCredentialKeyring(),
    ));
    return {
      authorizationEndpoint: row.authorization_endpoint,
      authorizationServer: row.authorization_server,
      clientId: row.client_id,
      clientSecret: secrets.clientSecret,
      codeVerifier: secrets.codeVerifier,
      installationId: row.installation_id as ProductId,
      registrationAccessToken: secrets.registrationAccessToken,
      registrationClientUri: row.registration_client_uri,
      redirectUri: row.redirect_uri,
      resource: row.resource,
      scopes: row.scopes,
      tokenEndpoint: row.token_endpoint,
      tokenEndpointAuthMethod: row.token_endpoint_auth_method,
      transactionId,
    };
  }

  private async singleRpc<
    Name extends 'connector_oauth_transaction_consume' | 'connector_oauth_transaction_create',
  >(
    name: Name,
    args: Database['public']['Functions'][Name]['Args'],
  ): Promise<unknown> {
    const { data, error } = await createSupabaseAdminClient().rpc(name, args).single();
    if (error || !data) {
      if (error?.code === '42501') {
        throw new OAuthTransactionError(
          'OAUTH_TRANSACTION_FORBIDDEN',
          'OAuth authorization is not permitted.',
        );
      }
      if (error?.code === 'P0002') {
        throw new OAuthTransactionError(
          'OAUTH_TRANSACTION_UNAVAILABLE',
          'The OAuth authorization transaction is unavailable.',
        );
      }
      throw new OAuthTransactionError(
        'OAUTH_TRANSACTION_PERSISTENCE_UNAVAILABLE',
        'OAuth authorization is temporarily unavailable.',
        true,
      );
    }
    return data;
  }
}

export const connectorOAuthTransactionRepository =
  new ConnectorOAuthTransactionRepository();

function oauthBinding(workspaceId: ProductId, transactionId: ProductId) {
  return {
    credentialId: transactionId,
    purpose: 'oauth-authorization-transaction' as const,
    workspaceId,
  };
}

function parseSecretBundle(value: string) {
  try {
    return secretBundleSchema.parse(JSON.parse(value) as unknown);
  } catch {
    throw new OAuthTransactionError(
      'OAUTH_TRANSACTION_PERSISTENCE_UNAVAILABLE',
      'OAuth authorization is temporarily unavailable.',
      true,
    );
  }
}

function parseCreatedRow(value: unknown) {
  try {
    return createdRowSchema.parse(value);
  } catch {
    throw new OAuthTransactionError(
      'OAUTH_TRANSACTION_PERSISTENCE_UNAVAILABLE',
      'OAuth authorization is temporarily unavailable.',
      true,
    );
  }
}

function parseConsumedRow(value: unknown) {
  try {
    return consumedRowSchema.parse(value);
  } catch {
    throw new OAuthTransactionError(
      'OAUTH_TRANSACTION_PERSISTENCE_UNAVAILABLE',
      'OAuth authorization is temporarily unavailable.',
      true,
    );
  }
}

function toEnvelope(row: z.infer<typeof consumedRowSchema>): EncryptedCredentialEnvelope {
  return {
    algorithm: row.algorithm,
    ciphertext: row.ciphertext,
    dataNonce: row.data_nonce,
    dataTag: row.data_tag,
    keyVersion: row.key_version,
    version: row.envelope_version,
    wrappedKey: row.wrapped_key,
    wrappingNonce: row.wrapping_nonce,
    wrappingTag: row.wrapping_tag,
  };
}
