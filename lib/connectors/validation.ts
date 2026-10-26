import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';
import type {
  ConnectorConfiguration,
  InstallConnectorRequest,
  ListConnectorCatalogQuery,
  ListConnectorInstallationsQuery,
  RegisterCustomConnectorRequest,
  InspectConnectorAuthRequest,
} from './types';

const MAX_CONFIGURATION_BYTES = 16 * 1024;
const productIdSchema = z.string().uuid();
const catalogIdSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9_-]*$/);
const capabilitySchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z][a-z0-9._:-]*$/);
const configurationSchema = z.record(z.string(), z.unknown());
const timestampSchema = z.string().datetime({ offset: true });
const SENSITIVE_CONFIGURATION_KEYS = new Set([
  'accesstoken',
  'apikey',
  'authorization',
  'clientsecret',
  'credential',
  'password',
  'privatekey',
  'refreshtoken',
  'secret',
  'token',
]);

export class ConnectorValidationError extends Error {
  readonly code = 'INVALID_CONNECTOR_REQUEST';
  readonly retryable = false;
  readonly status = 400;

  constructor() {
    super('The connector request is invalid.');
    this.name = 'ConnectorValidationError';
  }
}

export function parseConnectorInstallationId(value: unknown): ProductId {
  try {
    return productIdSchema.parse(value) as ProductId;
  } catch {
    throw new ConnectorValidationError();
  }
}

export function parseListConnectorCatalogQuery(
  value: unknown,
): ListConnectorCatalogQuery {
  try {
    return z.object({
      afterId: catalogIdSchema.nullable().default(null),
      limit: z.number().int().min(1).max(100).default(50),
    }).strict().parse(value);
  } catch {
    throw new ConnectorValidationError();
  }
}

export function parseListConnectorInstallationsQuery(
  value: unknown,
): ListConnectorInstallationsQuery {
  try {
    const parsed = z.object({
      cursor: z.object({
        id: productIdSchema,
        updatedAt: timestampSchema,
      }).strict().nullable().default(null),
      limit: z.number().int().min(1).max(100).default(50),
    }).strict().parse(value);
    return {
      cursor: parsed.cursor
        ? { id: parsed.cursor.id as ProductId, updatedAt: parsed.cursor.updatedAt }
        : null,
      limit: parsed.limit,
    };
  } catch {
    throw new ConnectorValidationError();
  }
}

export function parseInstallConnectorRequest(
  value: unknown,
): InstallConnectorRequest {
  try {
    const parsed = z.object({
      catalogId: catalogIdSchema,
      configuration: configurationSchema.default({}),
      credentialId: productIdSchema.nullable().default(null),
      idempotencyKey: z.string().uuid(),
      selectedCapabilities: z.array(capabilitySchema).max(50).default([]),
    }).strict().parse(value);
    if (new Set(parsed.selectedCapabilities).size !== parsed.selectedCapabilities.length) {
      throw new ConnectorValidationError();
    }
    const configuration = normalizeConfiguration(parsed.configuration);
    return {
      ...parsed,
      configuration,
      credentialId: parsed.credentialId as ProductId | null,
      selectedCapabilities: [...parsed.selectedCapabilities].sort(),
    };
  } catch (error) {
    if (error instanceof ConnectorValidationError) throw error;
    throw new ConnectorValidationError();
  }
}

export function parseRegisterCustomConnectorRequest(
  value: unknown,
): RegisterCustomConnectorRequest {
  try {
    const parsed = z.object({
      apiKey: z.string().min(1).max(65_536).optional(),
      authType: z.enum(['api-key', 'none', 'oauth']),
      description: z.string().trim().max(500).default('Custom MCP connector.'),
      displayName: z.string().trim().min(1).max(120),
      endpointUrl: z.string().trim().min(9).max(2048),
      idempotencyKey: z.string().uuid(),
      scopes: z.array(z.string().trim().min(1).max(160)).max(50).default([]),
    }).strict().parse(value);
    if (
      (parsed.authType === 'api-key') !== Boolean(parsed.apiKey)
      || new Set(parsed.scopes).size !== parsed.scopes.length
      || (parsed.authType !== 'oauth' && parsed.scopes.length > 0)
    ) {
      throw new ConnectorValidationError();
    }
    return {
      ...parsed,
      description: parsed.description || 'Custom MCP connector.',
      scopes: [...parsed.scopes].sort(),
    };
  } catch (error) {
    if (error instanceof ConnectorValidationError) throw error;
    throw new ConnectorValidationError();
  }
}

export function parseInspectConnectorAuthRequest(
  value: unknown,
): InspectConnectorAuthRequest {
  try {
    return z.object({
      endpointUrl: z.string().trim().min(9).max(2048),
    }).strict().parse(value);
  } catch {
    throw new ConnectorValidationError();
  }
}

function normalizeConfiguration(
  value: Record<string, unknown>,
): ConnectorConfiguration {
  try {
    const serialized = JSON.stringify(value);
    if (new TextEncoder().encode(serialized).byteLength > MAX_CONFIGURATION_BYTES) {
      throw new ConnectorValidationError();
    }
    const normalized = JSON.parse(serialized) as ConnectorConfiguration;
    if (containsSensitiveConfigurationKey(normalized)) {
      throw new ConnectorValidationError();
    }
    return normalized;
  } catch {
    throw new ConnectorValidationError();
  }
}

function containsSensitiveConfigurationKey(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(containsSensitiveConfigurationKey);
  }
  if (!value || typeof value !== 'object') {
    return false;
  }

  return Object.entries(value).some(([key, child]) => {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    return SENSITIVE_CONFIGURATION_KEYS.has(normalizedKey)
      || containsSensitiveConfigurationKey(child);
  });
}
