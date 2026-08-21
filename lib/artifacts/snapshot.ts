import { getArtifactVersionId } from './identity';
import type {
  ArtifactBundle,
  ArtifactKind,
  ArtifactSource,
  ArtifactStatus,
} from './types';

interface CreateArtifactBundleInput {
  chatId: string;
  createdAt?: number;
  id: string;
  kind?: ArtifactKind;
  markdown: string;
  messageId: number | string;
  revision?: number;
  sources: ArtifactSource[];
  status: ArtifactStatus;
  title: string;
  updatedAt?: number;
}

export function createArtifactBundle(input: CreateArtifactBundleInput): ArtifactBundle {
  const now = input.updatedAt ?? Date.now();
  const createdAt = input.createdAt ?? now;
  const versionId = getArtifactVersionId(input.id);

  return {
    artifact: {
      chatId: input.chatId,
      createdAt,
      currentVersionId: versionId,
      hasContent: input.markdown.trim().length > 0,
      id: input.id,
      kind: input.kind ?? 'deep-research-report',
      messageId: input.messageId,
      revision: input.revision ?? 0,
      status: input.status,
      syncStatus: 'local',
      title: input.title,
      updatedAt: now,
    },
    version: {
      artifactId: input.id,
      createdAt,
      id: versionId,
      markdown: input.markdown,
      sources: input.sources,
      updatedAt: now,
      version: 1,
    },
  };
}
