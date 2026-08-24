"use client";

import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const AUTH_INPUT_CLASS =
  'h-10 w-full rounded-[10px] border border-zinc-200 bg-white text-sm text-zinc-900 '
  + 'shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[border-color,box-shadow,background-color] duration-200 '
  + 'placeholder:text-zinc-400 '
  + 'hover:border-zinc-300 '
  + 'focus-visible:border-zinc-400 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-zinc-400/10 '
  + 'dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-zinc-100 dark:shadow-none '
  + 'dark:placeholder:text-zinc-500 '
  + 'dark:hover:border-white/[0.14] dark:hover:bg-white/[0.06] '
  + 'dark:focus-visible:border-white/[0.22] dark:focus-visible:ring-white/[0.07]';

const AUTH_INPUT_CLASS =
  'h-10 w-full rounded-[10px] border border-zinc-200 bg-white text-sm text-zinc-900 '
  + 'shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[border-color,box-shadow,background-color] duration-200 '
  + 'placeholder:text-zinc-400 '
  + 'hover:border-zinc-300 '
  + 'focus-visible:border-zinc-400 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-zinc-400/10 '
  + 'dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-zinc-100 dark:shadow-none '
  + 'dark:placeholder:text-zinc-500 '
  + 'dark:hover:border-white/[0.14] dark:hover:bg-white/[0.06] '
  + 'dark:focus-visible:border-white/[0.22] dark:focus-visible:ring-white/[0.07]';

export function EmailField() {
  return (
    <div>
      <Label htmlFor="email" className="sr-only">Email address</Label>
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
