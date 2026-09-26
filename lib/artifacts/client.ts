import { db } from '../db.ts';
import { publishArtifactSnapshot } from './runtime-store.ts';
import { isCurrentAuthGeneration } from '../auth/auth-generation.ts';
import type { CloudArtifactBundle, CloudArtifactRecord } from './cloud/types';
import type {
  ArtifactBundle,
  ArtifactRecord,
  ArtifactSource,
  ArtifactVersionRecord,
} from './types';

export class ArtifactApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(
    message: string,
    status: number,
    code: string = 'ARTIFACT_API_ERROR',
  ) {
    super(message);
    this.name = 'ArtifactApiError';
    this.status = status;
    this.code = code;
  }
}

export class ArtifactNotFoundError extends ArtifactApiError {
  constructor(artifactId: string) {
    super(`Artifact not found: ${artifactId}`, 404, 'ARTIFACT_NOT_FOUND');
    this.name = 'ArtifactNotFoundError';
  }
}

const inFlightArtifactFetches = new Map<string, Promise<CloudArtifactBundle>>();

export function clearInFlightArtifactFetches(): void {
  inFlightArtifactFetches.clear();
}

export async function getCloudArtifact(
  artifactId: string,
  signal?: AbortSignal,
): Promise<CloudArtifactBundle> {
  const existing = inFlightArtifactFetches.get(artifactId);
  if (existing) return existing;

  const fetchPromise = (async () => {
    try {
      const response = await fetch(
        `/api/artifacts/${encodeURIComponent(artifactId)}`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
          },
          signal,
        },
      );

      if (!response.ok) {
        if (response.status === 404) {
          throw new ArtifactNotFoundError(artifactId);
        }
        const errorData = (await response
          .json()
          .catch(() => ({}))) as Record<string, unknown>;
        const code =
          typeof errorData.code === 'string'
            ? errorData.code
            : 'ARTIFACT_REQUEST_FAILED';
        const message =
          typeof errorData.message === 'string'
            ? errorData.message
            : `Failed to fetch artifact: ${response.statusText}`;
        throw new ArtifactApiError(message, response.status, code);
      }

      const data = (await response.json()) as { bundle: CloudArtifactBundle };
      if (!data?.bundle) {
        throw new ArtifactApiError('Invalid artifact response from server', 500);
      }
      return data.bundle;
    } finally {
      inFlightArtifactFetches.delete(artifactId);
    }
  })();

  inFlightArtifactFetches.set(artifactId, fetchPromise);
  return fetchPromise;
}

export function cloudBundleToLocalBundle(
  cloud: CloudArtifactBundle,
): ArtifactBundle {
  const createdAt = Date.parse(cloud.artifact.createdAt);
  const updatedAt = Date.parse(cloud.artifact.updatedAt);
  const versionCreatedAt = Date.parse(cloud.version.createdAt);
  const sources = Array.isArray(cloud.version.metadata?.sources)
    ? (cloud.version.metadata.sources as ArtifactSource[])
    : [];

  const artifact: ArtifactRecord = {
    id: cloud.artifact.id,
    chatId: cloud.artifact.chatId,
    messageId: cloud.artifact.sourceMessageId ?? 0,
    kind: cloud.artifact.kind,
    title: cloud.artifact.title,
    status:
      cloud.artifact.status === 'cancelled' ? 'failed' : cloud.artifact.status,
    currentVersionId: cloud.version.id,
    revision: cloud.artifact.currentVersion,
    syncStatus: 'synced',
    hasContent: (cloud.version.content || '').trim().length > 0,
    createdAt: isNaN(createdAt) ? Date.now() : createdAt,
    updatedAt: isNaN(updatedAt) ? Date.now() : updatedAt,
  };

  const version: ArtifactVersionRecord = {
    id: cloud.version.id,
    artifactId: cloud.version.artifactId,
    version: cloud.version.version,
    markdown: cloud.version.content || '',
    sources,
    createdAt: isNaN(versionCreatedAt) ? Date.now() : versionCreatedAt,
    updatedAt: isNaN(versionCreatedAt) ? Date.now() : versionCreatedAt,
  };

  return { artifact, version };
}

export async function saveCloudBundleToLocal(
  cloud: CloudArtifactBundle,
  expectedGeneration?: number,
): Promise<ArtifactBundle | null> {
  if (expectedGeneration !== undefined && !isCurrentAuthGeneration(expectedGeneration)) {
    return null;
  }
  const localBundle = cloudBundleToLocalBundle(cloud);
  await db.transaction('rw', db.artifacts, db.artifactVersions, async () => {
    if (expectedGeneration !== undefined && !isCurrentAuthGeneration(expectedGeneration)) {
      return;
    }
    await db.artifacts.put(localBundle.artifact);
    await db.artifactVersions.put(localBundle.version);
  });
  if (expectedGeneration !== undefined && !isCurrentAuthGeneration(expectedGeneration)) {
    return null;
  }
  publishArtifactSnapshot(localBundle);
  return localBundle;
}

export async function createCloudArtifact(
  chatId: string,
  input: {
    artifactId: string;
    title: string;
    markdown: string;
    kind?: 'markdown-document' | 'deep-research-report';
    sources?: ArtifactSource[];
  },
  signal?: AbortSignal,
): Promise<CloudArtifactBundle> {
  const response = await fetch(
    `/api/chats/${encodeURIComponent(chatId)}/artifacts`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        artifactId: input.artifactId,
        title: input.title,
        kind: input.kind ?? 'markdown-document',
        content: input.markdown,
        contentFormat: 'markdown',
        status: 'complete',
        idempotencyKey: crypto.randomUUID(),
        artifactMetadata: {},
        versionMetadata: {
          sources: input.sources ?? [],
        },
      }),
      signal,
    },
  );

  if (!response.ok) {
    const errorData = (await response
      .json()
      .catch(() => ({}))) as Record<string, unknown>;
    const code =
      typeof errorData.code === 'string'
        ? errorData.code
        : 'CREATE_ARTIFACT_FAILED';
    const message =
      typeof errorData.message === 'string'
        ? errorData.message
        : `Failed to create artifact: ${response.statusText}`;
    throw new ArtifactApiError(message, response.status, code);
  }

  const data = (await response.json()) as { bundle: CloudArtifactBundle };
  return data.bundle;
}

export async function syncChatArtifactsFromCloud(
  chatId: string,
  expectedGeneration?: number,
  signal?: AbortSignal,
): Promise<void> {
  if (!chatId || (expectedGeneration !== undefined && !isCurrentAuthGeneration(expectedGeneration))) {
    return;
  }

  try {
    const response = await fetch(
      `/api/chats/${encodeURIComponent(chatId)}/artifacts?limit=50`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      },
    );

    if (!response.ok) return;

    const data = (await response.json()) as { items?: CloudArtifactRecord[] };
    if (!Array.isArray(data.items) || data.items.length === 0) return;

    if (expectedGeneration !== undefined && !isCurrentAuthGeneration(expectedGeneration)) {
      return;
    }

    await Promise.allSettled(
      data.items.map(async (item) => {
        const existing = await db.artifacts.get(item.id);
        const needsUpdate =
          !existing ||
          (existing.status !== 'complete' && item.status === 'complete') ||
          existing.updatedAt < Date.parse(item.updatedAt);

        if (needsUpdate) {
          const bundle = await getCloudArtifact(item.id, signal);
          await saveCloudBundleToLocal(bundle, expectedGeneration);
        }
      }),
    );
  } catch (err) {
    if (signal?.aborted) return;
    console.warn(`[Artifacts Sync] Failed to sync artifacts for chat ${chatId}:`, err);
  }
}

