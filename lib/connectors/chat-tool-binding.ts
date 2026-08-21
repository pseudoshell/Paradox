import { z } from 'zod';
import type { ProductId } from '../cloud/ids.ts';

export const MAX_SELECTED_CONNECTORS = 5;
export const MAX_BOUND_CONNECTOR_TOOLS = 100;
const connectorIdsSchema = z.array(z.string().uuid())
  .max(MAX_SELECTED_CONNECTORS)
  .refine(ids => new Set(ids).size === ids.length);

export class ConnectorToolBindingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConnectorToolBindingError';
  }
}

export function parseSelectedConnectorIds(value: unknown): ProductId[] {
  try {
    return connectorIdsSchema.parse(value) as ProductId[];
  } catch {
    throw new ConnectorToolBindingError(
      'Select no more than five valid cloud connectors.',
    );
  }
}

export function createModelConnectorToolName(
  catalogId: string,
  connectorIndex: number,
  toolIndex: number,
  toolName: string,
): string {
  const catalogSlug = catalogId.replace(/[^a-z0-9_-]/g, '_').slice(0, 20);
  const toolSlug = toolName.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 32);
  const result = `${catalogSlug}_${connectorIndex + 1}_${toolIndex + 1}_${toolSlug}`;
  if (!catalogSlug || !toolSlug || result.length > 64) {
    throw new ConnectorToolBindingError('The connector tool name is invalid.');
  }
  return result;
}
