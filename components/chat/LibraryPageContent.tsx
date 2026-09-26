"use client";

import { LibraryDeleteDialog } from './library/LibraryDeleteDialog';
import { LibraryGrid } from './library/LibraryGrid';
import { LibraryLightbox } from './library/LibraryLightbox';
import { LibraryToolbar } from './library/LibraryToolbar';
import type { LibraryPageContentProps } from './library/types';
import { useLibraryActions } from './library/use-library-actions';
import { useLibraryBrowser } from './library/use-library-browser';

export { LibraryCard } from './library/LibraryCard';

export function LibraryPageContent({ onSelectChat }: LibraryPageContentProps) {
  const browser = useLibraryBrowser();
  const actions = useLibraryActions(onSelectChat);

  return (
    <div className="flex h-full min-h-0 flex-col space-y-5 font-sans text-foreground select-none">
      <LibraryToolbar browser={browser} />
      <div className="no-scrollbar flex-1 overflow-y-auto pb-4 pr-0.5">
        <LibraryGrid browser={browser} actions={actions} />
      </div>
      <LibraryLightbox
        image={actions.activeLightboxImage}
        onClose={actions.closeLightbox}
        onDownload={actions.download}
      />
      <LibraryDeleteDialog actions={actions} />
    </div>
  );
}
