import type { ProductId } from '@/lib/cloud/ids';

export type ChatSandboxStatus = 'active' | 'deleted';

export interface ChatSandboxRecord {
  chatId: string;
  createdAt: string;
  id: string;
  lastUsedAt: string;
  machineId: string;
  status: ChatSandboxStatus;
  template: string;
  updatedAt: string;
  workspaceId: string;
}

export interface ComputerScope {
  actorId: ProductId;
  chatId: string;
  workspaceId: ProductId;
  /**
   * The workspace's own computer credential, when it brought one. Its machines
   * live in that account, so they are only ever reached with that key.
   */
  credentialId: ProductId | null;
  /** The machine image this chat's computers are created from. */
  template: string;
}
