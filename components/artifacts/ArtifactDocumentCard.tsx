"use client";

import { memo, useCallback } from 'react';
import { useArtifactDocument } from '@/hooks/artifacts/use-artifact-document';
import { useRightWorkspaceActions } from '@/components/workspace/RightWorkspaceContext';
import { ArtifactCard } from './ArtifactCard';

interface Props {
  artifactId: string;
}

export const ArtifactDocumentCard = memo(function ArtifactDocumentCard({ artifactId }: Props) {
  const { bundle, isLoading } = useArtifactDocument(artifactId);
  const { openArtifact } = useRightWorkspaceActions();
  const openDocument = useCallback(() => openArtifact(artifactId), [artifactId, openArtifact]);

  const isStreaming = isLoading || bundle?.artifact.status === 'streaming';
  const isUnavailable = !isLoading && (!bundle || (
    bundle.artifact.status === 'failed' && !bundle.version.markdown.trim()
  ));
  const title = bundle?.artifact.title || 'Preparing document';
  const statusLabel = isUnavailable
    ? 'Document could not be completed'
    : isStreaming
      ? 'Writing document'
      : bundle?.artifact.status === 'failed'
        ? 'Partial document'
        : 'Document';

  return (
    <ArtifactCard
      title={title}
      state={isUnavailable ? 'unavailable' : isStreaming ? 'streaming' : 'ready'}
      onOpen={openDocument}
      loaderLabel="Writing artifact document"
      ariaLabel={`${isStreaming ? 'Open document while it is being written' : 'Open document'}: ${title}`}
      meta={<span className="truncate">{statusLabel}</span>}
    />
  );
});
