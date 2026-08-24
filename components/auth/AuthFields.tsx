"use client";

import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const AUTH_INPUT_CLASS =
  'h-10 w-full rounded-[8px] border border-zinc-300/80 bg-white text-sm text-zinc-900 '
  + 'shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[border-color,box-shadow] duration-200 '
  + 'placeholder:text-zinc-400 '
  + 'hover:border-zinc-400/70 '
  + 'focus-visible:border-blue-500/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/20 focus-visible:ring-offset-0 '
  + 'dark:border-transparent dark:bg-white/[0.05] dark:text-zinc-100 dark:shadow-none '
  + 'dark:placeholder:text-zinc-500 '
  + 'dark:hover:bg-white/[0.08] '
  + 'dark:focus-visible:border-blue-500/80 dark:focus-visible:ring-blue-500/25 dark:focus-visible:bg-transparent';

export function EmailField({
  defaultValue,
  autoComplete = 'email',
}: {
  defaultValue?: string;
  autoComplete?: string;
}) {
  return (
    <div>
      <Label htmlFor="email" className="sr-only">Email address</Label>
      <Input
        id="email"
        name="email"
        type="email"
        inputMode="email"
        autoComplete={autoComplete}
        maxLength={254}
        placeholder="Email"
        defaultValue={defaultValue}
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
        <Input
          id={name}
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          minLength={autoComplete === 'new-password' ? 8 : 1}
          maxLength={128}
          placeholder={label}
          className={`${AUTH_INPUT_CLASS} pr-9`}
          required
        />
        <button
          type="button"
          onClick={() => setVisible(previous => !previous)}
          onMouseDown={event => event.preventDefault()}
          tabIndex={-1}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
        >
          {visible ? <EyeOff className="h-[15px] w-[15px]" /> : <Eye className="h-[15px] w-[15px]" />}
        </button>
      </div>
      {hint ? (
        <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
