import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { EmailField, PasswordField } from '@/components/auth/AuthFields';
import { AuthNotice } from '@/components/auth/AuthNotice';
import { AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';
import { signUpAction } from '@/lib/auth/actions';

interface SignupPageProps {
  searchParams: Promise<{ error?: string }>;
}

export default async function SignupPage({ searchParams }: SignupPageProps) {
  const params = await searchParams;

  return (
    <AuthShell
      title="Create your account"
      description="Start with email today. Your workspace is created after confirmation."
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-foreground hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <AuthNotice error={params.error} />
      <form action={signUpAction} className="space-y-3">
        <EmailField />
        <PasswordField
          autoComplete="new-password"
          hint="8–128 characters"
        />
        <PasswordField
          autoComplete="new-password"
          label="Confirm password"
          name="password_confirmation"
        />
        <Button type="submit" className="mt-1 h-11 w-full gap-2 rounded-[12px] text-[15px]">
          Create account
          <ArrowRight className="h-4 w-4" />
        </Button>
      </form>
      <p className="mt-4 text-center text-[11px] leading-5 text-muted-foreground">
        By continuing, you agree to use Paradox responsibly during the private alpha.
      </p>
    </AuthShell>
  );
}
