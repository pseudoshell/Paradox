import {
  createCipheriv,
  createDecipheriv,
  createSecretKey,
  randomBytes,
  type KeyObject,
} from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const ENVELOPE_VERSION = 1;
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const MAX_KEYS = 8;
const MAX_SECRET_BYTES = 65_536;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY_VERSION_PATTERN = /^[a-z0-9][a-z0-9._-]{0,31}$/i;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

export const CREDENTIAL_PURPOSES = [
  'computer-provider-key',
  'connector-api-key',
  'model-provider-key',
  'oauth-access-token',
  'oauth-client-registration',
  'oauth-refresh-token',
  'search-provider-key',
  'webhook-secret',
] as const;

export const USER_MANAGED_CREDENTIAL_PURPOSES = [
  'computer-provider-key',
  'connector-api-key',
  'model-provider-key',
  'search-provider-key',
  'webhook-secret',
] as const;

export type CredentialPurpose = (typeof CREDENTIAL_PURPOSES)[number];
export const SECRET_ENVELOPE_PURPOSES = [
  ...CREDENTIAL_PURPOSES,
  'oauth-pkce-verifier',
  'oauth-authorization-transaction',
] as const;
export type SecretEnvelopePurpose = (typeof SECRET_ENVELOPE_PURPOSES)[number];

export interface CredentialBinding {
  credentialId: string;
  purpose: SecretEnvelopePurpose;
  workspaceId: string;
}

export interface EncryptedCredentialEnvelope {
  algorithm: 'A256GCM';
  ciphertext: string;
  dataNonce: string;
  dataTag: string;
  keyVersion: string;
  version: 1;
  wrappedKey: string;
  wrappingNonce: string;
  wrappingTag: string;
}

export interface CredentialKeyringEnvironment {
  PARADOX_CREDENTIAL_ACTIVE_KEY_VERSION?: string;
  PARADOX_CREDENTIAL_WRAPPING_KEYS?: string;
}

export class CredentialCryptoError extends Error {
  readonly code = 'CREDENTIAL_CRYPTO_UNAVAILABLE';
  readonly retryable = false;

  constructor() {
    super('Credential encryption is unavailable.');
    this.name = 'CredentialCryptoError';
  }
}

export class CredentialKeyring {
  readonly activeVersion: string;
  private readonly keys: ReadonlyMap<string, KeyObject>;

  private constructor(
    activeVersion: string,
    keys: ReadonlyMap<string, KeyObject>,
  ) {
    this.activeVersion = activeVersion;
    this.keys = keys;
  }

  static fromEnvironment(
    environment: CredentialKeyringEnvironment,
  ): CredentialKeyring {
    try {
      const activeVersion =
        environment.PARADOX_CREDENTIAL_ACTIVE_KEY_VERSION?.trim();
      const serializedKeys =
        environment.PARADOX_CREDENTIAL_WRAPPING_KEYS?.trim();

      if (
        !activeVersion ||
        !KEY_VERSION_PATTERN.test(activeVersion) ||
        !serializedKeys
      ) {
        throw new Error();
      }

      const parsed: unknown = JSON.parse(serializedKeys);
      if (!isStringRecord(parsed)) {
        throw new Error();
      }

      const entries = Object.entries(parsed);
      if (entries.length === 0 || entries.length > MAX_KEYS) {
        throw new Error();
      }

      const keys = new Map<string, KeyObject>();
      for (const [version, encodedKey] of entries) {
        if (!KEY_VERSION_PATTERN.test(version)) {
          throw new Error();
        }

        keys.set(version, createSecretKey(decodeFixedBytes(encodedKey, KEY_BYTES)));
      }

      if (!keys.has(activeVersion)) {
        throw new Error();
      }

      return new CredentialKeyring(activeVersion, keys);
    } catch {
      throw new CredentialCryptoError();
    }
  }

  get(version: string): KeyObject {
    const key = this.keys.get(version);
    if (!key) {
      throw new CredentialCryptoError();
    }
    return key;
  }
}

export function encryptCredential(
  plaintext: string,
  binding: CredentialBinding,
  keyring: CredentialKeyring,
): EncryptedCredentialEnvelope {
  let secret: Buffer | undefined;
  let dataKey: Buffer | undefined;

  try {
    secret = Buffer.from(plaintext, 'utf8');
    if (secret.length === 0 || secret.length > MAX_SECRET_BYTES) {
      throw new Error();
    }
    validateBinding(binding);

    dataKey = randomBytes(KEY_BYTES);
    const dataNonce = randomBytes(NONCE_BYTES);
    const wrappingNonce = randomBytes(NONCE_BYTES);
    const keyVersion = keyring.activeVersion;

    const dataCipher = createCipheriv(ALGORITHM, dataKey, dataNonce, {
      authTagLength: TAG_BYTES,
    });
    dataCipher.setAAD(dataAssociatedData(binding));
    const ciphertext = Buffer.concat([
      dataCipher.update(secret),
      dataCipher.final(),
    ]);

    const wrappingCipher = createCipheriv(
      ALGORITHM,
      keyring.get(keyVersion),
      wrappingNonce,
      { authTagLength: TAG_BYTES },
    );
    wrappingCipher.setAAD(wrappingAssociatedData(binding, keyVersion));
    const wrappedKey = Buffer.concat([
      wrappingCipher.update(dataKey),
      wrappingCipher.final(),
    ]);
    return {
      algorithm: 'A256GCM',
      ciphertext: encode(ciphertext),
      dataNonce: encode(dataNonce),
      dataTag: encode(dataCipher.getAuthTag()),
      keyVersion,
      version: ENVELOPE_VERSION,
      wrappedKey: encode(wrappedKey),
      wrappingNonce: encode(wrappingNonce),
      wrappingTag: encode(wrappingCipher.getAuthTag()),
    };
  } catch (error) {
    if (error instanceof CredentialCryptoError) {
      throw error;
    }
    throw new CredentialCryptoError();
  } finally {
    dataKey?.fill(0);
    secret?.fill(0);
  }
}

