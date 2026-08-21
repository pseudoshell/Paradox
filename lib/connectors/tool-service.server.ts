import 'server-only';

import { requireServerActorContext } from '@/lib/auth/server';
import { connectorMcpConnectionService } from './mcp-connection.server';
import { listMcpTools } from './mcp-execution.server';
import { ConnectorToolService } from './tool-service';
import { connectorToolRepository } from './tool-repository.server';

export const connectorToolService = new ConnectorToolService(
  requireServerActorContext,
  connectorMcpConnectionService,
  connectorToolRepository,
  listMcpTools,
);
