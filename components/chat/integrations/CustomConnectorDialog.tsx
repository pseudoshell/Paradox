'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  inspectCloudConnectorAuth,
  type ConnectorClientError,
} from '@/lib/connectors/client';
import type {
  ConnectorAuthInspection,
  ConnectorAuthType,
} from '@/lib/connectors/auth-detection';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  IntegrationDialogContent,
  IntegrationDialogFooter,
  IntegrationDialogHeader,
  integrationDialogPanelClass,
} from './IntegrationDialogContent';

type AuthMode = ConnectorAuthType | 'auto';

const inputClass =
  'h-10 w-full rounded-full border border-zinc-200/80 bg-zinc-100/70 px-4 text-sm text-zinc-900 shadow-none '
  + 'transition-[border-color,box-shadow,background-color] duration-200 '
  + 'placeholder:text-zinc-400 '
  + 'hover:border-zinc-300 hover:bg-zinc-100 '
  + 'focus-visible:border-blue-500/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/25 focus-visible:ring-offset-0 focus-visible:bg-white '
  + 'dark:border-white/[0.07] dark:bg-white/[0.03] dark:text-zinc-100 dark:shadow-none '
  + 'dark:placeholder:text-zinc-500 '
  + 'dark:hover:bg-white/[0.05] dark:hover:border-white/[0.12] '
  + 'dark:focus-visible:border-blue-500/80 dark:focus-visible:ring-blue-500/25 dark:focus-visible:bg-transparent';

const monoInputClass = cn(inputClass, 'font-mono text-xs');

const selectTriggerClass =
  'h-10 w-full rounded-full border border-zinc-200/80 bg-zinc-100/70 px-4 text-sm text-zinc-900 shadow-none '
  + 'transition-[border-color,box-shadow,background-color] duration-200 '
  + 'hover:border-zinc-300 hover:bg-zinc-100 '
  + 'focus:border-blue-500/80 focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:ring-offset-0 focus:bg-white '
  + 'dark:border-white/[0.07] dark:bg-white/[0.03] dark:text-zinc-100 '
  + 'dark:hover:bg-white/[0.05] dark:hover:border-white/[0.12] '
  + 'dark:focus:border-blue-500/80 dark:focus:ring-blue-500/25 dark:focus:bg-transparent cursor-pointer';

const selectContentClass =
  'overflow-hidden rounded-2xl border border-zinc-200/80 bg-white p-1.5 text-zinc-800 shadow-[0_16px_40px_rgba(0,0,0,0.15)] backdrop-blur-xl '
  + 'dark:border-white/[0.08] dark:bg-[hsl(var(--surface-raised))] dark:text-zinc-200 dark:shadow-[0_20px_50px_rgba(0,0,0,0.6)]';

const selectItemClass =
  'rounded-full py-2 pl-9 pr-4 text-xs cursor-pointer text-zinc-700 dark:text-zinc-200 '
  + 'focus:bg-blue-500/10 focus:text-blue-600 dark:focus:bg-blue-500/15 dark:focus:text-blue-400 transition-colors';