export function decryptCredential(
  envelope: EncryptedCredentialEnvelope,
  binding: CredentialBinding,
  keyring: CredentialKeyring,
): string {
  let dataKey: Buffer | undefined;
  let plaintext: Buffer | undefined;

  try {
    validateBinding(binding);
    validateEnvelope(envelope);

    const wrappingDecipher = createDecipheriv(
      ALGORITHM,
      keyring.get(envelope.keyVersion),
      decodeFixedBytes(envelope.wrappingNonce, NONCE_BYTES),
      { authTagLength: TAG_BYTES },
    );
    wrappingDecipher.setAAD(
      wrappingAssociatedData(binding, envelope.keyVersion),
    );
    wrappingDecipher.setAuthTag(
      decodeFixedBytes(envelope.wrappingTag, TAG_BYTES),
    );
    dataKey = Buffer.concat([
      wrappingDecipher.update(decodeFixedBytes(envelope.wrappedKey, KEY_BYTES)),
      wrappingDecipher.final(),
    ]);

    const dataDecipher = createDecipheriv(
      ALGORITHM,
      dataKey,
      decodeFixedBytes(envelope.dataNonce, NONCE_BYTES),
      { authTagLength: TAG_BYTES },
    );
    dataDecipher.setAAD(dataAssociatedData(binding));
    dataDecipher.setAuthTag(decodeFixedBytes(envelope.dataTag, TAG_BYTES));
    plaintext = Buffer.concat([
      dataDecipher.update(decode(envelope.ciphertext)),
      dataDecipher.final(),
    ]);

    if (plaintext.length === 0 || plaintext.length > MAX_SECRET_BYTES) {
      throw new Error();
    }

    return plaintext.toString('utf8');
  } catch {
    throw new CredentialCryptoError();
  } finally {
    dataKey?.fill(0);
    plaintext?.fill(0);
  }
}

export function createCredentialHint(secret: string): string | null {
  const normalized = secret.trim();
  if (normalized.length < 4) {
    return null;
  }
  return `••••${normalized.slice(-4)}`;
}

function validateBinding(binding: CredentialBinding): void {
  if (
    !UUID_PATTERN.test(binding.credentialId) ||
    !UUID_PATTERN.test(binding.workspaceId) ||
    !(SECRET_ENVELOPE_PURPOSES as readonly string[]).includes(binding.purpose)
  ) {
    throw new Error();
  }
}

function validateEnvelope(
  envelope: EncryptedCredentialEnvelope,
): void {
  if (
    envelope.version !== ENVELOPE_VERSION ||
    envelope.algorithm !== 'A256GCM' ||
    !KEY_VERSION_PATTERN.test(envelope.keyVersion)
  ) {
    throw new Error();
  }
}

function dataAssociatedData(binding: CredentialBinding): Buffer {
  return Buffer.from(
    JSON.stringify({
      credentialId: binding.credentialId,
      domain: 'paradox.credential.data',
      purpose: binding.purpose,
      version: ENVELOPE_VERSION,
      workspaceId: binding.workspaceId,
    }),
    'utf8',
  );
}

function wrappingAssociatedData(
  binding: CredentialBinding,
  keyVersion: string,
): Buffer {
  return Buffer.from(
    JSON.stringify({
      credentialId: binding.credentialId,
      domain: 'paradox.credential.dek',
      keyVersion,
      purpose: binding.purpose,
      version: ENVELOPE_VERSION,
      workspaceId: binding.workspaceId,
    }),
    'utf8',
  );
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === 'string')
  );
}

function encode(value: Uint8Array): string {
  return Buffer.from(value).toString('base64url');
}

function decode(value: string): Buffer {
  if (!value || !BASE64URL_PATTERN.test(value)) {
    throw new Error();
  }
  const decoded = Buffer.from(value, 'base64url');
  if (encode(decoded) !== value) {
    throw new Error();
  }
  return decoded;
}

function decodeFixedBytes(value: string, expectedBytes: number): Buffer {
  const decoded = decode(value);
  if (decoded.length !== expectedBytes) {
    throw new Error();
  }
  return decoded;
}
