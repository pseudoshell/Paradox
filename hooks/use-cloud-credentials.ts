'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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

export function useCloudCredentials() {
  const mountedRef = useRef(false);
  const [credentials, setCredentials] = useState<CloudCredentialMetadata[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(null);
    setIsLoading(true);
    try {
      const nextCredentials = await listCloudCredentials(signal);
      if (mountedRef.current) {
        setCredentials(nextCredentials);
      }
    } catch (loadError) {
      if (
        loadError instanceof DOMException &&
        loadError.name === 'AbortError'
      ) {
        return;
      }
      if (mountedRef.current) {
        setError(toUserMessage(loadError));
      }
    } finally {
      if (mountedRef.current) {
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

  const create = useCallback(async (input: CreateCloudCredentialInput) => {
    setError(null);
    setPendingAction('create');
    try {
      const credential = await createCloudCredential(input);
      if (mountedRef.current) {
        setCredentials((current) => [credential, ...current]);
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
        if (mountedRef.current) {
          setCredentials((current) =>
            replaceCredential(current, credential),
          );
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
      if (mountedRef.current) {
        setCredentials((current) => replaceCredential(current, credential));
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
