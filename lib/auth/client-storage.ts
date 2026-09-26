"use client";

import { db } from '@/lib/db';
import { chatMemoryCache } from '@/lib/chats/memory-cache';
import { resetSidebarHistory } from '@/components/chat/sidebar/use-sidebar-history';
import { clearRuntimeArtifacts } from '@/lib/artifacts/runtime-store';
import { clearInFlightArtifactFetches } from '@/lib/artifacts/client';
import { resetCloudConnectors } from '@/hooks/use-cloud-connectors';
import { resetCloudCredentialsCache } from '@/hooks/use-cloud-credentials';

export const ACTIVE_USER_STORAGE_KEY = 'paradox:active-user-id';
export const SIDEBAR_CACHE_STORAGE_KEY = 'paradox:sidebar-chats-cache';

import {
  getAuthGeneration,
  advanceAuthGeneration,
  isCurrentAuthGeneration,
} from './auth-generation';

export {
  getAuthGeneration,
  advanceAuthGeneration,
  isCurrentAuthGeneration,
};

let isolationSequence = 0;
let inflightPurgePromise: Promise<void> | null = null;

export function getActiveUserId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(ACTIVE_USER_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Completely purges all client-side cached data (Dexie IndexedDB,
 * sessionStorage sidebar & pending streams, RAM memory caches, runtime artifacts,
 * and user-specific local storage entries).
 *
 * Serialized to prevent concurrent race conditions during overlapping
 * logout/auth events.
 */
export function clearClientStorage(advanceIsolationSequence = true): Promise<void> {
  // Advance isolation sequence so any pending storage isolation transition is invalidated
  if (advanceIsolationSequence) {
    isolationSequence += 1;
  }

  if (inflightPurgePromise) {
    return inflightPurgePromise;
  }

  inflightPurgePromise = (async () => {
    // Invalidate all pending asynchronous callbacks immediately
    advanceAuthGeneration();

    // 1. Clear in-flight network artifact fetches
    try {
      clearInFlightArtifactFetches();
    } catch {}

    // 2. Clear IndexedDB (Dexie) tables
    try {
      await Promise.all([
        db.chats.clear(),
        db.messages.clear(),
        db.library.clear(),
        db.libraryPayloads.clear(),
        db.favicons.clear(),
        db.artifacts.clear(),
        db.artifactVersions.clear(),
        db.mcpIntegrations.clear(),
      ]);
    } catch (error) {
      console.warn('Failed to clear Dexie tables during storage purge:', error);
    }

    // 3. Clear in-memory RAM cache
    try {
      chatMemoryCache.clear();
    } catch (error) {
      console.warn('Failed to clear chatMemoryCache:', error);
    }

    // 4. Clear in-memory runtime artifact snapshots
    try {
      clearRuntimeArtifacts();
    } catch (error) {
      console.warn('Failed to clear runtime artifacts:', error);
    }

    // 5. Reset in-memory sidebar snapshot and notify external store
    try {
      resetSidebarHistory();
    } catch (error) {
      console.warn('Failed to reset sidebar history:', error);
    }

    // 6. Reset in-memory cloud connectors and discovered tools
    try {
      resetCloudConnectors();
    } catch (error) {
      console.warn('Failed to reset cloud connectors:', error);
    }

    // 7. Reset in-memory cloud credentials cache
    try {
      resetCloudCredentialsCache();
    } catch (error) {
      console.warn('Failed to reset cloud credentials cache:', error);
    }

    // 8. Purge browser session storage
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem(SIDEBAR_CACHE_STORAGE_KEY);
        sessionStorage.removeItem('settings-restore-provider');

        const sessionKeysToRemove: string[] = [];
        for (let i = 0; i < sessionStorage.length; i++) {
          const key = sessionStorage.key(i);
          if (
            key &&
            (key.startsWith('pending-stream-') ||
              key.startsWith('active-run-') ||
              key.startsWith('paradox:sidebar-chats') ||
              key === 'settings-restore-provider')
          ) {
            sessionKeysToRemove.push(key);
          }
        }
        sessionKeysToRemove.forEach((key) => {
          try {
            sessionStorage.removeItem(key);
          } catch {}
        });
      } catch {
        // Ignore session storage errors
      }

      // 7. Purge user-specific session markers while preserving device UI preferences
      // and user-scoped model preferences (which are isolated by userId)
      try {
        localStorage.removeItem(ACTIVE_USER_STORAGE_KEY);
        localStorage.removeItem('search-enabled');
        localStorage.removeItem('research-enabled');
        localStorage.removeItem('paradox:model-credential-preferences:anonymous:v1');

        const localKeysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (
            key &&
            (key.startsWith('paradox_active_mcp_') ||
              key === 'search-enabled' ||
              key === 'research-enabled' ||
              key === 'paradox:model-credential-preferences:anonymous:v1' ||
              key.includes('anonymous'))
          ) {
            localKeysToRemove.push(key);
          }
        }
        localKeysToRemove.forEach((key) => {
          try {
            localStorage.removeItem(key);
          } catch {}
        });

        window.dispatchEvent(
          new Event('paradox:model-credential-preferences-change'),
        );
      } catch {
        // Ignore local storage errors
      }
    }

  })().finally(() => {
    inflightPurgePromise = null;
  });

  return inflightPurgePromise;
}

/**
 * Enforces tenant-level isolation for client storage with monotonic sequence ordering.
 * If the currently authenticated user's ID does not match the stored active user ID
 * (including transitioning from null / logged-out state to a new user),
 * this function purges all previous local data before recording the new user ID.
 *
 * @param currentUserId The Supabase user UUID for the currently authenticated user.
 */
export async function enforceUserStorageIsolation(currentUserId: string): Promise<boolean> {
  if (typeof window === 'undefined' || !currentUserId) return false;

  const sequence = ++isolationSequence;

  try {
    const lastActiveUserId = localStorage.getItem(ACTIVE_USER_STORAGE_KEY);

    if (lastActiveUserId !== currentUserId) {
      // Identity change or cold login after logout detected: ensure clean slate
      await clearClientStorage(false);

      // If a newer isolation transition was initiated while we were purging, discard this one
      if (sequence !== isolationSequence) {
        return false;
      }

      try {
        localStorage.setItem(ACTIVE_USER_STORAGE_KEY, currentUserId);
      } catch {}
      return true;
    }

    // Same user: keep fast hot caches intact
    return false;
  } catch (error) {
    console.warn('Failed to enforce user storage isolation:', error);
    return false;
  }
}
