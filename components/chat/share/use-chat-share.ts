'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchShareStatus,
  publishChatShare,
  refreshChatShare,
  revokeChatShare,
} from '@/lib/sharing/client';
import type { ShareStatusPayload } from '@/lib/sharing/types';

const EMPTY_STATUS: ShareStatusPayload = {
  messageCount: 0,
  url: null,
  published: false,
  publishedAt: null,
  shareId: null,
  snapshotUpdatedAt: null,
  token: null,
  viewCount: 0,
};

export interface ChatShareController {
  busy: boolean;
  error: string | null;
  load: () => Promise<void>;
  loading: boolean;
  publish: () => Promise<ShareStatusPayload | null>;
  refresh: () => Promise<ShareStatusPayload | null>;
  revoke: () => Promise<ShareStatusPayload | null>;
  status: ShareStatusPayload;
}

export function useChatShare(chatId: string | null, enabled: boolean): ChatShareController {
  const [status, setStatus] = useState<ShareStatusPayload>(EMPTY_STATUS);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!chatId || !enabled) return;
    setLoading(true);
    setError(null);
    try {
      const next = await fetchShareStatus(chatId);
      if (mountedRef.current) setStatus(next);
    } catch (cause) {
      if (mountedRef.current) {
        setError(cause instanceof Error ? cause.message : 'Sharing is unavailable.');
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [chatId, enabled]);

  const run = useCallback(
    async (action: (id: string) => Promise<ShareStatusPayload>): Promise<ShareStatusPayload | null> => {
      if (!chatId || busy) return null;
      setBusy(true);
      setError(null);
      try {
        const next = await action(chatId);
        if (mountedRef.current) setStatus(next);
        return next;
      } catch (cause) {
        if (mountedRef.current) {
          setError(cause instanceof Error ? cause.message : 'Sharing is unavailable.');
        }
        return null;
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    },
    [busy, chatId],
  );

  const publish = useCallback(() => run(publishChatShare), [run]);
  const refresh = useCallback(() => run(refreshChatShare), [run]);
  const revoke = useCallback(() => run(revokeChatShare), [run]);

  return { busy, error, load, loading, publish, refresh, revoke, status };
}
