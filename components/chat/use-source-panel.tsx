"use client";

import { useCallback, useState, type ReactNode } from 'react';

import { MobileBottomSheet } from '@/components/ui/mobile-bottom-sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import { useMobileBackDismiss } from '@/hooks/use-mobile-back-dismiss';
import { dedupeSources, SourceList, type AnswerSource } from './SourceList';
import { useSourcesPanel } from './SourcesPanelContext';
import { SourcesSheetHeader } from './SourcesSheetHeader';

interface UseSourcePanelOptions {
  /** What the sources belong to, which the opened panel names. */
  context: 'answer' | 'search';
  /** Names this panel's history entry, distinct from every other panel's. */
  historyKey: string;
}

interface SourcePanel {
  /** Opens a source set in the sidebar, or in the drawer on a phone. */
  open: (sources: AnswerSource[]) => void;
  /** The phone drawer; render it beside whatever opens it. */
  drawer: ReactNode;
}

const DESKTOP_QUERY = '(min-width: 768px)';

/**
 * One way to show a set of sources: the right sidebar on desktop, where sources
 * already live, and the modal drawer on a phone.
 */
export function useSourcePanel({ context, historyKey }: UseSourcePanelOptions): SourcePanel {
  const isMobile = useIsMobile();
  const { toggleSources } = useSourcesPanel();
  const [sheetSources, setSheetSources] = useState<AnswerSource[] | null>(null);
  // A drawer mounts the first time it opens: a chat page can hold dozens of
  // messages whose sources nobody asks for.
  const [hasOpened, setHasOpened] = useState(false);
  const { runAfterHistoryDismiss } = useMobileBackDismiss({
    isOpen: sheetSources !== null,
    isMobile,
    stateKey: `sourcePanel:${historyKey}`,
    entryPrefix: `source-panel-${historyKey}`,
    onDismiss: () => setSheetSources(null),
  });

  const closeSheet = useCallback(() => {
    runAfterHistoryDismiss(() => setSheetSources(null));
  }, [runAfterHistoryDismiss]);

  const open = useCallback((sources: AnswerSource[]) => {
    const clean = dedupeSources(sources);
    if (clean.length === 0) return;
    if (window.matchMedia(DESKTOP_QUERY).matches) {
      toggleSources(clean, context);
      return;
    }
    setHasOpened(true);
    setSheetSources(clean);
  }, [context, toggleSources]);

  const count = sheetSources?.length ?? 0;
  const title = `${count} ${count === 1 ? 'source' : 'sources'}`;
  const description = `${title} checked for this ${context}`;

  return {
    open,
    drawer: hasOpened ? (
      <MobileBottomSheet
        open={sheetSources !== null}
        onOpenChange={next => { if (!next) closeSheet(); }}
        title="Sources"
        description={description}
        className="h-[82dvh] min-h-[320px] md:hidden"
      >
        <SourcesSheetHeader description={description} onClose={closeSheet} />
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-[72px] sidebar-scroll">
          <SourceList sources={sheetSources ?? []} />
        </div>
      </MobileBottomSheet>
    ) : null,
  };
}
