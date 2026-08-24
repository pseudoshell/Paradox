"use client";

import { useFormStatus } from 'react-dom';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/Spinner';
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
        'liquid-glass-dock mt-3 h-10 w-full gap-2 rounded-[8px] text-[13px] font-medium '
        + 'text-zinc-900 dark:text-zinc-100',
        'disabled:opacity-60',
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
