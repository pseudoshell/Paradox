'use client';

import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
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
import { getActiveUserId } from '@/lib/auth/client-storage';
import { cn } from '@/lib/utils';
import {
  setModelCredentialPreference,
  useModelCredentialPreference,
} from '@/lib/credentials/model-credential-preferences';
import {
  parseProviderCredentialSelection,
  type ModelCredentialProvider,
} from '@/lib/credentials/provider-selection';
import type {
  CloudCredentialMetadata,
  CloudCredentialPurpose,
} from '@/lib/credentials/client';

interface ProviderOption {
  label: string;
  provider: string;
  purpose: CloudCredentialPurpose;
}

const PROVIDERS: ProviderOption[] = [
  { label: 'Google Gemini', provider: 'google', purpose: 'model-provider-key' },
  { label: 'Mistral', provider: 'mistral', purpose: 'model-provider-key' },
  { label: 'Perplexity', provider: 'perplexity', purpose: 'model-provider-key' },
  { label: 'ZenMux', provider: 'zenmux', purpose: 'model-provider-key' },
  { label: 'Inception Labs', provider: 'inception', purpose: 'model-provider-key' },
  { label: 'NVIDIA Build', provider: 'nvidia', purpose: 'model-provider-key' },
  { label: 'Tavily', provider: 'tavily', purpose: 'search-provider-key' },
  { label: 'Exa', provider: 'exa', purpose: 'search-provider-key' },
  { label: 'Firecrawl', provider: 'firecrawl', purpose: 'search-provider-key' },
];

const MODEL_PROVIDERS = PROVIDERS.filter(
  (provider): provider is ProviderOption & {
    provider: ModelCredentialProvider;
    purpose: 'model-provider-key';
  } => provider.purpose === 'model-provider-key',
);

