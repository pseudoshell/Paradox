import 'server-only';

import { Sandbox } from '@insforge/instabox-sdk';

export interface ComputerAccountMachine {
  id: string;
  name: string;
  state: string;
  template: string;
}

export interface ComputerAccount {
  machines: ComputerAccountMachine[];
  /** What the account's plan allows, when it says. */
  maxMachines: number | null;
}

/**
 * What a workspace's own Instabox account looks like right now: the machines it
 * holds and the plan's ceiling. Read-only — it never creates anything — so the
 * settings tab can say whether the key works and whether a machine is waiting,
 * without spending a machine's hours to find out.
 */
export async function readComputerAccount(apiKey: string): Promise<ComputerAccount> {
  const [machines, usage] = await Promise.all([
    Sandbox.list({ apiKey }),
    Sandbox.usage({ apiKey }).catch(() => null),
  ]);

  return {
    machines: machines.map((machine) => ({
      id: machine.sandboxId,
      name: machine.name,
      state: String(machine.state ?? ''),
      template: String(machine.templateId ?? ''),
    })),
    maxMachines: typeof usage?.limits?.maxMachines === 'number' ? usage.limits.maxMachines : null,
  };
}
