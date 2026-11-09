"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Activity, Check, Copy, RefreshCw, Unplug, Wrench } from 'lucide-react';
import type { CloudMcpIntegration } from '@/hooks/use-cloud-connectors';
import { useRetainedValue } from '@/hooks/use-retained-value';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { MOTION_EASE_OUT } from '@/lib/motion';
import { cn } from '@/lib/utils';
import {
  IntegrationDialogContent,
  IntegrationDialogFooter,
  IntegrationDialogHeader,
  integrationDialogPanelClass,
} from './IntegrationDialogContent';
import { ProviderLogo } from './ProviderLogo';
import type { ProviderTemplate } from './provider-catalog';

export function TemplateConnectorDialog({
  template,
  connection,
  isSyncing,
  isDisconnecting,
  isCheckingHealth,
  showAllTools,
  setShowAllTools,
  onClose,
  onSync,
  onDisconnect,
  onHealthCheck,
  onConnect,
}: {
  template: ProviderTemplate | null;
  connection?: CloudMcpIntegration;
  isSyncing: boolean;
  isDisconnecting: boolean;
  isCheckingHealth: boolean;
  showAllTools: boolean;
  setShowAllTools: (show: boolean) => void;
  onClose: () => void;
  onSync: (id: string) => void;
  onDisconnect: (id: string) => void;
  onHealthCheck: (id: string) => void;
  onConnect: (template: ProviderTemplate) => void;
}) {

  const [copiedUrl, setCopiedUrl] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  // Template and connection are retained as one pair. Retaining them separately
  // let the closing dialog swap in the connection of whichever provider was
  // open before, so a provider with nothing connected grew on its way out and
  // the centred panel lurched upward before it faded.
  const frozenContent = useMemo(() => ({ template, connection }), [template, connection]);
  const retainedContent = useRetainedValue(template ? frozenContent : null);
  const renderedTemplate = retainedContent?.template ?? null;
  const renderedConnection = retainedContent?.connection;
  const TemplateIcon = renderedTemplate?.icon;
  return (
    <Dialog open={Boolean(template)} onOpenChange={open => { if (!open) onClose(); }}>
      <IntegrationDialogContent className={integrationDialogPanelClass}>
        <IntegrationDialogHeader
          title={renderedTemplate?.name}
          description="MCP connector"
          leading={TemplateIcon ? <ProviderLogo icon={TemplateIcon} variant="dialog" /> : undefined}
          onClose={onClose}
          closeLabel="Close connector dialog"
        />
        {renderedTemplate && (
          <div className="max-h-[calc(85vh-9rem)] space-y-5 overflow-y-auto px-7 pb-6 text-left no-scrollbar">
            <p className="max-w-[440px] text-sm font-normal leading-6 tracking-normal text-zinc-600 dark:text-zinc-300">
              {renderedTemplate.desc}
            </p>
            {(renderedConnection?.cachedTools?.length || renderedConnection?.status === 'connected') && (
              <div className="flex flex-wrap items-center gap-2">
                {Boolean(renderedConnection.cachedTools?.length) && (
                  <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-zinc-100 px-3 text-xs font-medium text-zinc-600 dark:bg-white/[0.055] dark:text-zinc-300">
                    <Wrench className="h-3 w-3" />
                    {renderedConnection.cachedTools?.length} tools
                  </span>
                )}
                {renderedConnection.status === 'connected' && (
                  <span className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium',
                    renderedConnection.cloudStatus === 'degraded'
                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/[0.1] dark:text-amber-400'
                      : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/[0.1] dark:text-emerald-400',
                  )}>
                    <span className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      renderedConnection.cloudStatus === 'degraded'
                        ? 'bg-amber-500'
                        : 'bg-emerald-500',
                    )} />
                    {renderedConnection.cloudStatus === 'degraded' ? 'Degraded' : 'Connected'}
                  </span>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium leading-5 tracking-normal text-zinc-700 dark:text-zinc-300">
                Server endpoint URL
              </label>
              <div className="group relative flex items-center justify-between gap-2 rounded-full bg-zinc-100/70 py-1.5 pl-4 pr-1.5 transition-colors hover:bg-zinc-200/60 dark:bg-white/[0.04] dark:hover:bg-white/[0.07]">
                <span className="min-w-0 select-all truncate font-mono text-xs text-zinc-500 transition-colors group-hover:text-zinc-700 dark:text-zinc-400 dark:group-hover:text-zinc-300">
                  {renderedTemplate.url}
                </span>
                <motion.button
                  layout
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  transition={{
                    layout: { type: 'spring', stiffness: 500, damping: 32, mass: 0.8 },
                  }}
                  onClick={() => {
                    if (!renderedTemplate?.url) return;
                    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
                    void navigator.clipboard.writeText(renderedTemplate.url);
                    setCopiedUrl(true);
                    copiedTimerRef.current = setTimeout(() => setCopiedUrl(false), 1800);
                  }}
                  className={cn(
                    'relative inline-flex h-7 shrink-0 items-center justify-center overflow-hidden rounded-full px-3 text-xs font-medium cursor-pointer transition-colors duration-150',
                    copiedUrl
                      ? 'bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400'
                      : 'text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200'
                  )}
                  title="Copy URL"
                >
                  <AnimatePresence mode="popLayout" initial={false}>
                    {copiedUrl ? (
                      <motion.span
                        key="copied"
                        initial={{ opacity: 0, y: 7, scale: 0.94, filter: 'blur(2px)' }}
                        animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
                        exit={{ opacity: 0, y: -7, scale: 0.94, filter: 'blur(2px)' }}
                        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Check className="h-3.5 w-3.5 text-emerald-500 stroke-[2.2]" />
                        <span className="font-medium text-emerald-600 dark:text-emerald-400">Copied</span>
                      </motion.span>
                    ) : (
                      <motion.span
                        key="copy"
                        initial={{ opacity: 0, y: 7, scale: 0.94, filter: 'blur(2px)' }}
                        animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
                        exit={{ opacity: 0, y: -7, scale: 0.94, filter: 'blur(2px)' }}
                        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>
              </div>
            </div>
            {renderedConnection?.scope && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Authorized scopes
                </label>
                <div className="break-all rounded-2xl bg-zinc-100/60 p-3.5 font-mono text-xs leading-relaxed text-zinc-500 dark:bg-white/[0.03] dark:text-zinc-400">
                  {renderedConnection.scope}
                </div>
              </div>
            )}
            {renderedConnection && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Available tools</span>
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => onSync(renderedConnection.id)}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200 cursor-pointer"
                    title="Refresh tools list"
                  >
                    <RefreshCw className={cn('h-3.5 w-3.5 shrink-0', isSyncing && 'animate-spin')} />
                  </button>
                </div>
                {!renderedConnection.cachedTools?.length ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">No tools found. Refresh to query the endpoint.</p>
                ) : (
                  <div className="space-y-3">
                    <div className="max-h-48 overflow-y-auto pr-1 no-scrollbar pt-0.5 pb-0.5">
                      <div className="flex flex-wrap gap-1.5">
                        {(showAllTools ? renderedConnection.cachedTools : renderedConnection.cachedTools.slice(0, 6)).map(tool => (
                          <div key={tool.name} className="inline-flex items-center rounded-full bg-zinc-100/70 px-3 py-1 font-mono text-xs text-zinc-600 select-none dark:bg-white/[0.04] dark:text-zinc-400">
                            <span>{tool.name}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    {renderedConnection.cachedTools.length > 6 && (
                      <button type="button" onClick={() => setShowAllTools(!showAllTools)} className="mt-1 block text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:underline dark:text-zinc-400 dark:hover:text-zinc-200 cursor-pointer select-none">
                        {showAllTools ? 'See less' : `+${renderedConnection.cachedTools.length - 6} more`}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {renderedConnection && renderedConnection.status !== 'connected' && (
              <div className="flex items-center gap-2 text-xs font-medium text-amber-500">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" /><span>Disconnected (Click Connect)</span>
              </div>
            )}
            <p className="pt-1 text-xs leading-5 tracking-normal text-zinc-500 dark:text-zinc-400">
              Third-party connectors are maintained externally. Use caution when granting access. Usage is subject to the <span className="underline underline-offset-[3px] decoration-zinc-400/50 hover:decoration-zinc-800 dark:decoration-zinc-500/50 dark:hover:decoration-zinc-200 transition-colors hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer">Paradox Privacy Policy</span>.
            </p>
          </div>
        )}
        <IntegrationDialogFooter>
          {renderedTemplate && renderedConnection?.status === 'connected' ? (
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                type="button"
                disabled={isSyncing || isDisconnecting || isCheckingHealth}
                onClick={() => onHealthCheck(renderedConnection.id)}
                className="flex h-9 items-center gap-2 rounded-full px-4 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                <Activity className={cn('h-3.5 w-3.5 shrink-0 text-zinc-500', isCheckingHealth && 'animate-pulse')} />
                <span>{isCheckingHealth ? 'Checking…' : 'Check Health'}</span>
              </Button>
              <Button
                variant="ghost"
                type="button"
                disabled={isSyncing || isDisconnecting || isCheckingHealth}
                onClick={() => onDisconnect(renderedConnection.id)}
                className="flex h-9 items-center gap-2 rounded-full px-4 text-xs font-medium text-red-600 hover:bg-red-500/10 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-500/10 dark:hover:text-red-300 cursor-pointer"
              >
                <Unplug className={cn('h-3.5 w-3.5 shrink-0', isDisconnecting && 'animate-pulse')} />
                <span>{isDisconnecting ? 'Disconnecting…' : 'Disconnect'}</span>
              </Button>
            </div>
          ) : renderedTemplate && renderedConnection ? (
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                type="button"
                disabled={isSyncing || isDisconnecting}
                onClick={() => onDisconnect(renderedConnection.id)}
                className="flex h-9 items-center gap-2 rounded-full px-4 text-xs font-medium text-red-600 hover:bg-red-500/10 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-500/10 dark:hover:text-red-300 cursor-pointer"
              >
                <Unplug className={cn('h-3.5 w-3.5 shrink-0', isDisconnecting && 'animate-pulse')} />
                <span>{isDisconnecting ? 'Resetting…' : 'Reset Connection'}</span>
              </Button>
              <ConnectButton onClick={() => { onConnect(renderedTemplate); onClose(); }} />
            </div>
          ) : renderedTemplate ? (
            <>
              <Button
                variant="ghost"
                type="button"
                onClick={onClose}
                className="h-9 rounded-full px-4 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200 cursor-pointer"
              >
                Cancel
              </Button>
              <ConnectButton onClick={() => { onConnect(renderedTemplate); onClose(); }} />
            </>
          ) : null}
        </IntegrationDialogFooter>
      </IntegrationDialogContent>
    </Dialog>
  );
}

function ConnectButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      onClick={onClick}
      className="h-9 rounded-full bg-zinc-900 px-5 text-xs font-medium text-white shadow-none transition-all hover:bg-zinc-800 active:scale-[0.98] motion-reduce:transform-none dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 cursor-pointer"
    >
      Connect
    </Button>
  );
}
