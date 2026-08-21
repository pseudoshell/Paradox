import type { CloudLibraryEntry, CreateLibraryEntryRequest, LibrarySourceType } from './types';

export interface ListCloudLibraryOptions {
  cursor?: string;
  limit?: number;
  signal?: AbortSignal;
  sourceType?: LibrarySourceType;
}

export interface CloudLibraryPage {
  entries: CloudLibraryEntry[];
  nextCursor: string | null;
}

export async function listCloudLibrary(
  options: ListCloudLibraryOptions = {},
): Promise<CloudLibraryPage> {
  const params = new URLSearchParams();
  if (options.cursor) params.set('cursor', options.cursor);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.sourceType) params.set('source_type', options.sourceType);

  const query = params.size > 0 ? `?${params}` : '';
  const response = await fetch(`/api/library${query}`, {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    method: 'GET',
    signal: options.signal,
  });

  if (!response.ok) {
    throw new Error(`Failed to list library: ${response.status}`);
  }

  return response.json();
}

export async function createCloudLibraryEntry(
  input: CreateLibraryEntryRequest,
): Promise<CloudLibraryEntry> {
  const response = await fetch('/api/library', {
    body: JSON.stringify(input),
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    method: 'POST',
  });

  if (!response.ok) {
    throw new Error(`Failed to create library entry: ${response.status}`);
  }

  const data = await response.json();
  return data.entry;
}

export async function deleteCloudLibraryEntry(
  entryId: string,
): Promise<string> {
  const response = await fetch(`/api/library/${encodeURIComponent(entryId)}`, {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    method: 'DELETE',
  });

  if (!response.ok) {
    throw new Error(`Failed to delete library entry: ${response.status}`);
  }

  const data = await response.json();
  return data.deletedEntryId;
}
