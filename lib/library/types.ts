import type { ProductId } from '@/lib/cloud/ids';

export type LibrarySourceType = 'artifact' | 'file';
export type LibraryMetadata = Readonly<Record<string, unknown>>;

export interface CloudLibraryEntry {
  artifactId: ProductId | null;
  createdAt: string;
  createdByActorId: ProductId;
  deletedAt: string | null;
  displayName: string;
  fileId: ProductId | null;
  id: ProductId;
  metadata: LibraryMetadata;
  sourceType: LibrarySourceType;
  updatedAt: string;
  workspaceId: ProductId;
}

export interface LibraryCursor {
  id: ProductId;
  updatedAt: string;
}

export interface LibraryPage {
  items: CloudLibraryEntry[];
  nextCursor: LibraryCursor | null;
}

export interface CreateLibraryEntryRequest {
  artifactId: ProductId | null;
  displayName: string | null;
  fileId: ProductId | null;
  idempotencyKey: string;
  metadata: LibraryMetadata;
  sourceType: LibrarySourceType;
}

export interface CreateLibraryEntryCommand extends CreateLibraryEntryRequest {
  entryId: ProductId;
  requestHash: string;
}

export interface ListLibraryEntriesQuery {
  cursor: LibraryCursor | null;
  limit: number;
  sourceType: LibrarySourceType | null;
}

export interface LibraryDeletionReceipt {
  deletedAt: string;
  entryId: ProductId;
}
