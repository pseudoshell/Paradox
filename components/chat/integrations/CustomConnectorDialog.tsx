'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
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
              <Input id="custom-connector-name" required maxLength={120} value={displayName} onChange={event => setDisplayName(event.target.value)} placeholder="My MCP server" />
            </Field>
            <Field label="HTTPS endpoint" htmlFor="custom-connector-url">
              <Input id="custom-connector-url" required maxLength={2048} type="url" value={endpointUrl} onChange={event => setEndpointUrl(event.target.value)} placeholder="https://mcp.example.com/mcp" className="font-mono text-xs" />
            </Field>
            <Field label="Authentication">
              <Select value={authMode} onValueChange={value => {
                setAuthMode(value as AuthMode);
                setFormError(null);
              }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Detect automatically</SelectItem>
                  <SelectItem value="none">Public / no authentication</SelectItem>
                  <SelectItem value="api-key">Bearer API key</SelectItem>
                  <SelectItem value="oauth">OAuth</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <AuthDetectionStatus detecting={detecting} inspection={inspection} />
            {effectiveAuthType === 'api-key' && (
              <Field label="Bearer API key" htmlFor="custom-connector-key">
                <Input id="custom-connector-key" required type="password" autoComplete="off" value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder="Paste secret key" />
                <p className="text-[10px] leading-relaxed text-zinc-500">Encrypted immediately by the server and never returned to this browser.</p>
              </Field>
            )}
            {effectiveAuthType === 'oauth' && (
              <Field label="Requested scopes" htmlFor="custom-connector-scopes">
                <Input id="custom-connector-scopes" value={scopes} onChange={event => setScopes(event.target.value)} placeholder={inspection?.scopes.join(' ') || 'Optional, space-separated'} />
              </Field>
            )}
            {formError && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{formError}</p>}
            <p className="text-[10px] leading-relaxed text-zinc-500">Only public HTTPS endpoints are accepted. Private, local, credential-bearing, and DNS-rebinding targets are rejected server-side.</p>
          </div>
          <IntegrationDialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>Cancel</Button>
            <Button type="submit" disabled={submitting}>{submitting ? 'Registering…' : 'Add connector'}</Button>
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
    return <p className="text-xs text-zinc-500">Detecting endpoint authentication securely…</p>;
  }
  if (!inspection) return null;

  const copy = inspection.authType === 'oauth'
    ? 'OAuth detected. Authorization will open after registration.'
    : inspection.authType === 'none'
      ? 'Public MCP endpoint detected.'
      : inspection.authType === 'api-key'
        ? 'Bearer/API-key authentication detected.'
        : 'Authentication could not be determined. Choose a method manually.';
  const className = inspection.authType === 'unknown'
    ? 'text-amber-600 dark:text-amber-400'
    : 'text-emerald-600 dark:text-emerald-400';
  return <p className={`text-xs ${className}`}>{copy}</p>;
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
  return <div className="space-y-2"><label htmlFor={htmlFor} className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">{label}</label>{children}</div>;
}