export function CustomConnectorDialog({
  open,
  onClose,
  onRegister,
}: {
  open: boolean;
  onClose: () => void;
  onRegister: (input: {
    apiKey?: string;
    authType: ConnectorAuthType;
    displayName: string;
    endpointUrl: string;
    scopes?: string[];
  }) => Promise<boolean>;
}) {
  const [displayName, setDisplayName] = useState('');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [authMode, setAuthMode] = useState<AuthMode>('auto');
  const [apiKey, setApiKey] = useState('');
  const [scopes, setScopes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [inspection, setInspection] = useState<ConnectorAuthInspection | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const inspectionSequence = useRef(0);

  const effectiveAuthType = useMemo<ConnectorAuthType | null>(() => {
    if (authMode !== 'auto') return authMode;
    return inspection?.authType === 'unknown' || !inspection
      ? null
      : inspection.authType;
  }, [authMode, inspection]);

  useEffect(() => {
    if (open) return;
    inspectionSequence.current += 1;
    setDisplayName('');
    setEndpointUrl('');
    setAuthMode('auto');
    setApiKey('');
    setScopes('');
    setSubmitting(false);
    setInspection(null);
    setDetecting(false);
    setFormError(null);
  }, [open]);

  useEffect(() => {
    const value = endpointUrl.trim();
    const sequence = ++inspectionSequence.current;
    setInspection(null);
    setFormError(null);
    if (!/^https?:\/\//i.test(value)) {
      setDetecting(false);
      return;
    }

    const controller = new AbortController();
    setDetecting(true);
    const timer = window.setTimeout(() => {
      void inspectCloudConnectorAuth(value, controller.signal)
        .then(result => {
          if (inspectionSequence.current !== sequence) return;
          setInspection(result);
        })
        .catch(error => {
          if (controller.signal.aborted || inspectionSequence.current !== sequence) return;
          const message = error as ConnectorClientError;
          setInspection({
            authType: 'unknown',
            confidence: 'low',
            endpointUrl: value,
            reason: message.code === 'INVALID_CONNECTOR_REQUEST'
              ? 'unsupported-response'
              : 'unavailable',
            scopes: [],
          });
        })
        .finally(() => {
          if (!controller.signal.aborted && inspectionSequence.current === sequence) {
            setDetecting(false);
          }
        });
    }, 600);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [endpointUrl]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    if (!effectiveAuthType) {
      setFormError('Choose an authentication method or wait for endpoint detection to finish.');
      return;
    }
    if (effectiveAuthType === 'api-key' && !apiKey.trim()) {
      setFormError('A bearer API key is required for this connector.');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    const succeeded = await onRegister({
      apiKey: effectiveAuthType === 'api-key' ? apiKey : undefined,
      authType: effectiveAuthType,
      displayName,
      endpointUrl,
      scopes: effectiveAuthType === 'oauth'
        ? scopes.split(/\s+/).filter(Boolean)
        : [],
    });
    setSubmitting(false);
    if (succeeded) onClose();
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <IntegrationDialogContent className={integrationDialogPanelClass}>
        <IntegrationDialogHeader
          title="Custom connector"
          description="Register a workspace-owned MCP server"
          onClose={onClose}
          closeLabel="Close custom connector dialog"
        />
        <form onSubmit={submit}>
          <div className="space-y-4 px-7 pb-6">
            <Field label="Connector name" htmlFor="custom-connector-name">
              <Input
                id="custom-connector-name"
                required
                maxLength={120}
                value={displayName}
                onChange={event => setDisplayName(event.target.value)}
                placeholder="My MCP server"
                className={inputClass}
              />
            </Field>
            <Field label="HTTPS endpoint" htmlFor="custom-connector-url">
              <Input
                id="custom-connector-url"
                required
                maxLength={2048}
                type="url"
                value={endpointUrl}
                onChange={event => setEndpointUrl(event.target.value)}
                placeholder="https://mcp.example.com/mcp"
                className={monoInputClass}
              />
            </Field>
            <Field label="Authentication">
              <Select value={authMode} onValueChange={value => {
                setAuthMode(value as AuthMode);
                setFormError(null);
              }}>
                <SelectTrigger className={selectTriggerClass}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className={selectContentClass}>
                  <SelectItem value="auto" className={selectItemClass}>Detect automatically</SelectItem>
                  <SelectItem value="none" className={selectItemClass}>Public / no authentication</SelectItem>
                  <SelectItem value="api-key" className={selectItemClass}>Bearer API key</SelectItem>
                  <SelectItem value="oauth" className={selectItemClass}>OAuth</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <AuthDetectionStatus detecting={detecting} inspection={inspection} />
            {effectiveAuthType === 'api-key' && (
              <Field label="Bearer API key" htmlFor="custom-connector-key">
                <Input
                  id="custom-connector-key"
                  required
                  type="password"
                  autoComplete="off"
                  value={apiKey}
                  onChange={event => setApiKey(event.target.value)}
                  placeholder="Paste secret key"
                  className={inputClass}
                />
                <p className="text-xs leading-5 tracking-normal text-zinc-500 dark:text-zinc-400">Encrypted immediately by the server and never returned to this browser.</p>
              </Field>
            )}
            {effectiveAuthType === 'oauth' && (
              <Field label="Requested scopes" htmlFor="custom-connector-scopes">
                <Input
                  id="custom-connector-scopes"
                  value={scopes}
                  onChange={event => setScopes(event.target.value)}
                  placeholder={inspection?.scopes.join(' ') || 'Optional, space-separated'}
                  className={monoInputClass}
                />
              </Field>
            )}
            {formError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-full border border-red-500/20 bg-red-500/[0.08] px-4 py-2 text-xs text-red-600 dark:text-red-400"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-red-500 shrink-0" />
                <span>{formError}</span>
              </div>
            )}
            <div className="flex items-start gap-2.5 rounded-2xl border border-zinc-200/80 bg-zinc-100/70 p-3 text-xs leading-relaxed text-zinc-700 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-zinc-300">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-500/80 dark:text-blue-400" />
              <span>Only public HTTPS endpoints are accepted. Private, local, credential-bearing, and DNS-rebinding targets are rejected server-side.</span>
            </div>
          </div>
          <IntegrationDialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={submitting}
              className="h-9 rounded-full px-4 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200 cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="h-9 rounded-full bg-zinc-900 px-5 text-xs font-medium text-white shadow-none hover:bg-zinc-700 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Registering…' : 'Add connector'}
            </Button>
          </IntegrationDialogFooter>
        </form>
      </IntegrationDialogContent>
    </Dialog>
  );
}

function AuthDetectionStatus({
  detecting,
  inspection,
}: {
  detecting: boolean;
  inspection: ConnectorAuthInspection | null;
}) {
  if (detecting) {
    return (
      <div className="flex items-center gap-2 px-1 text-xs text-zinc-500 dark:text-zinc-400">
        <span className="h-2 w-2 rounded-full bg-blue-500 animate-pulse shrink-0" />
        <span>Detecting endpoint authentication…</span>
      </div>
    );
  }
  if (!inspection) return null;

  const copy = inspection.authType === 'oauth'
    ? 'OAuth detected. Authorization will open after registration.'
    : inspection.authType === 'none'
      ? 'Public MCP endpoint detected (no auth required).'
      : inspection.authType === 'api-key'
        ? 'Bearer API key authentication detected.'
        : 'Authentication could not be determined. Choose a method manually.';
  const isWarn = inspection.authType === 'unknown';

  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-full px-4 py-2 text-xs',
        isWarn
          ? 'border border-amber-500/20 bg-amber-500/[0.08] text-amber-700 dark:text-amber-300'
          : 'border border-emerald-500/20 bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300'
      )}
    >
      <span
        className={cn(
          'h-1.5 w-1.5 rounded-full shrink-0',
          isWarn ? 'bg-amber-500' : 'bg-emerald-500'
        )}
      />
      <span className="leading-relaxed">{copy}</span>
    </div>
  );
}

function Field({
  children,
  htmlFor,
  label,
}: {
  children: React.ReactNode;
  htmlFor?: string;
  label: string;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[13px] font-medium text-zinc-700 dark:text-zinc-300">
        {label}
      </label>
      {children}
    </div>
  );
}
