import 'server-only';

/**
 * Local connector egress is a development-only escape hatch. Enabling it
 * requires an explicit environment opt-in and a development build, so a
 * hosted deployment can never reach loopback or private addresses through a
 * user-registered connector.
 */
export function allowLocalConnectorEgress(): boolean {
  return process.env.NODE_ENV === 'development'
    && process.env.ALLOW_LOCAL_MCP === 'true';
}
