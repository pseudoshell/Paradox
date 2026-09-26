let authGeneration = 0;

/**
 * Returns the current monotonically increasing auth generation counter.
 * Any in-flight asynchronous operations (sidebar fetch, message timeline, artifacts)
 * capture this token at initiation and discard their results if the generation advances.
 */
export function getAuthGeneration(): number {
  return authGeneration;
}

/**
 * Advances the auth generation counter, instantly invalidating all pending
 * asynchronous callbacks from previous sessions.
 */
export function advanceAuthGeneration(): number {
  authGeneration += 1;
  return authGeneration;
}

/**
 * Verifies if a given generation token matches the active auth generation.
 */
export function isCurrentAuthGeneration(generation: number): boolean {
  return generation === authGeneration;
}
