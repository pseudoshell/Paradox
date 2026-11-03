/**
 * Which machine a tool call should use, decided from the chat's row and how
 * many machines the workspace already holds. Pure so the cap is testable.
 */
export type ProvisionDecision = 'reuse' | 'create' | 'blocked';

export interface ProvisionInput {
  activeMachineCount: number;
  existingMachineId: string | null;
  maxMachinesPerWorkspace: number;
}

export function decideProvision({
  activeMachineCount,
  existingMachineId,
  maxMachinesPerWorkspace,
}: ProvisionInput): ProvisionDecision {
  if (existingMachineId) return 'reuse';
  if (activeMachineCount < maxMachinesPerWorkspace) return 'create';
  return 'blocked';
}
