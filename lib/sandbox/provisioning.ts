/**
 * Which machine a tool call should use. Pure, so every branch the sandbox
 * service takes is testable without a provider, a database, or a network:
 * the platform's shared machine, a workspace's own machine, or one of the
 * deployment's per-chat machines under the workspace cap.
 */
export type ProvisionDecision =
  | 'platform'
  | 'workspace-reuse'
  | 'workspace-create'
  | 'reuse'
  | 'create'
  | 'blocked';

export interface ProvisionInput {
  /** The workspace's own computer credential, when it brought one. */
  hasWorkspaceCredential: boolean;
  /** The platform's single shared machine, when the deployment is on that plan. */
  platformMachineId: string | null;
  /** The machine this chat already holds, if any. */
  chatMachineId: string | null;
  /** Any active machine in this workspace, whichever chat asked for it. */
  workspaceMachineId: string | null;
  activeMachineCount: number;
  maxMachinesPerWorkspace: number;
}

export function decideProvision({
  hasWorkspaceCredential,
  platformMachineId,
  chatMachineId,
  workspaceMachineId,
  activeMachineCount,
  maxMachinesPerWorkspace,
}: ProvisionInput): ProvisionDecision {
  // A workspace that brought its own key never touches the platform's machine:
  // their account decides how many machines it may run, so the workspace shares
  // the one it has rather than asking for another.
  if (hasWorkspaceCredential) {
    return workspaceMachineId ? 'workspace-reuse' : 'workspace-create';
  }

  if (platformMachineId) return 'platform';
  if (chatMachineId) return 'reuse';
  if (activeMachineCount < maxMachinesPerWorkspace) return 'create';
  return 'blocked';
}
