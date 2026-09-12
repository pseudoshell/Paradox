const UUID_V7_VERSION = 0x70;
const RFC_4122_VARIANT = 0x80;

export type ProductId = string & { readonly __productId: unique symbol };

/**
 * Generates an opaque, time-ordered UUIDv7 for durable Paradox entities.
 * Supabase Auth subject IDs remain provider identifiers and must not use this type.
 */
export function createProductId(now = Date.now()): ProductId {
  if (!Number.isSafeInteger(now) || now < 0 || now > 0xffffffffffff) {
    throw new RangeError('UUIDv7 timestamp is outside the supported range.');
  }

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  let timestamp = BigInt(now);
  const byteMask = BigInt(255);
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = Number(timestamp & byteMask);
    timestamp >>= BigInt(8);
  }

  bytes[6] = UUID_V7_VERSION | (bytes[6] & 0x0f);
  bytes[8] = RFC_4122_VARIANT | (bytes[8] & 0x3f);

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-') as ProductId;
}

export const UUID_V7_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Validates that a value is an RFC 9562 UUIDv7 compliant ProductId.
 */
export function isProductId(value: unknown): value is ProductId {
  return typeof value === 'string' && UUID_V7_REGEX.test(value);
}
