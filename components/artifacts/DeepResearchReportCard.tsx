"use client";

import { memo, useCallback, useMemo } from 'react';

import type { ParsedDeepResearchArtifact } from '@/lib/artifacts/deep-research';
import { getDeepResearchArtifactId } from '@/lib/artifacts/deep-research';
import { createArtifactBundle } from '@/lib/artifacts/snapshot';
import { artifactRepository } from '@/lib/artifacts/repository';
import { publishArtifactSnapshot } from '@/lib/artifacts/runtime-store';
import type { ArtifactSource } from '@/lib/artifacts/types';
import { formatResearchDuration } from '@/components/chat/research-timeline/research-timeline-utils';
import { useRightWorkspaceActions } from '@/components/workspace/RightWorkspaceContext';
import { ArtifactCard } from './ArtifactCard';

interface Props {
  artifact: ParsedDeepResearchArtifact;
  chatId: string;
  isMessageStreaming: boolean;
  messageId: number | string;
  researchTime: number;
  sources: ArtifactSource[];
}


export const DeepResearchReportCard = memo(function DeepResearchReportCard({
  artifact,
  chatId,
  messageId,
  sources,
  researchTime,
  isMessageStreaming,
}: Props) {
  const { openArtifact } = useRightWorkspaceActions();
  const artifactId = getDeepResearchArtifactId(chatId, messageId);
  const effectiveStatus = artifact.status === 'streaming' && !isMessageStreaming
    ? 'failed'
    : artifact.status;
  const snapshot = useMemo(() => createArtifactBundle({
    id: artifactId,
    chatId,
    messageId,
    title: artifact.title,
    status: effectiveStatus,
    markdown: artifact.markdown,
    sources,
  }), [artifact.markdown, artifact.title, artifactId, chatId, effectiveStatus, messageId, sources]);

  const openReport = useCallback(() => {
    publishArtifactSnapshot(snapshot);
    openArtifact(artifactId);
    void artifactRepository.upsertDraft({
      id: artifactId,
      chatId,
      messageId,
      kind: 'deep-research-report',
      title: artifact.title,
      status: effectiveStatus,
      markdown: artifact.markdown,
      sources,
    }).then(publishArtifactSnapshot).catch(error => {
      console.warn('[Artifact Card] Failed to seed report storage:', error);
    });
  }, [artifact.markdown, artifact.title, artifactId, chatId, effectiveStatus, messageId, openArtifact, snapshot, sources]);

  const isStreaming = effectiveStatus === 'streaming';
  const isUnavailable = effectiveStatus === 'failed' && !artifact.markdown.trim();
  const title = isUnavailable
    ? 'Report could not be completed'
    : isStreaming && !artifact.markdown
      ? 'Writing research report...'
      : artifact.title;

  return (
    <ArtifactCard
      title={title}
      state={isUnavailable ? 'unavailable' : isStreaming ? 'streaming' : 'ready'}
      onOpen={openReport}
      loaderLabel="Writing research report"
      ariaLabel={`${isStreaming ? 'Open report while it is being written' : 'Open report'}: ${artifact.title}`}
      meta={
        <>
          <span className="shrink-0">
            {isUnavailable ? 'Synthesis stopped' : isStreaming ? 'Live report' : 'Research report'}
          </span>
          {!isStreaming && researchTime > 0 && (
            <span className="shrink-0 text-foreground/45">· {formatResearchDuration(researchTime)}</span>
          )}
          {sources.length > 0 && (
            <span className="shrink-0 text-foreground/45">· {sources.length} sources</span>
          )}
        </>
      }
    />
  );
});
