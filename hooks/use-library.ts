"use client";

import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type LibraryFile } from '@/lib/db';
import { deleteCloudLibraryEntry, listCloudLibrary } from '@/lib/library/client';

export function useLibrary(
  searchQuery: string = '',
  typeFilter: 'all' | 'image' | 'pdf' = 'all',
) {
  const [cloudFiles, setCloudFiles] = useState<LibraryFile[] | null>(null);

  const localFiles = useLiveQuery(
    async () => {
      let files: LibraryFile[];

      if (typeFilter !== 'all') {
        files = await db.library
          .where('type')
          .equals(typeFilter)
          .reverse()
          .limit(100)
          .toArray();
      } else {
        files = await db.library
          .orderBy('createdAt')
          .reverse()
          .limit(100)
          .toArray();
      }

      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        files = files.filter((f) => f.name.toLowerCase().includes(query));
      }

      return files;
    },
    [searchQuery, typeFilter],
  );

  useEffect(() => {
    let active = true;
    const sourceType =
      typeFilter === 'all' ? undefined : typeFilter === 'pdf' ? 'file' : 'file';

    listCloudLibrary({ limit: 100, sourceType })
      .then((page) => {
        if (!active) return;
        if (page.entries.length > 0) {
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
        } else {
          setCloudFiles(null);
        }
      })
      .catch(() => {
        if (active) setCloudFiles(null);
      });

    return () => {
      active = false;
    };
  }, [searchQuery, typeFilter]);

  return cloudFiles && cloudFiles.length > 0 ? cloudFiles : localFiles;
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