export function CloudByokTab() {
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
  const [providerId, setProviderId] = useState(PROVIDERS[0].provider);
  const [label, setLabel] = useState('');
  const [secret, setSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [expandedCredentialId, setExpandedCredentialId] =
    useState<string | null>(null);
  const [rotationSecret, setRotationSecret] = useState('');
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const activeUserId = getActiveUserId();
  const selectedProvider = useMemo(
    () => PROVIDERS.find((provider) => provider.provider === providerId)!,
    [providerId],
  );
  const isPending = pendingAction !== null;

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setSuccessMessage(null);
    clearError();
    try {
      await create({
        label: label.trim() || `${selectedProvider.label} key`,
        provider: selectedProvider.provider,
        purpose: selectedProvider.purpose,
        secret,
      });
      setLabel('');
      setSecret('');
      setShowSecret(false);
      setSuccessMessage(`${selectedProvider.label} credential saved.`);
    } catch {
      // The hook exposes only the sanitized server error.
    }
  };

  const handleRotate = async (credential: CloudCredentialMetadata) => {
    setSuccessMessage(null);
    clearError();
    try {
      await rotate(credential.id, {
        purpose: credential.purpose,
        secret: rotationSecret,
      });
      setRotationSecret('');
      setExpandedCredentialId(null);
      setSuccessMessage(`${credential.label} was rotated.`);
    } catch {
      // The hook exposes only the sanitized server error.
    }
  };

  const handleRevoke = async (credential: CloudCredentialMetadata) => {
    setSuccessMessage(null);
    clearError();
    try {
      await revoke(credential.id);
      setConfirmRevokeId(null);
      setExpandedCredentialId(null);
      setSuccessMessage(`${credential.label} was revoked.`);
    } catch {
      // The hook exposes only the sanitized server error.
    }
  };

  return (
    <section className="space-y-6">
      <div className="rounded-[14px] border border-emerald-200/70 bg-emerald-50/60 p-4 dark:border-emerald-500/15 dark:bg-emerald-500/[0.06]">
        <div className="flex gap-3">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <div>
            <h3 className="text-[13px] font-semibold text-zinc-800 dark:text-zinc-100">
              Encrypted cloud credentials
            </h3>
            <p className="mt-1 text-[11px] leading-4 text-zinc-500 dark:text-zinc-400">
              Personal provider keys are encrypted by the Paradox server. Only
              labels, status, and a last-four hint return to this device.
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div>
          <h3 className="text-[13px] font-semibold text-zinc-800 dark:text-zinc-200">
            Model credential source
          </h3>
          <p className="mt-1 text-[11px] leading-4 text-zinc-400 dark:text-zinc-600">
            Choose Paradox-managed access or one encrypted personal key for
            each model provider. Model secrets are never sent from the browser
            during normal chat.
          </p>
        </div>
        <div className="divide-y divide-zinc-200/60 overflow-hidden rounded-[14px] border border-zinc-200/70 dark:divide-white/[0.06] dark:border-white/[0.08]">
          {MODEL_PROVIDERS.map((provider) => (
            <ModelCredentialSourceRow
              key={provider.provider}
              provider={provider}
              credentials={credentials}
              disabled={isLoading || isPending}
              isLoading={isLoading}
              userId={activeUserId}
            />
          ))}
        </div>
      </div>

      <form onSubmit={handleCreate} className="space-y-3">
        <div>
          <h3 className="text-[13px] font-semibold text-zinc-800 dark:text-zinc-200">
            Add personal provider key
          </h3>
          <p className="mt-1 text-[11px] leading-4 text-zinc-400 dark:text-zinc-600">
            Saving is immediate. Select the saved key above to use it.
          </p>
        </div>

        <label className="block space-y-1.5">
          <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
            Provider
          </span>
          <Select
            value={providerId}
            onValueChange={setProviderId}
            disabled={isPending}
          >
            <SelectTrigger className="h-10 w-full rounded-[10px] text-xs">
              <SelectValue placeholder="Select provider" />
            </SelectTrigger>
            <SelectContent className="text-xs">
              {PROVIDERS.map((provider) => (
                <SelectItem key={provider.provider} value={provider.provider}>
                  {provider.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        <label className="block space-y-1.5">
          <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
            Label
          </span>
          <Input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            maxLength={120}
            disabled={isPending}
            placeholder={`${selectedProvider.label} key`}
            className="h-10 rounded-[10px] text-xs"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
            API key
          </span>
          <span className="relative flex items-center">
            <Input
              type={showSecret ? 'text' : 'password'}
              value={secret}
              onChange={(event) => setSecret(event.target.value)}
              autoComplete="off"
              disabled={isPending}
              required
              placeholder="Paste provider key"
              className="h-10 rounded-[10px] pr-10 text-xs"
            />
            <button
              type="button"
              onClick={() => setShowSecret((visible) => !visible)}
              className="absolute right-3 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              aria-label={showSecret ? 'Hide API key' : 'Show API key'}
            >
              {showSecret ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </span>
        </label>

        <Button
          type="submit"
          disabled={isPending || secret.length === 0}
          className="h-9 rounded-full px-4 text-xs"
        >
          <KeyRound className="mr-2 h-3.5 w-3.5" />
          {pendingAction === 'create' ? 'Encrypting…' : 'Save to cloud'}
        </Button>
      </form>

      {(error || successMessage) && (
        <div
          role={error ? 'alert' : 'status'}
          className={cn(
            'rounded-[10px] border px-3 py-2 text-[11px] leading-4',
            error
              ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-500/20 dark:bg-red-500/[0.06] dark:text-red-300'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300',
          )}
        >
          {error ?? successMessage}
        </div>
      )}

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[13px] font-semibold text-zinc-800 dark:text-zinc-200">
              Saved credentials
            </h3>
            <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-600">
              Secret values cannot be viewed after saving.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={isLoading || isPending}
            className="rounded-full p-2 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-40 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
            aria-label="Refresh cloud credentials"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
          </button>
        </div>

        {isLoading ? (
          <div className="rounded-[14px] border border-zinc-200/70 px-4 py-6 text-center text-xs text-zinc-400 dark:border-white/[0.08]">
            Loading credentials…
          </div>
        ) : credentials.length === 0 ? (
          <div className="rounded-[14px] border border-dashed border-zinc-200 px-4 py-6 text-center text-xs text-zinc-400 dark:border-white/[0.09] dark:text-zinc-600">
            No cloud credentials saved yet.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200/60 overflow-hidden rounded-[14px] border border-zinc-200/70 dark:divide-white/[0.06] dark:border-white/[0.08]">
            {credentials.map((credential) => (
              <CredentialRow
                key={credential.id}
                credential={credential}
                expanded={expandedCredentialId === credential.id}
                pendingAction={pendingAction}
                rotationSecret={rotationSecret}
                confirmRevoke={confirmRevokeId === credential.id}
                onToggle={() => {
                  setExpandedCredentialId((current) =>
                    current === credential.id ? null : credential.id,
                  );
                  setRotationSecret('');
                  setConfirmRevokeId(null);
                }}
                onRotationSecretChange={setRotationSecret}
                onRotate={() => void handleRotate(credential)}
                onStartRevoke={() => setConfirmRevokeId(credential.id)}
                onCancelRevoke={() => setConfirmRevokeId(null)}
                onRevoke={() => void handleRevoke(credential)}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function ModelCredentialSourceRow({
  provider,
  credentials,
  disabled,
  isLoading,
  userId,
}: {
  provider: (typeof MODEL_PROVIDERS)[number];
  credentials: CloudCredentialMetadata[];
  disabled: boolean;
  isLoading: boolean;
  userId?: string | null;
}) {
  const preference = useModelCredentialPreference(provider.provider, userId);
  const matchingCredentials = credentials.filter(
    (credential) =>
      credential.provider === provider.provider &&
      credential.purpose === 'model-provider-key' &&
      credential.status === 'active',
  );
  const selectedCredential = matchingCredentials.find(
    (credential) =>
      credential.id ===
      (preference.source === 'byok' ? preference.credentialId : undefined),
  );
  const selectedCredentialAvailable =
    preference.source !== 'byok' || !!selectedCredential;

  let selectedDisplayLabel = 'Paradox managed';
  if (preference.source === 'byok') {
    if (selectedCredential) {
      selectedDisplayLabel = `Personal · ${selectedCredential.label}`;
    } else if (isLoading) {
      selectedDisplayLabel = 'Loading personal key…';
    } else {
      selectedDisplayLabel = 'Personal key unavailable';
    }
  }

  const selectedValue =
    preference.source === 'byok'
      ? `byok:${preference.credentialId}`
      : preference.source;

  const handleChange = (value: string) => {
    if (value === 'platform') {
      void setModelCredentialPreference(provider.provider, { source: 'platform' }, userId);
      return;
    }
    const credentialId = value.startsWith('byok:')
      ? value.slice('byok:'.length)
      : '';
    void setModelCredentialPreference(
      provider.provider,
      parseProviderCredentialSelection({
        credentialId,
        source: 'byok',
      }),
      userId,
    );
  };

  return (
    <div className="flex items-center justify-between gap-4 bg-white px-4 py-3 dark:bg-white/[0.015]">
      <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
        {provider.label}
      </span>
      <Select
        value={selectedValue}
        onValueChange={handleChange}
        disabled={disabled}
      >
        <SelectTrigger className="h-8 w-[190px] rounded-[9px] border-zinc-200/80 bg-white text-[10px] dark:border-white/[0.09] dark:bg-black/20 dark:text-zinc-300">
          <SelectValue placeholder="Paradox managed">
            {selectedDisplayLabel}
          </SelectValue>
        </SelectTrigger>
        <SelectContent className="text-[11px]">
          <SelectItem value="platform">Paradox managed</SelectItem>
          {matchingCredentials.map((credential) => (
            <SelectItem key={credential.id} value={`byok:${credential.id}`}>
              Personal · {credential.label}
            </SelectItem>
          ))}
          {!selectedCredentialAvailable && preference.source === 'byok' && (
            <SelectItem value={selectedValue} disabled>
              {isLoading ? 'Loading personal key…' : 'Personal key unavailable'}
            </SelectItem>
          )}
        </SelectContent>
      </Select>
    </div>
  );
}

function CredentialRow({
  credential,
  expanded,
  pendingAction,
  rotationSecret,
  confirmRevoke,
  onToggle,
  onRotationSecretChange,
  onRotate,
  onStartRevoke,
  onCancelRevoke,
  onRevoke,
}: {
  credential: CloudCredentialMetadata;
  expanded: boolean;
  pendingAction: string | null;
  rotationSecret: string;
  confirmRevoke: boolean;
  onToggle: () => void;
  onRotationSecretChange: (value: string) => void;
  onRotate: () => void;
  onStartRevoke: () => void;
  onCancelRevoke: () => void;
  onRevoke: () => void;
}) {
  const providerLabel =
    PROVIDERS.find((provider) => provider.provider === credential.provider)
      ?.label ?? credential.provider;
  const isRevoked = credential.status === 'revoked';
  const isPending = pendingAction !== null;

  return (
    <div className="bg-white dark:bg-white/[0.015]">
      <button
        type="button"
        onClick={onToggle}
        className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-[12px] font-medium text-zinc-800 dark:text-zinc-200">
              {credential.label}
            </span>
            {isRevoked ? (
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[9px] font-medium text-zinc-500 dark:bg-white/[0.06]">
                Revoked
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-medium text-emerald-600 dark:bg-emerald-500/[0.08] dark:text-emerald-400">
                <Check className="h-2.5 w-2.5" />
                Active
              </span>
            )}
          </div>
          <p className="mt-1 text-[10px] text-zinc-400 dark:text-zinc-600">
            {providerLabel}
            {credential.hint ? ` · ${credential.hint}` : ''}
          </p>
        </div>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform',
            expanded && 'rotate-180',
          )}
        />
      </button>

      {expanded && (
        <div className="space-y-3 border-t border-zinc-200/60 px-4 py-4 dark:border-white/[0.06]">
          <dl className="grid grid-cols-2 gap-2 text-[10px]">
            <div>
              <dt className="text-zinc-400">Purpose</dt>
              <dd className="mt-0.5 text-zinc-600 dark:text-zinc-300">
                {credential.purpose === 'model-provider-key'
                  ? 'AI model'
                  : 'Search and scrape'}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-400">Last used</dt>
              <dd className="mt-0.5 text-zinc-600 dark:text-zinc-300">
                {credential.lastUsedAt
                  ? new Date(credential.lastUsedAt).toLocaleDateString()
                  : 'Never'}
              </dd>
            </div>
          </dl>

          {!isRevoked && (
            <>
              <div className="flex gap-2">
                <Input
                  type="password"
                  value={rotationSecret}
                  onChange={(event) =>
                    onRotationSecretChange(event.target.value)
                  }
                  autoComplete="off"
                  disabled={isPending}
                  placeholder="Replacement API key"
                  className="h-9 rounded-[9px] text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={onRotate}
                  disabled={isPending || rotationSecret.length === 0}
                  className="h-9 rounded-[9px] px-3 text-[11px]"
                >
                  {pendingAction === `rotate:${credential.id}`
                    ? 'Rotating…'
                    : 'Rotate'}
                </Button>
              </div>

              {confirmRevoke ? (
                <div className="flex items-center justify-between gap-3 rounded-[9px] border border-red-200 bg-red-50 px-3 py-2 dark:border-red-500/20 dark:bg-red-500/[0.06]">
                  <span className="text-[10px] text-red-700 dark:text-red-300">
                    Revoke this credential permanently?
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={onCancelRevoke}
                      disabled={isPending}
                      className="px-2 py-1 text-[10px] text-zinc-500"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={onRevoke}
                      disabled={isPending}
                      className="rounded-md bg-red-600 px-2 py-1 text-[10px] font-medium text-white disabled:opacity-50"
                    >
                      {pendingAction === `revoke:${credential.id}`
                        ? 'Revoking…'
                        : 'Confirm'}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onStartRevoke}
                  disabled={isPending}
                  className="inline-flex items-center gap-1.5 text-[10px] font-medium text-red-600 hover:text-red-700 disabled:opacity-50 dark:text-red-400"
                >
                  <Trash2 className="h-3 w-3" />
                  Revoke credential
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
