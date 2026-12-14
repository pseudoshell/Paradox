'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Monitor,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCloudCredentials } from '@/hooks/use-cloud-credentials';
import { getCurrentUserEmail } from '@/lib/auth/actions';
import { useComputerStatus } from '@/hooks/use-computer-status';
import { RemoveComputerKeyDialog } from './RemoveComputerKeyDialog';
import {
  COMPUTER_TEMPLATES,
  COMPUTER_TEMPLATE_SCOPE_PREFIX,
  DEFAULT_COMPUTER_TEMPLATE,
  templateOfScopes,
  type ComputerTemplate,
} from '@/lib/sandbox/templates';
import { machineStateLabel } from '@/lib/sandbox/states';
import { cn } from '@/lib/utils';
import {
  SettingsGroup,
  SettingsRow,
  SettingsSection,
  SettingsStack,
  settingsFieldClass,
} from '../modal/settings-primitives';

const COMPUTER_PURPOSE = 'computer-provider-key' as const;

const TEMPLATE_COPY: Record<ComputerTemplate, { label: string; hint: string }> = {
  'agent-browser': {
    label: 'Linux',
    hint: 'Debian with Node, Python, Go, Docker and a Chromium desktop. The tested default.',
  },
  android: {
    label: 'Android 14',
    hint: 'Linux with Android 14 in a container, adb inside, and a phone on the desktop.',
  },
  omarchy: {
    label: 'Omarchy desktop',
    hint: 'Arch Linux with the Omarchy Hyprland desktop. Install tooling yourself.',
  },
};

const TEMPLATE_OPTIONS = COMPUTER_TEMPLATES.map((id) => ({ id, ...TEMPLATE_COPY[id] }));

