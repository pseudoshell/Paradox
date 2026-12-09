'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Globe, Link2, Loader2, RefreshCw, ShieldOff } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useCustomToast } from '@/components/ui/custom-toast';
import { shareUrlFor } from '@/lib/sharing/client';
import { cn } from '@/lib/utils';
import { useChatShare } from './use-chat-share';

interface ShareChatDialogProps {
  chatId: string | null;
  isOpen: boolean;
  onClose: () => void;
}

const actionButtonClass =
  'inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium transition-[opacity,background-color] disabled:cursor-not-allowed disabled:opacity-60';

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

  const copyLink = useCallback(async () => {
    if (!status.token) return;
    try {
      await navigator.clipboard.writeText(shareUrlFor(status.token));
      setCopied(true);
      showToast({ message: 'Link copied', type: 'success' });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast({ message: 'The link could not be copied.', type: 'error' });
    }
  }, [showToast, status.token]);

  const createLink = useCallback(async () => {
    const next = await publish();
    if (next?.token) {
      try {
        await navigator.clipboard.writeText(shareUrlFor(next.token));
        setCopied(true);
        showToast({ message: 'Public link created and copied', type: 'success' });
      } catch {
        showToast({ message: 'Public link created', type: 'success' });
      }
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

  const publishedAt = status.publishedAt ? new Date(status.publishedAt) : null;

  return (
    <Dialog open={isOpen} onOpenChange={open => (!open ? onClose() : undefined)}>
      <DialogContent className="max-w-md gap-0 overflow-hidden rounded-3xl border border-white/[0.08] bg-[hsl(var(--surface-raised))] p-0">
        <DialogHeader className="space-y-2 px-6 pb-4 pt-6 text-left">
          <DialogTitle className="flex items-center gap-2 text-lg font-semibold">
            <Globe className="size-4" />
            Share this chat
          </DialogTitle>
          <DialogDescription className="text-sm leading-6 text-muted-foreground">
            Anyone with the link can read a snapshot of this conversation. Your files and
            attachments are never included, and turning sharing off kills the link immediately.
          </DialogDescription>
        </DialogHeader>

        <div className="px-6 pb-6">
          {loading && !status.published && (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Checking sharing status
            </div>
          )}

          {!loading && !status.published && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4 text-sm leading-6 text-muted-foreground">
                This chat is private. Publishing creates a link that anyone can open without an
                account — and anyone who opens it can copy it into their own account and keep it.
              </div>
              <button
                type="button"
                onClick={createLink}
                disabled={busy}
                className={cn(actionButtonClass, 'w-full bg-foreground text-background hover:opacity-90')}
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
                Create public link
              </button>
            </div>
          )}

          {status.published && status.token && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] py-1 pl-4 pr-1">
                <input
                  readOnly
                  value={shareUrlFor(status.token)}
                  aria-label="Public link"
                  onFocus={event => event.currentTarget.select()}
                  className="min-w-0 flex-1 bg-transparent text-xs text-foreground/80 outline-none"
                />
                <button
                  type="button"
                  onClick={copyLink}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90"
                >
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>

              <dl className="grid grid-cols-3 gap-2 text-center">
                {[
                  { label: 'Messages', value: String(status.messageCount) },
                  { label: 'Views', value: String(status.viewCount) },
                  {
                    label: 'Updated',
                    value: status.snapshotUpdatedAt
                      ? new Date(status.snapshotUpdatedAt).toLocaleDateString()
                      : '—',
                  },
                ].map(item => (
                  <div
                    key={item.label}
                    className="rounded-2xl border border-white/[0.06] bg-white/[0.02] px-2 py-3"
                  >
                    <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      {item.label}
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-foreground">{item.value}</dd>
                  </div>
                ))}
              </dl>

              <p className="text-xs leading-5 text-muted-foreground">
                {publishedAt
                  ? `Published ${publishedAt.toLocaleDateString()}. `
                  : ''}
                Messages you add later stay private until you update the snapshot.
              </p>

              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={updateSnapshot}
                  disabled={busy}
                  className={cn(
                    actionButtonClass,
                    'flex-1 border border-white/[0.08] bg-white/[0.03] text-foreground hover:bg-white/[0.06]',
                  )}
                >
                  <RefreshCw className={cn('size-4', busy && 'animate-spin')} />
                  Update snapshot
                </button>
                <button
                  type="button"
                  onClick={copyLink}
                  className={cn(actionButtonClass, 'flex-1 bg-foreground text-background hover:opacity-90')}
                >
                  <Copy className="size-4" />
                  Copy link
                </button>
              </div>

              {confirmingRevoke ? (
                <div className="rounded-2xl border border-red-500/25 bg-red-500/[0.06] p-4">
                  <p className="text-sm leading-6 text-foreground">
                    The link stops working for everyone immediately. Chats other people already
                    continued into their own account stay with them.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={turnOff}
                      disabled={busy}
                      className={cn(actionButtonClass, 'flex-1 bg-red-500 text-white hover:opacity-90')}
                    >
                      {busy ? <Loader2 className="size-4 animate-spin" /> : <ShieldOff className="size-4" />}
                      Turn off sharing
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingRevoke(false)}
                      className={cn(
                        actionButtonClass,
                        'border border-white/[0.08] px-4 text-foreground hover:bg-white/[0.06]',
                      )}
                    >
                      Keep it on
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingRevoke(true)}
                  className="inline-flex h-8 items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  <ShieldOff className="size-3.5" />
                  Turn off sharing
                </button>
              )}
            </div>
          )}

          {error && (
            <p role="alert" className="mt-4 text-xs text-red-400">
              {error}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
