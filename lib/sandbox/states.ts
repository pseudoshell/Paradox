/**
 * What a machine's state reads as to a person. Instabox calls a paused machine
 * "suspended", which sounds like the account is in trouble; it is asleep.
 */
export function machineStateLabel(state: string): string {
  switch (state.trim().toLowerCase()) {
    case 'running':
      return 'running';
    case 'suspended':
    case 'stopped':
    case 'paused':
      return 'sleeping';
    case 'creating':
    case 'starting':
    case 'resuming':
      return 'starting';
    case 'stopping':
      return 'shutting down';
    case 'deleting':
    case 'deleted':
      return 'deleting';
    case 'error':
      return 'needs attention';
    default:
      return state.trim() ? state.trim() : 'ready';
  }
}
