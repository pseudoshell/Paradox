'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  fetchAppearance,
  removeBackgroundImage,
  uploadBackgroundImage,
} from '@/lib/appearance/client';
import type { AppearanceState } from '@/lib/appearance/types';
import { getActiveUserId } from '@/lib/auth/client-storage';

/**
 * One background per signed-in person, read once per page and mirrored to the
 * server on every change, so a device that signs in later sees the same image
 * without any local state to carry across.
 */
const listeners = new Set<(state: AppearanceState) => void>();
let state: AppearanceState | null = null;
let inflight: Promise<void> | null = null;

const CACHE_PREFIX = 'paradox:appearance-background:';

/**
 * The last answer, kept so the next page paints the background immediately and
 * revalidates behind it. Keyed by person, so switching accounts can only read
 * its own copy.
 */
function readCache(userId: string): AppearanceState | null {
  try {
    const raw = window.localStorage.getItem(`${CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppearanceState;
    return parsed?.background?.urls ? parsed : null;
  } catch {
    return null;
  }
}

function writeCache(userId: string, next: AppearanceState) {
  try {
    if (next.background) {
      window.localStorage.setItem(`${CACHE_PREFIX}${userId}`, JSON.stringify(next));
    } else {
      window.localStorage.removeItem(`${CACHE_PREFIX}${userId}`);
    }
  } catch {}
}

function publish(next: AppearanceState) {
  state = next;
  writeCache(getActiveUserId() ?? 'current', next);
  for (const listener of Array.from(listeners)) listener(next);
}

async function load(force = false): Promise<void> {
  if (state && !force) return;
  if (inflight) return inflight;

  inflight = fetchAppearance()
    .then(publish)
    .catch(() => {
      state = { background: null };
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

export function useAppearanceBackground() {
  const userId = getActiveUserId() ?? 'current';
  const [background, setBackground] = useState<AppearanceState | null>(
    () => state ?? readCache(userId),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const listener = (next: AppearanceState) => setBackground(next);
    listeners.add(listener);
    void load();
    if (state) setBackground(state);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const upload = useCallback(async (file: File) => {
    setIsSaving(true);
    setError(null);
    try {
      publish(await uploadBackgroundImage(file));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The background could not be saved.');
      throw cause;
    } finally {
      setIsSaving(false);
    }
  }, []);

  const remove = useCallback(async () => {
    setIsSaving(true);
    setError(null);
    try {
      publish(await removeBackgroundImage());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The background could not be removed.');
      throw cause;
    } finally {
      setIsSaving(false);
    }
  }, []);

  return {
    background: background?.background ?? null,
    error,
    isSaving,
    remove,
    upload,
  };
}
