import type { ProductId } from '@/lib/cloud/ids';

export type CloudArtifactKind =
  | 'deep-research-report'
  | 'markdown-document';
export type CloudArtifactStatus =
  | 'cancelled'
  | 'complete'
  | 'failed'
  | 'streaming';
export type ArtifactMetadata = Readonly<Record<string, unknown>>;

export interface CloudArtifactRecord {
  chatId: ProductId;
  createdAt: string;
  currentVersion: number;
  deletedAt: string | null;
  id: ProductId;
  kind: CloudArtifactKind;
  metadata: ArtifactMetadata;
  ownerActorId: ProductId;
  sourceMessageId: ProductId | null;
  sourceRunId: ProductId | null;
  status: CloudArtifactStatus;
  title: string;
  updatedAt: string;
  workspaceId: ProductId;
}

export interface CloudArtifactVersionRecord {
  artifactId: ProductId;
  content: string;
  contentFormat: string;
  createdAt: string;
  createdByActorId: ProductId;
  id: ProductId;
  metadata: ArtifactMetadata;
  sourceRunId: ProductId | null;
  version: number;
  workspaceId: ProductId;
}

export interface CloudArtifactBundle {
  artifact: CloudArtifactRecord;
  version: CloudArtifactVersionRecord;
}

export interface ArtifactVersionSummary {
  contentFormat: string;
  createdAt: string;
  createdByActorId: ProductId;
  id: ProductId;
  metadata: ArtifactMetadata;
  sourceRunId: ProductId | null;
  version: number;
}

export interface ArtifactCursor {
  id: ProductId;
  updatedAt: string;
}

export interface ArtifactPage {
  items: CloudArtifactRecord[];
  nextCursor: ArtifactCursor | null;
}

export interface ArtifactVersionPage {
  items: ArtifactVersionSummary[];
  nextVersion: number | null;
}

export interface ListArtifactsQuery {
  chatId: ProductId;
  cursor: ArtifactCursor | null;
  limit: number;
}

export interface ListArtifactVersionsQuery {
  artifactId: ProductId;
  beforeVersion: number | null;
  limit: number;
}

export interface CreateArtifactRequest {
  artifactId?: ProductId;
  artifactMetadata: ArtifactMetadata;
  chatId: ProductId;
  content: string;
  contentFormat: string;
  idempotencyKey: string;
  kind: CloudArtifactKind;
  sourceMessageId: ProductId | null;
  sourceRunId: ProductId | null;
  status: CloudArtifactStatus;
  title: string;
  versionMetadata: ArtifactMetadata;
}

export interface CreateArtifactCommand extends CreateArtifactRequest {
  artifactId: ProductId;
  requestHash: string;
  versionId: ProductId;
}

export interface AddArtifactVersionRequest {
  artifactId: ProductId;
  artifactMetadata: ArtifactMetadata;
  content: string;
  contentFormat: string;
  idempotencyKey: string;
  sourceRunId: ProductId | null;
  status: CloudArtifactStatus;
  title: string;
  versionMetadata: ArtifactMetadata;
}

export interface AddArtifactVersionCommand extends AddArtifactVersionRequest {
  requestHash: string;
  versionId: ProductId;
}
