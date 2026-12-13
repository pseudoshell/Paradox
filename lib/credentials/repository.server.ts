import 'server-only';

import { z } from 'zod';
import type { ActorContext } from '@/lib/auth/context';
import { createProductId, type ProductId } from '@/lib/cloud/ids';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/database.types';
import {
  CREDENTIAL_PURPOSES,
  createCredentialHint,
  decryptCredential,
  encryptCredential,
  type CredentialPurpose,
  type EncryptedCredentialEnvelope,
} from './crypto';
import { getCredentialKeyring } from './keyring.server';

const providerSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9._-]*$/i)
  .transform((provider) => provider.toLowerCase());
const labelSchema = z.string().trim().min(1).max(120);
const purposeSchema = z.enum(CREDENTIAL_PURPOSES);
const scopesSchema = z
  .array(z.string().trim().min(1).max(160))
  .max(64)
  .transform((scopes) => Array.from(new Set(scopes)));
const limitSchema = z.number().int().min(1).max(100);
const metadataSchema = z.object({
  created_at: z.string(),
  created_by_actor_id: z.string().uuid(),
  hint: z.string().max(32).nullable(),
  id: z.string().uuid(),
  key_version: z.string().min(1).max(32),
  label: z.string().min(1).max(120),
  last_used_at: z.string().nullable(),
  provider: z.string().min(1).max(80),
  purpose: purposeSchema,
  revoked_at: z.string().nullable(),
  scopes: z.array(z.string()),
  status: z.enum(['active', 'revoked']),
  updated_at: z.string(),
  workspace_id: z.string().uuid(),
});
const envelopeSchema = z.object({
  algorithm: z.literal('A256GCM'),
  ciphertext: z.string().min(1),
  credential_id: z.string().uuid(),
  data_nonce: z.string().min(1),
  data_tag: z.string().min(1),
  envelope_version: z.literal(1),
  key_version: z.string().min(1).max(32),
  purpose: purposeSchema,
  wrapped_key: z.string().min(1),
  wrapping_nonce: z.string().min(1),
  wrapping_tag: z.string().min(1),
});

export interface CredentialMetadata {
  createdAt: string;
  createdByActorId: ProductId;
  hint: string | null;
  id: ProductId;
  keyVersion: string;
  label: string;
  lastUsedAt: string | null;
  provider: string;
  purpose: CredentialPurpose;
  revokedAt: string | null;
  scopes: string[];
  status: 'active' | 'revoked';
  updatedAt: string;
  workspaceId: ProductId;
}

export interface CreateCredentialInput {
  label: string;
  provider: string;
  purpose: CredentialPurpose;
  scopes?: string[];
  secret: string;
}

export type CredentialActorScope = Pick<
  ActorContext,
  'actorId' | 'workspaceId'
>;

export class CredentialVaultError extends Error {
  readonly code = 'CREDENTIAL_VAULT_UNAVAILABLE';
  readonly retryable = false;

  constructor() {
    super('Credential storage is unavailable.');
    this.name = 'CredentialVaultError';
  }
}

export class CredentialVaultRepository {
  async create(
    context: CredentialActorScope,
    input: CreateCredentialInput,
  ): Promise<CredentialMetadata> {
    const parsed = parseCreateInput(input);
    const credentialId = createProductId();
    const envelope = encryptCredential(
      parsed.secret,
      {
        credentialId,
        purpose: parsed.purpose,
        workspaceId: context.workspaceId,
      },
      getCredentialKeyring(),
    );

    const data = await this.singleRpc('vault_create_credential', {
      proposed_audit_event_id: createProductId(),
      proposed_credential_id: credentialId,
      target_actor_id: context.actorId,
      target_algorithm: envelope.algorithm,
      target_ciphertext: envelope.ciphertext,
      target_data_nonce: envelope.dataNonce,
      target_data_tag: envelope.dataTag,
      target_envelope_version: envelope.version,
      target_hint: createCredentialHint(parsed.secret),
      target_key_version: envelope.keyVersion,
      target_label: parsed.label,
      target_provider: parsed.provider,
      target_purpose: parsed.purpose,
      target_scopes: parsed.scopes,
      target_workspace_id: context.workspaceId,
      target_wrapped_key: envelope.wrappedKey,
      target_wrapping_nonce: envelope.wrappingNonce,
      target_wrapping_tag: envelope.wrappingTag,
    });

    return parseMetadata(data);
  }

  async list(
    context: CredentialActorScope,
    limit = 50,
  ): Promise<CredentialMetadata[]> {
    const parsedLimit = parseLimit(limit);
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('vault_list_credentials', {
      target_actor_id: context.actorId,
      target_limit: parsedLimit,
      target_workspace_id: context.workspaceId,
    });

    if (error || !data) {
      throw new CredentialVaultError();
    }

    try {
      return data.map(parseMetadata);
    } catch {
      throw new CredentialVaultError();
    }
  }

