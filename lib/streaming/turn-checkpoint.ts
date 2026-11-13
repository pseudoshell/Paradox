/** How stale a checkpoint may be before it is treated as a dead turn. */
export const CHECKPOINT_STALE_AFTER_MS = 45_000;

export interface TurnCheckpoint {
  chatId: string;
  workspaceId: string;
  actorId: string;
  streamId: string;
  modelId: string | null;
  content: string;
  updatedAt: string;
}

/**
 * Whether nobody is advancing this turn any more. Kept free of server imports
 * so the decision can be tested on its own.
 */
export function isCheckpointStale(
  updatedAt: string | number | Date,
  now: number = Date.now(),
  thresholdMs: number = CHECKPOINT_STALE_AFTER_MS,
): boolean {
  const updated = updatedAt instanceof Date
    ? updatedAt.getTime()
    : typeof updatedAt === 'number'
      ? updatedAt
      : Date.parse(updatedAt);
  if (Number.isNaN(updated)) return true;
  return now - updated > thresholdMs;
}
