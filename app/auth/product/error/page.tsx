// Nonce-based CSP requires a request-scoped document, so this page cannot
// be prerendered without losing the nonce on its scripts.
export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { CircleAlert } from 'lucide-react';
import { AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';

export default function ProductAuthErrorPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-zinc-50 px-4 py-10 dark:bg-zinc-950">
      <AuthShell
        title="Authentication link unavailable"
        description="This link is invalid, expired, or has already been used. Start the flow again to receive a fresh link."
      >
        <div className="flex flex-col items-center text-center">
          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-700 dark:text-red-300">
            <CircleAlert className="h-5 w-5" />
          </div>
          <Button asChild className="h-11 w-full rounded-xl">
            <Link href="/login">Return to sign in</Link>
          </Button>
        </div>
      </AuthShell>
    </main>
  );
}
