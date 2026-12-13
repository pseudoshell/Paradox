import 'server-only';

import type { ProductId } from '@/lib/cloud/ids';
import { templateOfScopes, type ComputerTemplate } from './templates';

import {
  credentialVaultRepository,
  type CredentialActorScope,
  type CredentialMetadata,
} from '@/lib/credentials/repository.server';

/** The provider name a workspace's own computer key is stored under. */
export const COMPUTER_CREDENTIAL_PROVIDER = 'instabox';
export const COMPUTER_CREDENTIAL_PURPOSE = 'computer-provider-key' as const;

/** The machine image saved with a credential, or the default when it names none. */
export function templateOfCredential(credential: CredentialMetadata | null): ComputerTemplate {
  return templateOfScopes(credential?.scopes);
}

export type ComputerCredentialScope = CredentialActorScope;

/**
 * The workspace's own Instabox key, when it brought one. A deployment key still
 * serves everyone else, so a failure here means "no key", not "no computer".
 */
export async function findWorkspaceComputerCredential(
  scope: ComputerCredentialScope,
): Promise<CredentialMetadata | null> {
  try {
    return await credentialVaultRepository.findActive(
      scope,
      COMPUTER_CREDENTIAL_PURPOSE,
      COMPUTER_CREDENTIAL_PROVIDER,
    );
  } catch {
    return null;
  }
}

/** The secret behind that credential, decrypted for the length of one call. */
export async function resolveWorkspaceComputerKey(
  scope: ComputerCredentialScope,
  credentialId: ProductId,
): Promise<string | null> {
  try {
    return await credentialVaultRepository.resolveForProvider(
      scope,
      credentialId,
      COMPUTER_CREDENTIAL_PURPOSE,
      COMPUTER_CREDENTIAL_PROVIDER,
    );
  } catch {
    return null;
  }
}
