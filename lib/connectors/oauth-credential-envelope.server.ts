import 'server-only';

import type { ProductId } from '@/lib/cloud/ids';
import {
  encryptCredential,
  type CredentialPurpose,
  type EncryptedCredentialEnvelope,
} from '@/lib/credentials/crypto';
import { getCredentialKeyring } from '@/lib/credentials/keyring.server';
import type { Json } from '@/lib/supabase/database.types';

export function sealOAuthCredential(
  workspaceId: ProductId,
  credentialId: ProductId,
  secret: string,
  purpose: Extract<
    CredentialPurpose,
    'oauth-access-token' | 'oauth-client-registration' | 'oauth-refresh-token'
  >,
) {
  return encryptCredential(
    secret,
    { credentialId, purpose, workspaceId },
    getCredentialKeyring(),
  );
}

export function toOAuthRpcEnvelope(
  envelope: EncryptedCredentialEnvelope,
): Json {
  return {
    algorithm: envelope.algorithm,
    ciphertext: envelope.ciphertext,
    data_nonce: envelope.dataNonce,
    data_tag: envelope.dataTag,
    envelope_version: envelope.version,
    key_version: envelope.keyVersion,
    wrapped_key: envelope.wrappedKey,
    wrapping_nonce: envelope.wrappingNonce,
    wrapping_tag: envelope.wrappingTag,
  };
}
