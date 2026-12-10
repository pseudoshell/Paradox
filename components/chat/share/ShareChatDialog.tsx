'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, ShieldAlert, ShieldOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import {
  IntegrationDialogContent,
  IntegrationDialogFooter,
  IntegrationDialogHeader,
  integrationDialogPanelClass,
} from '@/components/chat/integrations/IntegrationDialogContent';
import { Spinner } from '@/components/ui/Spinner';
import { useCustomToast } from '@/components/ui/custom-toast';
import { cn } from '@/lib/utils';
import { useChatShare } from './use-chat-share';

interface ShareChatDialogProps {
  chatId: string | null;
  isOpen: boolean;
  onClose: () => void;
}

const ghostButtonClass =
  'inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-black/[0.04] px-4 text-xs font-medium text-zinc-700 hover:bg-black/[0.07] dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:bg-white/[0.07] cursor-pointer disabled:opacity-60 [&_svg]:shrink-0 max-sm:h-12 max-sm:text-[13px] max-sm:w-full';

const primaryButtonClass =
  'inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-zinc-900 px-5 text-xs font-medium text-white shadow-none hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 cursor-pointer disabled:opacity-70 [&_svg]:shrink-0 max-sm:h-12 max-sm:text-[13px] max-sm:w-full';

const quietButtonClass =
  'inline-flex h-9 items-center gap-1.5 whitespace-nowrap px-1 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 cursor-pointer max-sm:h-11 max-sm:text-[13px] max-sm:w-full max-sm:justify-center max-sm:rounded-full max-sm:bg-black/[0.04] max-sm:px-4 dark:max-sm:bg-white/[0.04]';

const stackedFooterClass = 'max-sm:flex-col-reverse max-sm:items-stretch max-sm:gap-2';
const publishedFooterClass = 'max-sm:flex-col max-sm:items-stretch max-sm:gap-2';

