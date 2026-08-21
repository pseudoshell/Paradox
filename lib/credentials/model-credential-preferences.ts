'use client';

import { useMemo, useSyncExternalStore } from 'react';
import {
  MODEL_CREDENTIAL_ID_HEADER,
  MODEL_CREDENTIAL_SOURCE_HEADER,
  type ModelCredentialProvider,
  parseProviderCredentialSelection,
  type ProviderCredentialSelection,
} from './provider-selection';

export type ModelCredentialPreference = ProviderCredentialSelection;

const STORAGE_KEY = 'paradox:model-credential-preferences:v1';
const CHANGE_EVENT = 'paradox:model-credential-preferences-change';

type StoredPreferences = Partial<
  Record<ModelCredentialProvider, ModelCredentialPreference>
>;

function readStoredPreferences(): StoredPreferences {
  if (typeof window === 'undefined') return {};
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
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
): ModelCredentialPreference {
  const stored = validatePreference(readStoredPreferences()[provider]);
  if (stored) return stored;
  return { source: 'platform' };
}

export function setModelCredentialPreference(
  provider: ModelCredentialProvider,
  preference: ModelCredentialPreference,
): void {
  const validated = validatePreference(preference);
  if (!validated) return;
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      ...readStoredPreferences(),
      [provider]: validated,
    }),
  );
  window.dispatchEvent(new Event(CHANGE_EVENT));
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
  return () => {
    window.removeEventListener(CHANGE_EVENT, onStoreChange);
    window.removeEventListener('storage', onStoreChange);
  };
}

export function useModelCredentialPreference(
  provider: ModelCredentialProvider,
): ModelCredentialPreference {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(STORAGE_KEY) ?? '',
    () => '',
  );
  return useMemo(
    () => getModelCredentialPreference(provider),
    [provider, snapshot],
  );
}