function savedOn(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function accountLine(
  account: ReturnType<typeof useComputerStatus>['status'],
  isChecking: boolean,
  hasKey: boolean,
): string {
  if (!hasKey) return 'Not connected';
  if (isChecking && !account) return 'Checking…';
  if (account?.error) return account.error;
  const machines = account?.machines ?? [];
  if (machines.length === 0) return 'No machine yet';
  const ceiling = account?.maxMachines ? ` of ${account.maxMachines}` : '';
  const state = machines[0]?.state ? ` · ${machineStateLabel(machines[0].state)}` : '';
  return `${machines.length}${ceiling} machine${machines.length === 1 ? '' : 's'}${state}`;
}

/**
 * The computer a workspace brings itself. Its own Instabox key means its own
 * machine, in its own account, on its own plan — so it is a settings tab of its
 * own, laid out in the same rows, groups and labels as the rest of settings.
 */
export function ComputerTab() {
  const {
    clearError,
    create,
    credentials,
    error,
    isLoading,
    pendingAction,
    refresh,
    revoke,
    rotate,
  } = useCloudCredentials();
  const [template, setTemplate] = useState<ComputerTemplate>(DEFAULT_COMPUTER_TEMPLATE);
  const [label, setLabel] = useState('');
  const [secret, setSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [showsReplace, setShowsReplace] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [signedInAs, setSignedInAs] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getCurrentUserEmail()
      .then((email) => { if (alive) setSignedInAs(email); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const active = useMemo(
    () => credentials.find(
      (credential) => credential.purpose === COMPUTER_PURPOSE && credential.status === 'active',
    ) ?? null,
    [credentials],
  );
  // The client's credential list paints from a cache; the status endpoint asks
  // the server. Either one knowing about a key means there is one, so a stale
  // list can never make a saved key look absent.
  const { forget, isChecking, refresh: refreshStatus, status: account } = useComputerStatus();
  const storedCredential = active ?? account?.credential ?? null;
  const credentialId = storedCredential?.id ?? null;
  const activeTemplate = templateOfScopes(storedCredential?.scopes);
  const hasKey = Boolean(storedCredential);
  const isPending = pendingAction !== null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSuccessMessage(null);
    clearError();
    try {
      if (credentialId) {
        await rotate(credentialId, { purpose: COMPUTER_PURPOSE, secret });
        setSuccessMessage('Key replaced.');
        setShowsReplace(false);
      } else {
        await create({
          label: label.trim() || 'Instabox key',
          provider: 'instabox',
          purpose: COMPUTER_PURPOSE,
          scopes: [`${COMPUTER_TEMPLATE_SCOPE_PREFIX}${template}`],
          secret,
        });
        setSuccessMessage('Instabox connected.');
      }
      setLabel('');
      setSecret('');
      setShowSecret(false);
      void refreshStatus();
    } catch {
      // The hook exposes only the sanitized server error.
    }
  };

  const handleRemove = async () => {
    if (!credentialId) return;
    setSuccessMessage(null);
    clearError();
    try {
      await revoke(credentialId);
      setConfirmRemove(false);
      setSuccessMessage('Key removed.');
      forget();
    } catch {
      // The hook exposes only the sanitized server error.
    }
  };

  const templateLabel = TEMPLATE_COPY[activeTemplate].label;
  // The credential list paints from a client cache and revalidates behind it.
  // Until that first read lands, "not connected" is a guess we must not make:
  // it flashes the connect form at someone who already has a key saved.
  const isResolving = isLoading && !hasKey && !account;
  const statusCopy = isResolving
    ? 'Looking…'
    : accountLine(account, isChecking && !account, hasKey);

  const keyField = (
    <span className="relative flex w-[248px] items-center">
      <Input
        type={showSecret ? 'text' : 'password'}
        value={secret}
        onChange={(event) => setSecret(event.target.value)}
        autoComplete="off"
        disabled={isPending}
        required
        placeholder="ibk_…"
        className={cn(settingsFieldClass, 'pr-9 font-mono text-[12px]')}
      />
      <button
        type="button"
        onClick={() => setShowSecret((visible) => !visible)}
        className="absolute right-2.5 text-muted-foreground transition-colors hover:text-foreground"
        aria-label={showSecret ? 'Hide API key' : 'Show API key'}
      >
        {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
    </span>
  );

  return (
    <SettingsStack>
      <SettingsSection title="Computer">
        <SettingsGroup>
          <SettingsRow icon={Monitor} label="Machine">
            <span className="text-right text-[12px] text-foreground/60">
              {isResolving ? 'Looking…' : hasKey ? templateLabel : 'Not connected'}
            </span>
          </SettingsRow>
          <SettingsRow icon={HardDrive} label="Instabox account">
            <span
              className={cn(
                'max-w-[240px] truncate text-right text-[12px]',
                account?.error ? 'text-red-600 dark:text-red-300' : 'text-foreground/60',
              )}
              title={account?.error ?? statusCopy}
            >
              {statusCopy}
            </span>
            {hasKey && (
              <button
                type="button"
                onClick={() => void refreshStatus()}
                disabled={isChecking}
                className="h-7 shrink-0 cursor-pointer rounded-full bg-foreground/[0.06] px-3 text-[11px] font-medium text-foreground transition-colors hover:bg-foreground/[0.1] disabled:opacity-50"
              >
                Check
              </button>
            )}
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      {isResolving ? (
        <SettingsSection title="Instabox key">
          <SettingsGroup>
            <SettingsRow icon={KeyRound} label="Saved key">
              <span className="text-right text-[12px] text-foreground/50">
                Looking for a saved key…
              </span>
            </SettingsRow>
          </SettingsGroup>
        </SettingsSection>
      ) : hasKey ? (
        <SettingsSection title="Instabox key">
          <SettingsGroup>
            <SettingsRow icon={KeyRound} label="Saved key">
              <span className="truncate font-mono text-[12px] text-foreground/60">
                {storedCredential?.label} · {storedCredential?.hint ?? 'key saved'}
              </span>
            </SettingsRow>
            <SettingsRow icon={CalendarDays} label="Added">
              <span className="text-[12px] text-foreground/60">{savedOn(storedCredential?.createdAt ?? '')}</span>
            </SettingsRow>
            <SettingsRow icon={RefreshCw} label="Replace">
              <button
                type="button"
                onClick={() => {
                  setShowsReplace((visible) => !visible);
                  setSuccessMessage(null);
                }}
                className="h-8 cursor-pointer rounded-full bg-foreground/[0.06] px-3.5 text-[12px] font-medium text-foreground transition-colors hover:bg-foreground/[0.1]"
              >
                {showsReplace ? 'Cancel' : 'Paste a new key'}
              </button>
            </SettingsRow>
            <SettingsRow icon={Trash2} label="Remove">
              <button
                type="button"
                onClick={() => setConfirmRemove(true)}
                disabled={isPending}
                className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-red-500/10 px-3.5 text-[12px] font-medium text-red-600 transition-colors hover:bg-red-500/15 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-500/20"
                aria-label="Remove the Instabox key"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove key
              </button>
            </SettingsRow>
          </SettingsGroup>

          {showsReplace && (
            <form onSubmit={handleSubmit} className="mt-2">
              <SettingsGroup>
                <SettingsRow icon={KeyRound} label="New key">
                  {keyField}
                </SettingsRow>
              </SettingsGroup>
              <div className="mt-2 flex items-center justify-between gap-3">
                <p className="text-[13px] leading-[19px] text-foreground/60">
                  The machine type stays {templateLabel}. Remove the key first to change it.
                </p>
                <Button
                  type="submit"
                  disabled={isPending || secret.length === 0}
                  className="h-8 shrink-0 rounded-full px-3.5 text-[12px]"
                >
                  {pendingAction === 'rotate' ? 'Saving…' : 'Replace key'}
                </Button>
              </div>
            </form>
          )}
        </SettingsSection>
      ) : (
        <SettingsSection title="Connect Instabox">
          <form onSubmit={handleSubmit}>
            <SettingsGroup>
              <SettingsRow icon={Monitor} label="Machine">
                <Select
                  value={template}
                  onValueChange={(value) => setTemplate(value as ComputerTemplate)}
                  disabled={isPending}
                >
                  <SelectTrigger className={cn(settingsFieldClass, 'h-8 w-[190px] text-[12px]')}>
                    <SelectValue placeholder="Choose a machine" />
                  </SelectTrigger>
                  <SelectContent>
                    {TEMPLATE_OPTIONS.map((option) => (
                      <SelectItem key={option.id} value={option.id}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SettingsRow>
              <SettingsRow icon={KeyRound} label="API key">
                {keyField}
              </SettingsRow>
            </SettingsGroup>
            <div className="mt-2 flex items-start justify-between gap-3">
              <p className="text-[13px] leading-[19px] text-foreground/60">
                {TEMPLATE_COPY[template].hint}
                {signedInAs ? (
                  <span className="mt-1 block text-foreground/45">
                    No key is saved for this workspace. Signed in as {signedInAs}.
                  </span>
                ) : null}
              </p>
              <Button
                type="submit"
                disabled={isPending || secret.length === 0}
                className="h-8 shrink-0 rounded-full px-3.5 text-[12px]"
              >
                {pendingAction === 'create' ? 'Connecting…' : 'Connect'}
              </Button>
            </div>
          </form>
        </SettingsSection>
      )}

      {(error || successMessage) && (
        <div
          role={error ? 'alert' : 'status'}
          className={cn(
            'rounded-xl px-3.5 py-2.5 text-[12px] leading-[18px]',
            error
              ? 'bg-red-500/[0.08] text-red-700 dark:text-red-300'
              : 'bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300',
          )}
        >
          {error ?? successMessage}
        </div>
      )}

      <div className="space-y-1.5">
        <p className="text-[13px] leading-[20px] text-foreground/70">
          Your machine is created in your Instabox account. No other workspace can
          reach it.
        </p>
        <p className="text-[13px] leading-[20px] text-foreground/60">
          The key needs the machines read, write and delete scopes. If Instabox
          refuses a machine, its own reason shows up here and in the chat.
        </p>
      </div>

      <RemoveComputerKeyDialog
        busy={isPending}
        isOpen={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={() => void handleRemove()}
      />
    </SettingsStack>
  );
}