export function ShareChatDialog({ chatId, isOpen, onClose }: ShareChatDialogProps) {
  const { showToast } = useCustomToast();
  const { busy, error, load, loading, publish, refresh, revoke, status } = useChatShare(
    chatId,
    isOpen,
  );
  const [copied, setCopied] = useState(false);
  const [confirmingRevoke, setConfirmingRevoke] = useState(false);

  useEffect(() => {
    if (isOpen) void load();
  }, [isOpen, load]);

  const publicUrl = status.url ?? '';

  const copyLink = useCallback(async () => {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      showToast({ message: 'Link copied', type: 'success' });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast({ message: 'The link could not be copied.', type: 'error' });
    }
  }, [publicUrl, showToast]);

  const createLink = useCallback(async () => {
    const next = await publish();
    if (!next?.url) return;
    try {
      await navigator.clipboard.writeText(next.url);
      setCopied(true);
      showToast({ message: 'Public link created and copied', type: 'success' });
    } catch {
      showToast({ message: 'Public link created', type: 'success' });
    }
  }, [publish, showToast]);

  const updateSnapshot = useCallback(async () => {
    const next = await refresh();
    if (next) showToast({ message: 'Snapshot updated with the latest messages', type: 'success' });
  }, [refresh, showToast]);

  const turnOff = useCallback(async () => {
    const next = await revoke();
    if (next) {
      setConfirmingRevoke(false);
      showToast({ message: 'Sharing turned off. The link no longer works.', type: 'info' });
    }
  }, [revoke, showToast]);

  const published = status.published && Boolean(status.token);

  return (
    <Dialog open={isOpen} onOpenChange={open => (!open ? onClose() : undefined)}>
      <IntegrationDialogContent className={integrationDialogPanelClass}>
        <IntegrationDialogHeader
          title="Share this conversation"
          description="Anyone with the link can read it"
          onClose={onClose}
          closeLabel="Close share dialog"
        />

        <div className="space-y-3 px-5 pb-6 sm:px-7">
          {loading && !published && (
            <div className="flex items-center gap-2.5 text-sm text-zinc-500 dark:text-zinc-400">
              <Spinner className="!h-4 !w-4" />
              Checking sharing status
            </div>
          )}

          {!loading && !published && !confirmingRevoke && (
            <div className="flex items-start gap-2.5 rounded-2xl bg-amber-500/[0.07] p-3.5 text-[13px] leading-relaxed text-zinc-600 dark:bg-white/[0.04] dark:text-zinc-300">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500/80" />
              <span>
                Includes the images and files in this chat. Anyone with the link can continue it
                in their own account.
              </span>
            </div>
          )}

          {published && !confirmingRevoke && (
            <>
              <div className="flex h-12 items-center gap-2 rounded-full bg-black/[0.04] pl-5 pr-1.5 dark:bg-white/[0.04]">
                <span className="min-w-0 flex-1 truncate text-[13px] text-zinc-500 dark:text-zinc-400">
                  {publicUrl}
                </span>
                <button
                  type="button"
                  onClick={copyLink}
                  aria-label={copied ? 'Link copied' : 'Copy link'}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/[0.06] text-zinc-700 transition-colors hover:bg-black/[0.1] dark:bg-white/[0.07] dark:text-zinc-200 dark:hover:bg-white/[0.12]"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
              <p className="px-1 text-[13px] leading-5 text-zinc-500 dark:text-zinc-400">
                {`${status.messageCount} ${status.messageCount === 1 ? 'message' : 'messages'}`}
                <span aria-hidden="true"> · </span>
                {`${status.viewCount} ${status.viewCount === 1 ? 'view' : 'views'}`}
                {status.snapshotUpdatedAt ? (
                  <>
                    <span aria-hidden="true"> · </span>
                    {`updated ${new Date(status.snapshotUpdatedAt).toLocaleDateString()}`}
                  </>
                ) : null}
                <br />
                New messages stay private until you update.
              </p>
            </>
          )}

          {confirmingRevoke && (
            <div className="flex items-start gap-2.5 rounded-2xl bg-red-500/[0.07] p-3.5 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300">
              <ShieldOff className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
              <span>
                The link stops working for everyone. Anyone who already continued it keeps their copy.
              </span>
            </div>
          )}

          {error && (
            <p role="alert" className="px-1 text-xs text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>

        <IntegrationDialogFooter
          className={cn(
            'px-5 pb-5 sm:px-7 sm:pb-6',
            published && !confirmingRevoke ? publishedFooterClass : stackedFooterClass,
          )}
        >
          {confirmingRevoke ? (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setConfirmingRevoke(false)}
                disabled={busy}
                className="inline-flex h-9 items-center justify-center whitespace-nowrap rounded-full px-4 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200 cursor-pointer max-sm:h-11 max-sm:text-[13px] max-sm:w-full"
              >
                Keep it on
              </Button>
              <Button
                type="button"
                onClick={turnOff}
                disabled={busy}
                className="inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-red-500 px-5 text-xs font-medium text-white shadow-none hover:bg-red-600 cursor-pointer disabled:opacity-70 max-sm:h-12 max-sm:text-[13px] max-sm:w-full"
              >
                {busy ? <Spinner className="!h-3.5 !w-3.5 text-white" /> : <ShieldOff className="h-3.5 w-3.5" />}
                Turn off sharing
              </Button>
            </>
          ) : published ? (
            <>
              <button
                type="button"
                onClick={() => setConfirmingRevoke(true)}
                className={cn(quietButtonClass, 'max-sm:order-2')}
              >
                <ShieldOff className="h-3.5 w-3.5" />
                Turn off
              </button>
              <span className="hidden flex-1 sm:block" />
              <div className="flex items-center gap-2 max-sm:order-1 max-sm:w-full max-sm:[&>*]:flex-1 max-[359px]:flex-col max-[359px]:items-stretch max-[359px]:[&>*]:w-full max-[359px]:[&>*]:flex-none sm:contents">
                <Button
                  type="button"
                  onClick={updateSnapshot}
                  disabled={busy}
                  className={ghostButtonClass}
                >
                  {busy ? (
                    <Spinner className="!h-3.5 !w-3.5 text-zinc-600 dark:text-zinc-200" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Update snapshot
                </Button>
                <Button type="button" onClick={copyLink} className={primaryButtonClass}>
                  <Copy className="h-3.5 w-3.5" />
                  Copy link
                </Button>
              </div>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={onClose}
                disabled={busy}
                className="inline-flex h-9 items-center justify-center whitespace-nowrap rounded-full px-4 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200 cursor-pointer max-sm:h-11 max-sm:text-[13px] max-sm:w-full"
              >
                Cancel
              </Button>
              <Button type="button" onClick={createLink} disabled={busy} className={primaryButtonClass}>
                {busy ? <Spinner className="!h-3.5 !w-3.5 text-white dark:text-zinc-950" /> : null}
                Create public link
              </Button>
            </>
          )}
        </IntegrationDialogFooter>
      </IntegrationDialogContent>
    </Dialog>
  );
}
