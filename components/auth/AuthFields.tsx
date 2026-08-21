import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function EmailField() {
  return (
    <div className="space-y-2">
      <Label htmlFor="email">Email address</Label>
      <Input
        id="email"
        name="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        maxLength={254}
        placeholder="you@example.com"
        className="h-11 rounded-xl"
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
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={name}>{label}</Label>
        {hint ? (
          <span className="text-[11px] text-muted-foreground">{hint}</span>
        ) : null}
      </div>
      <Input
        id={name}
        name={name}
        type="password"
        autoComplete={autoComplete}
        minLength={autoComplete === 'new-password' ? 8 : 1}
        maxLength={128}
        className="h-11 rounded-xl"
        required
      />
    </div>
  );
}
