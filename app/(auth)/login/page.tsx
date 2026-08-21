import Link from 'next/link';
import { EmailField, PasswordField } from '@/components/auth/AuthFields';
import { AuthNotice } from '@/components/auth/AuthNotice';
import { AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';
import { signInAction } from '@/lib/auth/actions';
import { resolveSafeReturnPath } from '@/lib/auth/http';

interface LoginPageProps {
  searchParams: Promise<{
    error?: string;
    next?: string;
    status?: string;
  }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const next = resolveSafeReturnPath(params.next ?? null);

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in to continue to your chats, research, and artifacts."
      footer={
        <>
          New to Paradox?{' '}
          <Link href="/signup" className="font-medium text-foreground hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <AuthNotice error={params.error} status={params.status} />
      <form action={signInAction} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <EmailField />
        <div>
          <PasswordField autoComplete="current-password" />
          <div className="mt-2 text-right">
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Forgot password?
            </Link>
          </div>
        </div>
        <Button type="submit" className="h-11 w-full rounded-xl">
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}
