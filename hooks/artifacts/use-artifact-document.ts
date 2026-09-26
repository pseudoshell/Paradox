"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { artifactRepository } from '@/lib/artifacts/repository';
import {
  getArtifactSnapshot,
  subscribeToArtifact,
} from '@/lib/artifacts/runtime-store';
import { getCloudArtifact, saveCloudBundleToLocal } from '@/lib/artifacts/client';
import { getAuthGeneration, isCurrentAuthGeneration } from '@/lib/auth/client-storage';
import type { ArtifactBundle } from '@/lib/artifacts/types';

const EMPTY_SNAPSHOT: ArtifactBundle | null = null;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function useArtifactDocument(artifactId: string | null): {
  bundle: ArtifactBundle | null;
  isLoading: boolean;
} {
  const subscribe = useCallback(
    (listener: () => void) => artifactId
      ? subscribeToArtifact(artifactId, listener)
      : () => {},
    [artifactId],
  );
  const getSnapshot = useCallback(
    () => artifactId ? getArtifactSnapshot(artifactId) : EMPTY_SNAPSHOT,
    [artifactId],
  );
  const runtimeBundle = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_SNAPSHOT);
  const persistedBundle = useLiveQuery(
    () => artifactId ? artifactRepository.get(artifactId) : Promise.resolve(null),
    [artifactId],
  );

  const [fetchFailed, setFetchFailed] = useState(false);

  useEffect(() => {
    setFetchFailed(false);
  }, [artifactId]);

  useEffect(() => {
    if (!artifactId || !UUID_REGEX.test(artifactId)) return;

    // While Dexie is still querying on mount, persistedBundle is undefined. Wait until resolved.
    if (persistedBundle === undefined) return;

    // If an active in-memory stream exists, do not fetch cloud (runtime is authoring it)
    if (runtimeBundle && runtimeBundle.artifact.status === 'streaming') return;

    // If local Dexie has a complete bundle with content, no cloud fetch needed
    if (
      persistedBundle &&
      persistedBundle.artifact.status === 'complete' &&
      persistedBundle.version.markdown.trim().length > 0
    ) {
      return;
    }

    // If already tried and failed for this artifact instance, prevent continuous re-fetch loops
    if (fetchFailed) return;

    let isSubscribed = true;
    const requestGen = getAuthGeneration();

    getCloudArtifact(artifactId)
      .then(async (cloudBundle) => {
        if (!isSubscribed || !isCurrentAuthGeneration(requestGen)) return;
        await saveCloudBundleToLocal(cloudBundle, requestGen);
      })
      .catch((err) => {
        if (!isSubscribed || !isCurrentAuthGeneration(requestGen)) return;
        console.warn(`[Artifact Client] Cloud fetch failed for artifact ${artifactId}:`, err);
        setFetchFailed(true);
      });

    return () => {
      isSubscribed = false;
    };
  }, [artifactId, runtimeBundle, persistedBundle, fetchFailed]);

  const bundle = chooseFreshestBundle(runtimeBundle, persistedBundle ?? null);
  const isLoading = Boolean(
    artifactId &&
      !bundle &&
      !fetchFailed &&
      UUID_REGEX.test(artifactId),
  );

  return {
    bundle,
    isLoading,
  };
}

function chooseFreshestBundle(
  runtimeBundle: ArtifactBundle | null,
  persistedBundle: ArtifactBundle | null,
): ArtifactBundle | null {
  if (!runtimeBundle) return persistedBundle;
  if (!persistedBundle) return runtimeBundle;
  if (persistedBundle.artifact.status === 'complete' && runtimeBundle.artifact.status !== 'complete') {
    return persistedBundle;
  }
  return runtimeBundle.artifact.updatedAt >= persistedBundle.artifact.updatedAt
    ? runtimeBundle
    : persistedBundle;
}
