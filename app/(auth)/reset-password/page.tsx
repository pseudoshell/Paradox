import { redirect } from 'next/navigation';
import { PasswordField } from '@/components/auth/AuthFields';
import { AuthNotice } from '@/components/auth/AuthNotice';
import { AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';
import { updatePasswordAction } from '@/lib/auth/actions';
import { requireServerIdentity } from '@/lib/auth/server';

interface ResetPasswordPageProps {
  searchParams: Promise<{ error?: string }>;
}

export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  const params = await searchParams;

  try {
    await requireServerIdentity();
  } catch {
    redirect('/forgot-password?error=session_expired');
  }

  return (
    <AuthShell
      title="Choose a new password"
      description="Use a password you haven’t used for this account before."
    >
      <AuthNotice error={params.error} />
      <form action={updatePasswordAction} className="space-y-4">
        <PasswordField
          autoComplete="new-password"
          label="New password"
          hint="8–128 characters"
        />
        <PasswordField
          autoComplete="new-password"
          label="Confirm new password"
          name="password_confirmation"
        />
        <Button type="submit" className="h-11 w-full rounded-xl">
          Update password
        </Button>
      </form>
    </AuthShell>
  );
}
