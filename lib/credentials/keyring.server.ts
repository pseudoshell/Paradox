import 'server-only';

import {
  CredentialKeyring,
  type CredentialKeyringEnvironment,
} from './crypto';

let credentialKeyring: CredentialKeyring | undefined;

/**
 * Resolves deployment-held wrapping keys only inside trusted server code.
 * Existing versions stay available for decryption while the active version
 * controls newly encrypted credentials.
 */
export function getCredentialKeyring(): CredentialKeyring {
  if (credentialKeyring) {
    return credentialKeyring;
  }

  const environment: CredentialKeyringEnvironment = {
    PARADOX_CREDENTIAL_ACTIVE_KEY_VERSION:
      process.env.PARADOX_CREDENTIAL_ACTIVE_KEY_VERSION,
    PARADOX_CREDENTIAL_WRAPPING_KEYS:
      process.env.PARADOX_CREDENTIAL_WRAPPING_KEYS,
  };

  credentialKeyring = CredentialKeyring.fromEnvironment(environment);
  return credentialKeyring;
}
