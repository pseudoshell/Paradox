import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import type {
  AddArtifactVersionCommand,
  ArtifactPage,
  ArtifactVersionPage,
  CloudArtifactBundle,
  CreateArtifactCommand,
  ListArtifactsQuery,
  ListArtifactVersionsQuery,
} from './types';

export interface CloudArtifactRepository {
  addVersion(
    context: ActorContext,
    command: AddArtifactVersionCommand,
  ): Promise<CloudArtifactBundle>;
  create(
    context: ActorContext,
    command: CreateArtifactCommand,
  ): Promise<CloudArtifactBundle>;
  list(
    context: ActorContext,
    query: ListArtifactsQuery,
  ): Promise<ArtifactPage>;
  listVersions(
    context: ActorContext,
    query: ListArtifactVersionsQuery,
  ): Promise<ArtifactVersionPage>;
  read(
    context: ActorContext,
    artifactId: ProductId,
  ): Promise<CloudArtifactBundle>;
  readVersion(
    context: ActorContext,
    artifactId: ProductId,
    version: number,
  ): Promise<CloudArtifactBundle>;
}

export type ArtifactRepositoryErrorCode =
  | 'ARTIFACT_CONFLICT'
  | 'ARTIFACT_FORBIDDEN'
  | 'ARTIFACT_INVALID_STATE'
  | 'ARTIFACT_NOT_FOUND'
  | 'ARTIFACT_PERSISTENCE_UNAVAILABLE';

export class ArtifactRepositoryError extends Error {
  constructor(
    readonly code: ArtifactRepositoryErrorCode,
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'ArtifactRepositoryError';
  }
}
