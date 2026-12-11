'use client';

import { useCallback, useState } from 'react';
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
import { revokeOtherSessions } from '@/lib/account/client';

const primaryButtonClass =
  'inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-zinc-900 px-5 text-xs font-medium text-white shadow-none hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 cursor-pointer disabled:opacity-70 max-sm:h-12 max-sm:text-[13px] max-sm:w-full';

const quietButtonClass =
  'inline-flex h-9 items-center justify-center whitespace-nowrap rounded-full px-4 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200 cursor-pointer max-sm:h-11 max-sm:text-[13px] max-sm:w-full';

interface SignOutEverywhereDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SignOutEverywhereDialog({ isOpen, onClose }: SignOutEverywhereDialogProps) {
  const { showToast } = useCustomToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = useCallback(() => {
    if (busy) return;
    setError(null);
    onClose();
  }, [busy, onClose]);

  const confirm = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await revokeOtherSessions();
      showToast({ message: 'Signed out on every other device.', type: 'success' });
      setBusy(false);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Other sessions could not be ended.');
      setBusy(false);
    }
  }, [onClose, showToast]);

  return (
    <Dialog open={isOpen} onOpenChange={open => (!open ? close() : undefined)}>
      <IntegrationDialogContent className={integrationDialogPanelClass}>
        <IntegrationDialogHeader
          title="Sign out everywhere"
          description="Ends every other signed-in browser and device."
          onClose={close}
          closeLabel="Close sign out dialog"
        />

        <p className="px-5 pb-2 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300 sm:px-7">
          This browser stays signed in. Any other browser or device using your account has to
          sign in again.
        </p>

        {error ? (
          <p role="alert" className="px-5 pb-2 text-[12px] text-red-600 dark:text-red-400 sm:px-7">
            {error}
          </p>
        ) : null}

        <IntegrationDialogFooter className="px-5 pb-5 pt-2 sm:px-7 sm:pb-6 max-sm:flex-col-reverse max-sm:items-stretch max-sm:gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={close}
            disabled={busy}
            className={quietButtonClass}
          >
            Keep them signed in
          </Button>
          <Button type="button" onClick={confirm} disabled={busy} className={primaryButtonClass}>
            {busy ? <Spinner className="!h-3.5 !w-3.5" /> : null}
            Sign out everywhere
          </Button>
        </IntegrationDialogFooter>
      </IntegrationDialogContent>
    </Dialog>
  );
}
