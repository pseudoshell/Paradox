"use client";

import { useFormStatus } from 'react-dom';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/Spinner';
import { AUTH_ELEVATED_BUTTON_CLASS } from './auth-button-styles';
import { cn } from '@/lib/utils';

interface AuthSubmitButtonProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Form-status-aware submit button for server-action auth forms.
 * Shows the app spinner and mutes itself while submission is in flight.
 */
export function AuthSubmitButton({ children, className }: AuthSubmitButtonProps) {
  const { pending } = useFormStatus();

  return (
    <Button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className={cn(
        AUTH_ELEVATED_BUTTON_CLASS,
        'mt-3 h-10',
        className,
      )}
    >
      {pending ? (
        <span className="flex h-4 w-4 items-center justify-center [&_svg]:!h-4 [&_svg]:!w-4">
          <Spinner />
        </span>
      ) : null}
      {children}
    </Button>
  );
}
