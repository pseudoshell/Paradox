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
  actorId: string;
  chatId: string;
  workspaceId: string;
}