  /**
   * The workspace's own credential for a purpose and provider, when it has one.
   * The caller resolves it for the secret; this only says which one to use.
   */
  async findActive(
    context: CredentialActorScope,
    expectedPurpose: CredentialPurpose,
    expectedProvider: string,
  ): Promise<CredentialMetadata | null> {
    const purpose = parsePurpose(expectedPurpose);
    const provider = parseProvider(expectedProvider);
    const credentials = await this.list(context, 100);
    return credentials.find((credential) => (
      credential.status === 'active'
      && credential.purpose === purpose
      && credential.provider === provider
    )) ?? null;
  }

  async resolveForProvider(
    context: CredentialActorScope,
    credentialId: ProductId,
    expectedPurpose: CredentialPurpose,
    expectedProvider: string,
  ): Promise<string> {
    const purpose = parsePurpose(expectedPurpose);
    const provider = parseProvider(expectedProvider);
    const data = await this.singleRpc('vault_resolve_provider_credential', {
      expected_provider: provider,
      expected_purpose: purpose,
      proposed_audit_event_id: createProductId(),
      target_actor_id: context.actorId,
      target_credential_id: credentialId,
      target_workspace_id: context.workspaceId,
    });

    return decryptResolvedCredential(data, context.workspaceId);
  }

  async rotate(
    context: ActorContext,
    credentialId: ProductId,
    purpose: CredentialPurpose,
    secret: string,
  ): Promise<CredentialMetadata> {
    const parsedPurpose = parsePurpose(purpose);
    const envelope = encryptCredential(
      secret,
      {
        credentialId,
        purpose: parsedPurpose,
        workspaceId: context.workspaceId,
      },
      getCredentialKeyring(),
    );
    const data = await this.singleRpc('vault_rotate_credential', {
      expected_purpose: parsedPurpose,
      proposed_audit_event_id: createProductId(),
      target_actor_id: context.actorId,
      target_algorithm: envelope.algorithm,
      target_ciphertext: envelope.ciphertext,
      target_credential_id: credentialId,
      target_data_nonce: envelope.dataNonce,
      target_data_tag: envelope.dataTag,
      target_envelope_version: envelope.version,
      target_hint: createCredentialHint(secret),
      target_key_version: envelope.keyVersion,
      target_workspace_id: context.workspaceId,
      target_wrapped_key: envelope.wrappedKey,
      target_wrapping_nonce: envelope.wrappingNonce,
      target_wrapping_tag: envelope.wrappingTag,
    });

    return parseMetadata(data);
  }

  async revoke(
    context: ActorContext,
    credentialId: ProductId,
  ): Promise<CredentialMetadata> {
    const data = await this.singleRpc('vault_revoke_credential', {
      proposed_audit_event_id: createProductId(),
      target_actor_id: context.actorId,
      target_credential_id: credentialId,
      target_workspace_id: context.workspaceId,
    });
    return parseMetadata(data);
  }

  private async singleRpc<
    Name extends Exclude<
      keyof Database['public']['Functions'],
      'bootstrap_personal_workspace' | 'vault_list_credentials'
    >,
  >(
    name: Name,
    args: Database['public']['Functions'][Name]['Args'],
  ): Promise<unknown> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc(name, args).single();
    if (error || !data) {
      throw new CredentialVaultError();
    }
    return data;
  }
}

export const credentialVaultRepository = new CredentialVaultRepository();

function parseCreateInput(input: CreateCredentialInput) {
  try {
    return z
      .object({
        label: labelSchema,
        provider: providerSchema,
        purpose: purposeSchema,
        scopes: scopesSchema.default([]),
        secret: z.string().min(1),
      })
      .parse(input);
  } catch {
    throw new CredentialVaultError();
  }
}

function parseProvider(value: string): string {
  try {
    return providerSchema.parse(value);
  } catch {
    throw new CredentialVaultError();
  }
}

function decryptResolvedCredential(
  data: unknown,
  workspaceId: ProductId,
): string {
  try {
    const row = envelopeSchema.parse(data);
    return decryptCredential(
      toEnvelope(row),
      {
        credentialId: row.credential_id,
        purpose: row.purpose,
        workspaceId,
      },
      getCredentialKeyring(),
    );
  } catch {
    throw new CredentialVaultError();
  }
}
function parseMetadata(value: unknown): CredentialMetadata {
  try {
    const row = metadataSchema.parse(value);
    return {
      createdAt: row.created_at,
      createdByActorId: row.created_by_actor_id as ProductId,
      hint: row.hint,
      id: row.id as ProductId,
      keyVersion: row.key_version,
      label: row.label,
      lastUsedAt: row.last_used_at,
      provider: row.provider,
      purpose: row.purpose,
      revokedAt: row.revoked_at,
      scopes: row.scopes,
      status: row.status,
      updatedAt: row.updated_at,
      workspaceId: row.workspace_id as ProductId,
    };
  } catch {
    throw new CredentialVaultError();
  }
}

function parseLimit(value: number): number {
  try {
    return limitSchema.parse(value);
  } catch {
    throw new CredentialVaultError();
  }
}

function parsePurpose(value: CredentialPurpose): CredentialPurpose {
  try {
    return purposeSchema.parse(value);
  } catch {
    throw new CredentialVaultError();
  }
}

function toEnvelope(
  row: z.infer<typeof envelopeSchema>,
): EncryptedCredentialEnvelope {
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
