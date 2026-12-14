'use client';

import { useMemo } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ModalCloseButton } from '@/components/ui/modal-close-button';
import { ArtifactErrorBoundary } from '@/components/artifacts/ArtifactErrorBoundary';
import { ArtifactExportDropdown } from '@/components/artifacts/ArtifactExportDropdown';
import { artifactRendererRegistry } from '@/components/artifacts/registry';
import type { ArtifactSource } from '@/lib/artifacts/types';
import type { ExportSource } from '@/lib/export';
import type { SharedChatArtifact } from '@/lib/sharing/types';

interface SharedArtifactReaderProps {
  artifact: SharedChatArtifact | null;
  onClose: () => void;
}

export function SharedArtifactReader({ artifact, onClose }: SharedArtifactReaderProps) {
  const sources = useMemo<ArtifactSource[]>(
    () =>
      (artifact?.sources ?? [])
        .map(source => ({
          content: typeof source.content === 'string'
            ? source.content
            : typeof source.snippet === 'string'
              ? source.snippet
              : '',
          title: typeof source.title === 'string' ? source.title : '',
          url: typeof source.url === 'string' ? source.url : '',
        }))
        .filter(source => /^https?:\/\//i.test(source.url)),
    [artifact],
  );

  const exportSources: ExportSource[] = sources.map(source => ({
    snippet: source.content,
    title: source.title,
    url: source.url,
  }));

  const isResearchReport = artifact?.kind === 'deep-research-report';
  const Renderer = artifact ? artifactRendererRegistry[artifact.kind] : null;

  return (
    <Dialog open={Boolean(artifact)} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent
        onOpenAutoFocus={event => event.preventDefault()}
        className="flex max-h-[90dvh] w-[95vw] max-w-3xl flex-col gap-0 overflow-hidden rounded-[18px] border-0 bg-background p-0 shadow-[0_28px_80px_-24px_rgba(0,0,0,0.55)] [&>button]:hidden"
      >
        <div className="flex h-16 shrink-0 select-none items-center gap-3 border-b border-foreground/[0.06] px-4 sm:px-5">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium uppercase leading-4 tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
              {isResearchReport ? 'Research report' : 'Document'}
            </p>
            <DialogTitle className="truncate text-[14px] font-medium leading-5 tracking-normal text-foreground">
              {artifact?.title ?? ''}
            </DialogTitle>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {artifact && (
              <ArtifactExportDropdown
                title={artifact.title}
                markdown={artifact.markdown}
                sources={exportSources}
                kind={artifact.kind}
                align="end"
              />
            )}
            <ModalCloseButton onClick={onClose} aria-label="Close document" iconSize={15} />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {artifact && Renderer ? (
            <ArtifactErrorBoundary>
              <Renderer
                markdown={artifact.markdown}
                sources={sources}
                isStreaming={false}
              />
            </ArtifactErrorBoundary>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
