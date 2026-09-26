'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { getActiveUserId } from '@/lib/auth/client-storage';
import {
  MODEL_CREDENTIAL_ID_HEADER,
  MODEL_CREDENTIAL_SOURCE_HEADER,
  type ModelCredentialProvider,
  parseProviderCredentialSelection,
  type ProviderCredentialSelection,
} from './provider-selection';

export type ModelCredentialPreference = ProviderCredentialSelection;

export const CHANGE_EVENT = 'paradox:model-credential-preferences-change';

type StoredPreferences = Partial<
  Record<ModelCredentialProvider, ModelCredentialPreference>
>;

export function getPreferencesStorageKey(userId?: string | null): string {
  const effectiveUserId =
    userId !== undefined ? userId : getActiveUserId();
  return effectiveUserId
    ? `paradox:model-credential-preferences:${effectiveUserId}:v1`
    : 'paradox:model-credential-preferences:anonymous:v1';
}

function readStoredPreferences(userId?: string | null): StoredPreferences {
  if (typeof window === 'undefined') return {};
  try {
    const key = getPreferencesStorageKey(userId);
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value as StoredPreferences;
  } catch {
    return {};
  }
}

function validatePreference(value: unknown): ModelCredentialPreference | null {
  try {
    return parseProviderCredentialSelection(value);
  } catch {
    return null;
  }
}

export function getModelCredentialPreference(
  provider: ModelCredentialProvider,
  userId?: string | null,
): ModelCredentialPreference {
  const stored = validatePreference(readStoredPreferences(userId)[provider]);
  if (stored) return stored;
  return { source: 'platform' };
}

export async function setModelCredentialPreference(
  provider: ModelCredentialProvider,
  preference: ModelCredentialPreference,
  userId?: string | null,
): Promise<void> {
  const validated = validatePreference(preference);
  if (!validated) return;
  const key = getPreferencesStorageKey(userId);
  const updated = {
    ...readStoredPreferences(userId),
    [provider]: validated,
  };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(key, JSON.stringify(updated));
    } catch {}
    window.dispatchEvent(new Event(CHANGE_EVENT));

    // Durably persist preference to cloud database via authenticated API
    try {
      await fetch('/api/credentials/preferences', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ provider, preference: validated }),
      });
    } catch {}
  }
}

/**
 * Fetches authoritative cloud preferences from the server and synchronizes them into local storage.
 */
export async function fetchAndSyncCloudPreferences(
  userId?: string | null,
): Promise<void> {
  if (typeof window === 'undefined') return;
  const effectiveUserId = userId !== undefined ? userId : getActiveUserId();
  if (!effectiveUserId) return;

  try {
    const response = await fetch('/api/credentials/preferences', {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
      },
    });
    if (!response.ok) return;
    const data = (await response.json().catch(() => null)) as {
      preferences?: Record<string, unknown>;
    } | null;
    if (data?.preferences && typeof data.preferences === 'object') {
      syncPreferencesFromUserMetadata(
        { model_credential_preferences: data.preferences },
        effectiveUserId,
      );
    }
  } catch {}
}

/**
 * Hydrates cloud preferences stored in user_metadata into the user-scoped local cache.
 */
export function syncPreferencesFromUserMetadata(
  userMetadata: unknown,
  userId: string,
): void {
  if (!userMetadata || typeof userMetadata !== 'object' || !userId) return;
  const meta = userMetadata as Record<string, unknown>;
  const cloudPrefs = meta.model_credential_preferences;
  if (!cloudPrefs || typeof cloudPrefs !== 'object' || Array.isArray(cloudPrefs)) return;

  const key = getPreferencesStorageKey(userId);
  const local = readStoredPreferences(userId);
  const merged: StoredPreferences = { ...local };
  let changed = false;

  for (const [provider, val] of Object.entries(cloudPrefs)) {
    const validated = validatePreference(val);
    if (validated) {
      merged[provider as ModelCredentialProvider] = validated;
      changed = true;
    }
  }

  if (changed && typeof window !== 'undefined') {
    try {
      localStorage.setItem(key, JSON.stringify(merged));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {}
  }
}

export function buildModelCredentialHeaders(
  preference: ModelCredentialPreference,
): Record<string, string> {
  return {
    [MODEL_CREDENTIAL_SOURCE_HEADER]: preference.source,
    ...(preference.source === 'byok'
      ? { [MODEL_CREDENTIAL_ID_HEADER]: preference.credentialId }
      : {}),
  };
}

function subscribe(onStoreChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onStoreChange);
  window.addEventListener('storage', onStoreChange);
  window.addEventListener('paradox:auth-changed', onStoreChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onStoreChange);
    window.removeEventListener('storage', onStoreChange);
    window.removeEventListener('paradox:auth-changed', onStoreChange);
  };
}

export function useModelCredentialPreference(
  provider: ModelCredentialProvider,
  userId?: string | null,
): ModelCredentialPreference {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => {
      if (typeof window === 'undefined') return '';
      const key = getPreferencesStorageKey(userId);
      return `${key}:${localStorage.getItem(key) ?? ''}`;
    },
    () => '',
  );
  return useMemo(
    () => getModelCredentialPreference(provider, userId),
    [provider, userId, snapshot],
  );
}
