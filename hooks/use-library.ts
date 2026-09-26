"use client";

import { useEffect, useState } from 'react';
import { db, type LibraryFile } from '@/lib/db';
import { deleteCloudLibraryEntry, listCloudLibrary } from '@/lib/library/client';
import { getAuthGeneration, isCurrentAuthGeneration } from '@/lib/auth/client-storage';

export function useLibrary(
  searchQuery: string = '',
  typeFilter: 'all' | 'image' | 'pdf' = 'all',
) {
  const [cloudFiles, setCloudFiles] = useState<LibraryFile[] | null>(null);

  useEffect(() => {
    let active = true;
    const requestGeneration = getAuthGeneration();
    const sourceType =
      typeFilter === 'all' ? undefined : typeFilter === 'pdf' ? 'file' : 'file';

    listCloudLibrary({ limit: 100, sourceType })
      .then((page) => {
        if (!active || !isCurrentAuthGeneration(requestGeneration)) return;
        const mapped: LibraryFile[] = page.entries.map((entry) => {
          const isPdf =
            entry.displayName?.endsWith('.pdf') ||
            entry.sourceType === 'file';
          return {
            chatId: (entry.metadata?.chatId as string) || '',
            createdAt: new Date(entry.createdAt).getTime(),
            id: entry.id as any,
            mimeType: isPdf ? 'application/pdf' : 'image/png',
            name: entry.displayName || 'Untitled file',
            type: isPdf ? 'pdf' : 'image',
          };
        });

        let filtered = mapped;
        if (typeFilter !== 'all') {
          filtered = filtered.filter((f) => f.type === typeFilter);
        }
        if (searchQuery.trim()) {
          const query = searchQuery.toLowerCase();
          filtered = filtered.filter((f) =>
            f.name.toLowerCase().includes(query),
          );
        }
        setCloudFiles(filtered);
      })
      .catch(() => {
        if (active && isCurrentAuthGeneration(requestGeneration)) {
          setCloudFiles([]);
        }
      });

    const handleAuthChanged = () => {
      if (!active) return;
      setCloudFiles([]);
    };

    window.addEventListener('paradox:auth-changed', handleAuthChanged);

    return () => {
      active = false;
      window.removeEventListener('paradox:auth-changed', handleAuthChanged);
    };
  }, [searchQuery, typeFilter]);

  return cloudFiles ?? [];
}

export const deleteLibraryFile = async (id: number | string): Promise<void> => {
  try {
    await deleteCloudLibraryEntry(String(id));
  } catch (error) {
    console.warn('Cloud deleteLibraryEntry failed:', error);
  }

  try {
    if (typeof id === 'number') {
      await db.library.delete(id);
      await db.libraryPayloads.delete(id);
    }
  } catch {
    // Dexie cleanup
  }
};
