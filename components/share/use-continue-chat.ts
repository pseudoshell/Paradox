'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { forkSharedChat } from '@/lib/sharing/client';

export interface ContinueChatController {
  busy: boolean;
  continueInAccount: () => Promise<void>;
  error: string | null;
}

/**
 * Copies a shared conversation into the reader's workspace. Both the page footer
 * and the locked task summary drive the same action, so the copy is never
 * issued twice from two places.
 */
export function useContinueChat(token: string, modelId: string): ContinueChatController {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const continueInAccount = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { chatId } = await forkSharedChat(token, modelId);
      router.push(`/chat/${chatId}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The chat could not be copied.');
      setBusy(false);
    }
  }, [busy, modelId, router, token]);

  return { busy, continueInAccount, error };
}
