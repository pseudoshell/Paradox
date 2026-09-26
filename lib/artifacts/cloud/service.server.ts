import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import { computeCanonicalSha256 } from '@/lib/cloud/canonical-hash';
import { createProductId } from '@/lib/cloud/ids';
import type { CloudArtifactRepository } from './repository';
import { cloudArtifactRepository } from './repository.server';
import {
  parseAddArtifactVersionRequest,
  parseArtifactId,
  parseArtifactVersionReference,
  parseCreateArtifactRequest,
  parseListArtifactsQuery,
  parseListArtifactVersionsQuery,
} from './validation';

type ActorContextResolver = () => Promise<ActorContext>;

export class CloudArtifactPersistenceService {
  constructor(
    private readonly repository: CloudArtifactRepository = cloudArtifactRepository,
    private readonly resolveContext: ActorContextResolver =
      requireServerActorContext,
  ) {}

  async create(input: unknown, contextOverride?: ActorContext) {
    const request = parseCreateArtifactRequest(input);
    const context = contextOverride ?? (await this.resolveContext());
    return this.repository.create(context, {
      ...request,
      artifactId: request.artifactId ?? createProductId(),
      requestHash: await computeCanonicalSha256(request),
      versionId: createProductId(),
    });
  }

  async addVersion(input: unknown, contextOverride?: ActorContext) {
    const request = parseAddArtifactVersionRequest(input);
    const context = contextOverride ?? (await this.resolveContext());
    return this.repository.addVersion(context, {
      ...request,
      requestHash: await computeCanonicalSha256(request),
      versionId: createProductId(),
    });
  }

  async read(artifactId: unknown, contextOverride?: ActorContext) {
    const parsedArtifactId = parseArtifactId(artifactId);
    const context = contextOverride ?? (await this.resolveContext());
    return this.repository.read(context, parsedArtifactId);
  }

  async readVersion(input: unknown, contextOverride?: ActorContext) {
    const reference = parseArtifactVersionReference(input);
    const context = contextOverride ?? (await this.resolveContext());
    return this.repository.readVersion(
      context,
      reference.artifactId,
      reference.version,
    );
  }

  async list(query: unknown, contextOverride?: ActorContext) {
    const parsedQuery = parseListArtifactsQuery(query);
    const context = contextOverride ?? (await this.resolveContext());
    return this.repository.list(context, parsedQuery);
  }

  async listVersions(query: unknown, contextOverride?: ActorContext) {
    const parsedQuery = parseListArtifactVersionsQuery(query);
    const context = contextOverride ?? (await this.resolveContext());
    return this.repository.listVersions(context, parsedQuery);
  }
}

export const cloudArtifactPersistenceService =
  new CloudArtifactPersistenceService();
