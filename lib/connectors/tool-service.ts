import type { ActorContext } from '../auth/context.ts';
import { computeCanonicalSha256 } from '../cloud/canonical-hash.ts';
import type { ProductId } from '../cloud/ids.ts';
import { parseMcpDiscoveryPayloadResilient } from './mcp-discovery.ts';
import type { SkippedMcpTool } from './mcp-discovery.ts';
import type {
  McpConnectionResolver,
  ResolvedMcpConnection,
} from './mcp-execution.ts';
import type {
  ConnectorToolRecord,
  ConnectorToolRepository,
  ReplaceConnectorTool,
} from './tool-repository.ts';
import { parseConnectorInstallationId } from './validation.ts';

type ContextResolver = () => Promise<ActorContext>;
type RemoteToolLister = (
  connection: ResolvedMcpConnection,
) => Promise<{ serverVersion: string | null; tools: unknown[] }>;

export interface ConnectorToolSyncReceipt {
  installationId: ProductId;
  serverVersion: string | null;
  skipped: SkippedMcpTool[];
  syncedAt: string;
  tools: ConnectorToolRecord[];
}

export class ConnectorToolService {
  private readonly resolveContext: ContextResolver;
  private readonly connectionService: McpConnectionResolver;
  private readonly repository: ConnectorToolRepository;
  private readonly remoteList: RemoteToolLister;

  constructor(
    resolveContext: ContextResolver,
    connectionService: McpConnectionResolver,
    repository: ConnectorToolRepository,
    remoteList: RemoteToolLister,
  ) {
    this.resolveContext = resolveContext;
    this.connectionService = connectionService;
    this.repository = repository;
    this.remoteList = remoteList;
  }

  async list(installationId: unknown): Promise<ConnectorToolRecord[]> {
    const parsedId = parseConnectorInstallationId(installationId);
    const context = await this.resolveContext();
    return this.repository.list(context, parsedId);
  }

  async sync(installationId: unknown): Promise<ConnectorToolSyncReceipt> {
    const parsedId = parseConnectorInstallationId(installationId);
    const context = await this.resolveContext();
    const connection = await this.connectionService.resolve(context, parsedId);
    const discovery = await this.remoteList(connection);
    const { skipped, tools: discovered } = parseMcpDiscoveryPayloadResilient({
      tools: discovery.tools,
    });
    const tools: ReplaceConnectorTool[] = await Promise.all(discovered.map(
      async (tool) => {
        const persisted = {
          annotations: tool.annotations,
          description: tool.description,
          input_schema: tool.inputSchema,
          name: tool.name,
          output_schema: tool.outputSchema,
          title: tool.title,
        };
        return {
          ...persisted,
          schema_hash: await computeCanonicalSha256(persisted),
        };
      },
    ));
    const syncedAt = new Date().toISOString();
    const records = await this.repository.replace(
      context,
      parsedId,
      tools,
      syncedAt,
    );
    return {
      installationId: parsedId,
      serverVersion: discovery.serverVersion,
      skipped,
      syncedAt,
      tools: records,
    };
  }
}
