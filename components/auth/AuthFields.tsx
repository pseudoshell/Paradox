"use client";

import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const AUTH_INPUT_CLASS =
  'h-11 rounded-[12px] border-foreground/[0.09] bg-foreground/[0.04] pl-10 text-[15px] '
  + 'focus-visible:ring-2 focus-visible:ring-foreground/[0.14] dark:border-white/[0.08] dark:bg-white/[0.03]';

function FieldIcon({ children }: { children: React.ReactNode }) {
  return (
    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground">
      {children}
    </span>
  );
}

export function EmailField() {
  return (
    <div className="relative">
      <Label htmlFor="email" className="sr-only">Email address</Label>
      <FieldIcon><Mail className="h-4 w-4" /></FieldIcon>
      <Input
        id="email"
        name="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        maxLength={254}
        placeholder="Email"
        className={AUTH_INPUT_CLASS}
        required
      />
    </div>
  );
}

export function PasswordField({
  autoComplete,
  hint,
  label = 'Password',
  name = 'password',
}: {
  autoComplete: 'current-password' | 'new-password';
  hint?: string;
  label?: string;
  name?: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <div className="relative">
        <Label htmlFor={name} className="sr-only">{label}</Label>
        <FieldIcon><Lock className="h-4 w-4" /></FieldIcon>
        <Input
          id={name}
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          minLength={autoComplete === 'new-password' ? 8 : 1}
          maxLength={128}
          placeholder={label}
          className={`${AUTH_INPUT_CLASS} pr-10`}
          required
        />
        <button
          type="button"
          onClick={() => setVisible(previous => !previous)}
          onMouseDown={event => event.preventDefault()}
          tabIndex={-1}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {hint ? (
        <p className="mt-1.5 pl-1 text-[11px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
