const TOKEN_BYTES = 32;
const BASE64URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export const SHARE_TOKEN_MIN_LENGTH = 22;
export const SHARE_TOKEN_MAX_LENGTH = 128;
export const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22,128}$/;

export function encodeBase64Url(bytes: Uint8Array): string {
  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = index + 1 < bytes.length ? bytes[index + 1] : undefined;
    const third = index + 2 < bytes.length ? bytes[index + 2] : undefined;

    output += BASE64URL_ALPHABET[first >> 2];
    output += BASE64URL_ALPHABET[((first & 0b11) << 4) | ((second ?? 0) >> 4)];
    if (second === undefined) break;
    output += BASE64URL_ALPHABET[((second & 0b1111) << 2) | ((third ?? 0) >> 6)];
    if (third === undefined) break;
    output += BASE64URL_ALPHABET[third & 0b111111];
  }
  return output;
}

/**
 * Mints the capability that stands in for a published chat. 32 random bytes
 * give 256 bits of entropy, so the link cannot be guessed or enumerated; it is
 * deliberately unrelated to the chat id so a leaked token reveals nothing.
 */
export function createShareToken(): string {
  const bytes = new Uint8Array(TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  return encodeBase64Url(bytes);
}

export function isShareToken(value: string): boolean {
  return (
    value.length >= SHARE_TOKEN_MIN_LENGTH
    && value.length <= SHARE_TOKEN_MAX_LENGTH
    && SHARE_TOKEN_PATTERN.test(value)
  );
}
