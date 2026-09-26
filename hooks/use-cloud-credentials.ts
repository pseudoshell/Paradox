'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getActiveUserId,
  getAuthGeneration,
  isCurrentAuthGeneration,
} from '@/lib/auth/client-storage';
import {
  CloudCredentialApiError,
  createCloudCredential,
  listCloudCredentials,
  revokeCloudCredential,
  rotateCloudCredential,
  type CloudCredentialMetadata,
  type CreateCloudCredentialInput,
  type RotateCloudCredentialInput,
} from '@/lib/credentials/client';

interface CloudCredentialsCache {
  credentials: CloudCredentialMetadata[];
  generation: number;
  userId: string | null;
}

let credentialsMemoryCache: CloudCredentialsCache | null = null;
let inFlightLoadPromise: Promise<CloudCredentialMetadata[]> | null = null;

export function resetCloudCredentialsCache(): void {
  credentialsMemoryCache = null;
  inFlightLoadPromise = null;
}

export function useCloudCredentials() {
  const mountedRef = useRef(false);
  const currentGen = getAuthGeneration();
  const currentUserId = getActiveUserId();

  const isCacheValid =
    credentialsMemoryCache !== null &&
    credentialsMemoryCache.generation === currentGen &&
    credentialsMemoryCache.userId === currentUserId;

  const [credentials, setCredentials] = useState<CloudCredentialMetadata[]>(
    () => (isCacheValid ? credentialsMemoryCache!.credentials : []),
  );
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(() => !isCacheValid);
  const [pendingAction, setPendingAction] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal, force = false) => {
    const requestGen = getAuthGeneration();
    const activeUser = getActiveUserId();
    const hasValidCache =
      credentialsMemoryCache !== null &&
      credentialsMemoryCache.generation === requestGen &&
      credentialsMemoryCache.userId === activeUser;

    if (!hasValidCache || force) {
      setError(null);
      setIsLoading(true);
    }

    try {
      if (!inFlightLoadPromise) {
        inFlightLoadPromise = listCloudCredentials(signal).finally(() => {
          inFlightLoadPromise = null;
        });
      }
      const nextCredentials = await inFlightLoadPromise;
      if (isCurrentAuthGeneration(requestGen)) {
        credentialsMemoryCache = {
          credentials: nextCredentials,
          generation: requestGen,
          userId: activeUser,
        };
        if (mountedRef.current) {
          setCredentials(nextCredentials);
        }
      }
    } catch (loadError) {
      if (
        loadError instanceof DOMException &&
        loadError.name === 'AbortError'
      ) {
        return;
      }
      if (mountedRef.current && isCurrentAuthGeneration(requestGen)) {
        setError(toUserMessage(loadError));
      }
    } finally {
      if (mountedRef.current && isCurrentAuthGeneration(requestGen)) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();
    void load(controller.signal);
    return () => {
      mountedRef.current = false;
      controller.abort();
    };
  }, [load]);

  useEffect(() => {
    const handleAuthChange = () => {
      resetCloudCredentialsCache();
      if (mountedRef.current) {
        setCredentials([]);
        setError(null);
        void load(undefined, true);
      }
    };
    window.addEventListener('paradox:auth-changed', handleAuthChange);
    return () => {
      window.removeEventListener('paradox:auth-changed', handleAuthChange);
    };
  }, [load]);

  const create = useCallback(async (input: CreateCloudCredentialInput) => {
    setError(null);
    setPendingAction('create');
    try {
      const credential = await createCloudCredential(input);
      const requestGen = getAuthGeneration();
      const activeUser = getActiveUserId();
      if (mountedRef.current) {
        setCredentials((current) => {
          const updated = [credential, ...current];
          if (isCurrentAuthGeneration(requestGen)) {
            credentialsMemoryCache = {
              credentials: updated,
              generation: requestGen,
              userId: activeUser,
            };
          }
          return updated;
        });
      }
      return credential;
    } catch (mutationError) {
      if (mountedRef.current) {
        setError(toUserMessage(mutationError));
      }
      throw mutationError;
    } finally {
      if (mountedRef.current) {
        setPendingAction(null);
      }
    }
  }, []);

  const rotate = useCallback(
    async (credentialId: string, input: RotateCloudCredentialInput) => {
      setError(null);
      setPendingAction(`rotate:${credentialId}`);
      try {
        const credential = await rotateCloudCredential(credentialId, input);
        const requestGen = getAuthGeneration();
        const activeUser = getActiveUserId();
        if (mountedRef.current) {
          setCredentials((current) => {
            const updated = replaceCredential(current, credential);
            if (isCurrentAuthGeneration(requestGen)) {
              credentialsMemoryCache = {
                credentials: updated,
                generation: requestGen,
                userId: activeUser,
              };
            }
            return updated;
          });
        }
        return credential;
      } catch (mutationError) {
        if (mountedRef.current) {
          setError(toUserMessage(mutationError));
        }
        throw mutationError;
      } finally {
        if (mountedRef.current) {
          setPendingAction(null);
        }
      }
    },
    [],
  );

  const revoke = useCallback(async (credentialId: string) => {
    setError(null);
    setPendingAction(`revoke:${credentialId}`);
    try {
      const credential = await revokeCloudCredential(credentialId);
      const requestGen = getAuthGeneration();
      const activeUser = getActiveUserId();
      if (mountedRef.current) {
        setCredentials((current) => {
          const updated = replaceCredential(current, credential);
          if (isCurrentAuthGeneration(requestGen)) {
            credentialsMemoryCache = {
              credentials: updated,
              generation: requestGen,
              userId: activeUser,
            };
          }
          return updated;
        });
      }
      return credential;
    } catch (mutationError) {
      if (mountedRef.current) {
        setError(toUserMessage(mutationError));
      }
      throw mutationError;
    } finally {
      if (mountedRef.current) {
        setPendingAction(null);
      }
    }
  }, []);

  return {
    clearError: () => setError(null),
    create,
    credentials,
    error,
    isLoading,
    pendingAction,
    refresh: load,
    revoke,
    rotate,
  };
}

function replaceCredential(
  credentials: CloudCredentialMetadata[],
  replacement: CloudCredentialMetadata,
): CloudCredentialMetadata[] {
  return credentials.map((credential) =>
    credential.id === replacement.id ? replacement : credential,
  );
}

function toUserMessage(error: unknown): string {
  if (error instanceof CloudCredentialApiError) {
    if (error.status === 401) {
      return 'Sign in again to manage cloud credentials.';
    }
    if (error.status === 403) {
      return 'You do not have permission to manage this credential.';
    }
    return error.message;
  }
  return 'The credential operation could not be completed.';
}
