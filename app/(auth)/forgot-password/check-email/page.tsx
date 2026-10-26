// Nonce-based CSP requires a request-scoped document, so this page cannot
// be prerendered without losing the nonce on its scripts.
export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { MailCheck } from 'lucide-react';
import { AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';

export default function RecoveryCheckEmailPage() {
  return (
    <AuthShell
      title="Check your email"
      description="If an account exists for that address, a password recovery link is on its way."
    >
      <div className="flex flex-col items-center text-center">
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-500/10 text-cyan-700 dark:text-cyan-300">
          <MailCheck className="h-5 w-5" />
        </div>
        <p className="mb-5 text-xs leading-5 text-muted-foreground">
          The message may take a minute. Check spam before requesting another link.
        </p>
        <Button asChild variant="outline" className="h-10 w-full rounded-[8px] text-[13px] font-medium">
          <Link href="/login">Return to sign in</Link>
        </Button>
      </div>
    </AuthShell>
  );
}
