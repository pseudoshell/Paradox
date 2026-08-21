import type { CloudArtifactRepository } from '@/lib/artifacts/cloud/repository';
import type { ChatMessageRepository } from '@/lib/chats/repository';
import type { CloudConnectorRepository } from '@/lib/connectors/repository';
import type { CloudFileRepository } from '@/lib/files/repository';
import type { RunEventRepository } from '@/lib/runs/repository';
import {
  createRepositoryDouble,
  type RepositoryDoubleHandlers,
} from './repository-double';

export function createChatMessageRepositoryDouble(
  handlers: RepositoryDoubleHandlers<ChatMessageRepository> = {},
): ChatMessageRepository {
  return createRepositoryDouble('ChatMessageRepository', handlers);
}

export function createRunEventRepositoryDouble(
  handlers: RepositoryDoubleHandlers<RunEventRepository> = {},
): RunEventRepository {
  return createRepositoryDouble('RunEventRepository', handlers);
}

export function createArtifactRepositoryDouble(
  handlers: RepositoryDoubleHandlers<CloudArtifactRepository> = {},
): CloudArtifactRepository {
  return createRepositoryDouble('CloudArtifactRepository', handlers);
}

export function createFileRepositoryDouble(
  handlers: RepositoryDoubleHandlers<CloudFileRepository> = {},
): CloudFileRepository {
  return createRepositoryDouble('CloudFileRepository', handlers);
}

export function createConnectorRepositoryDouble(
  handlers: RepositoryDoubleHandlers<CloudConnectorRepository> = {},
): CloudConnectorRepository {
  return createRepositoryDouble('CloudConnectorRepository', handlers);
}
