'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useCustomToast } from '@/components/ui/custom-toast';
import { getAuthGeneration, isCurrentAuthGeneration } from '@/lib/auth/auth-generation';
import {
  checkCloudConnectorHealth,
  disconnectCloudConnector,
  installCloudConnector,
  listCloudConnectorInstallations,
  registerCustomCloudConnector,
  startCloudConnectorOAuth,
  syncCloudConnectorTools,
} from '@/lib/connectors/client';
import {
  CONNECTOR_OAUTH_CHANNEL_NAME,
  CONNECTOR_OAUTH_ERROR_TYPE,
  CONNECTOR_OAUTH_SUCCESS_TYPE,
} from '@/lib/connectors/oauth-handoff';
import {
  cacheCloudConnectorTools,
  evictCloudConnectorTools,
  notifyCloudConnectorsChanged,
  type CloudMcpIntegration,
} from '@/hooks/use-cloud-connectors';

interface Options {
  integrations: CloudMcpIntegration[];
}

interface AuthorizationWatcher {
  check: () => void;
  timer: number;
}

export function useIntegrationActions({ integrations }: Options) {
  const { showToast } = useCustomToast();
  const [isSyncing, setIsSyncing] = useState<Record<string, boolean>>({});
  const [isDisconnecting, setIsDisconnecting] = useState<Record<string, boolean>>({});
  const [isCheckingHealth, setIsCheckingHealth] = useState<Record<string, boolean>>({});
  const integrationsRef = useRef(integrations);
  const authorizationWatchersRef = useRef(new Map<string, AuthorizationWatcher>());
  const authorizationPopupsRef = useRef(new Map<string, Window>());

  useEffect(() => {
    integrationsRef.current = integrations;
  }, [integrations]);

  useEffect(() => {
    const watchers = authorizationWatchersRef.current;
    const popups = authorizationPopupsRef.current;
    return () => {
      for (const watcher of Array.from(watchers.values())) window.clearInterval(watcher.timer);
      watchers.clear();
      popups.clear();
    };
  }, []);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const installationId = query.get('installation');
    if (
      query.get('connector_oauth') === 'success'
      && installationId
      && /^[0-9a-f-]{36}$/i.test(installationId)
    ) {
      window.history.replaceState(null, '', '/apps');
      const generation = getAuthGeneration();
      void syncCloudConnectorTools(installationId)
        .then(result => {
          if (isCurrentAuthGeneration(generation)) {
            cacheCloudConnectorTools(installationId, result.tools, result.syncedAt);
          }
        })
        .catch(cause => {
          if (!isCurrentAuthGeneration(generation)) return;
          showToast({
            title: 'Sync Failed',
            message: cause instanceof Error ? cause.message : 'The connector could not be synchronized.',
            type: 'error',
            mode: 'capsule',
          });
        })
        .finally(() => {
          if (isCurrentAuthGeneration(generation)) notifyCloudConnectorsChanged();
        });
    }
  }, [showToast]);

  const syncTools = useCallback(async (installationId: string) => {
    const generation = getAuthGeneration();
    setIsSyncing(current => ({ ...current, [installationId]: true }));
    try {
      const result = await syncCloudConnectorTools(installationId);
      if (!isCurrentAuthGeneration(generation)) return;
      cacheCloudConnectorTools(installationId, result.tools, result.syncedAt);
      const skipped = result.skipped?.length ?? 0;
      showToast({
        title: 'Synchronization Complete',
        message: `Loaded ${result.tools.length} verified tool definitions.`
          + (skipped === 0
            ? ''
            : ` Skipped ${skipped} tool${skipped === 1 ? '' : 's'} with an unsupported schema.`),
        type: 'success',
        mode: 'capsule',
      });
    } catch (cause) {
      if (!isCurrentAuthGeneration(generation)) return;
      showToast({
        title: 'Sync Failed',
        message: cause instanceof Error ? cause.message : 'The connector could not be synchronized.',
        type: 'error',
        mode: 'capsule',
      });
    } finally {
      if (isCurrentAuthGeneration(generation)) {
        setIsSyncing(current => ({ ...current, [installationId]: false }));
        notifyCloudConnectorsChanged();
      }
    }
  }, [showToast]);

  // A provider round trip can seal the opener, which loses the popup's postMessage
  // and its close() in one go. The app therefore learns about completion three ways:
  // the popup's message, a BroadcastChannel the popup publishes on, and polling the
  // installation itself. Whichever arrives first closes the window and syncs.
  const closeAuthorizationWindow = useCallback((installationId: string) => {
    const popup = authorizationPopupsRef.current.get(installationId);
    authorizationPopupsRef.current.delete(installationId);
    try {
      popup?.close();
    } catch {
      // A sealed popup cannot be closed by its opener; the callback page offers
      // its own close control and returns the window to the app on its own.
    }
  }, []);

  const stopWatchingAuthorization = useCallback((installationId: string) => {
    const watcher = authorizationWatchersRef.current.get(installationId);
    if (!watcher) return;
    window.clearInterval(watcher.timer);
    authorizationWatchersRef.current.delete(installationId);
  }, []);

  const completeAuthorization = useCallback((installationId: string) => {
    stopWatchingAuthorization(installationId);
    closeAuthorizationWindow(installationId);
    void syncTools(installationId);
  }, [closeAuthorizationWindow, stopWatchingAuthorization, syncTools]);

  const watchAuthorization = useCallback((
    installationId: string,
    popup: Window | null,
  ) => {
    if (popup) authorizationPopupsRef.current.set(installationId, popup);
    if (authorizationWatchersRef.current.has(installationId)) return;
    const deadline = Date.now() + 120_000;
    let attempts = 0;
    let nextAttemptAt = 0;
    let inFlight = false;
    const check = () => {
      if (inFlight) return;
      if (Date.now() > deadline) {
        stopWatchingAuthorization(installationId);
        return;
      }
      inFlight = true;
      void listCloudConnectorInstallations()
        .then(page => {
          const record = page.items.find(item => item.id === installationId);
          if (!record || record.status === 'revoked') {
            stopWatchingAuthorization(installationId);
            return;
          }
          if (!['active', 'degraded'].includes(record.status)) return;
          if (record.lastToolSyncAt) {
            stopWatchingAuthorization(installationId);
            closeAuthorizationWindow(installationId);
            notifyCloudConnectorsChanged();
            return;
          }
          if (attempts >= 3 || Date.now() < nextAttemptAt) return;
          attempts += 1;
          nextAttemptAt = Date.now() + 15_000;
          void syncTools(installationId);
        })
        .catch(() => undefined)
        .finally(() => { inFlight = false; });
    };
    // Browsers throttle timers in the background, so returning focus to the app
    // checks immediately instead of waiting for the next tick.
    const timer = window.setInterval(check, 5_000);
    authorizationWatchersRef.current.set(installationId, { check, timer });
  }, [
    closeAuthorizationWindow,
    stopWatchingAuthorization,
    syncTools,
  ]);

  useEffect(() => {
    const checkAll = () => {
      if (document.hidden) return;
      for (const watcher of Array.from(authorizationWatchersRef.current.values())) {
        watcher.check();
      }
    };
    window.addEventListener('focus', checkAll);
    document.addEventListener('visibilitychange', checkAll);
    return () => {
      window.removeEventListener('focus', checkAll);
      document.removeEventListener('visibilitychange', checkAll);
    };
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CONNECTOR_OAUTH_CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent) => {
      const data = event.data as { installationId?: unknown; type?: unknown } | null;
      if (data?.type !== CONNECTOR_OAUTH_SUCCESS_TYPE) return;
      if (typeof data.installationId !== 'string') return;
      if (!/^[0-9a-f-]{36}$/i.test(data.installationId)) return;
      completeAuthorization(data.installationId);
    };
    return () => { channel.close(); };
  }, [completeAuthorization]);

  const handleConnectOAuth = useCallback(async (catalogId: string, templateType?: string) => {
    const isPublic = templateType === 'none';
    const isMobile = window.innerWidth < 768;
    let popup: Window | null = null;
    if (!isMobile && !isPublic) {
      popup = window.open(
        '',
        'paradox-connector-oauth',
        'width=600,height=750,status=no,resizable=yes',
      );
    }
    try {
      showToast({
        title: 'Connecting App',
        message: isPublic
          ? 'Connecting server and discovering verified tools…'
          : 'Preparing a secure server-owned authorization flow…',
        type: 'info',
        mode: 'capsule',
      });
      const existing = integrationsRef.current.find(
        item => item.catalogId === catalogId && item.cloudStatus !== 'revoked',
      );
      const installation = existing ?? await installCloudConnector(catalogId);
      if (installation.authType === 'none' || isPublic) {
        popup?.close();
        await syncTools(installation.id);
        return;
      }
      if ('cloudStatus' in installation
        && ['active', 'degraded'].includes(installation.cloudStatus)) {
        popup?.close();
        await syncTools(installation.id);
        return;
      }
      const authorization = await startCloudConnectorOAuth(installation.id);
      if (isMobile || !popup || popup.closed) {
        window.location.assign(authorization.authorizationUrl);
        return;
      }

      const expectedInstallationId = installation.id;
      const handleMessage = (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return;
        if (event.data?.type === CONNECTOR_OAUTH_ERROR_TYPE) {
          window.removeEventListener('message', handleMessage);
          stopWatchingAuthorization(expectedInstallationId);
          popup?.close();
          showToast({
            title: 'Authorization Failed',
            message: 'The provider did not complete connector authorization.',
            type: 'error',
            mode: 'capsule',
          });
          return;
        }
        if (
          event.data?.type !== CONNECTOR_OAUTH_SUCCESS_TYPE
          || event.data?.installationId !== expectedInstallationId
        ) return;
        window.removeEventListener('message', handleMessage);
        completeAuthorization(expectedInstallationId);
      };
      window.addEventListener('message', handleMessage);
      watchAuthorization(expectedInstallationId, popup);
      popup.location.replace(authorization.authorizationUrl);
      popup.focus();
    } catch (cause) {
      popup?.close();
      showToast({
        title: 'Connection Failed',
        message: cause instanceof Error ? cause.message : 'Authorization could not be started.',
        type: 'error',
        mode: 'capsule',
      });
    }
  }, [completeAuthorization, showToast, stopWatchingAuthorization, syncTools, watchAuthorization]);

  const registerCustom = useCallback(async (input: {
    apiKey?: string;
    authType: 'api-key' | 'none' | 'oauth';
    description?: string;
    displayName: string;
    endpointUrl: string;
    scopes?: string[];
  }): Promise<boolean> => {
    const popup = input.authType === 'oauth' && window.innerWidth >= 768
      ? window.open('', 'paradox-connector-oauth', 'width=600,height=750,status=no,resizable=yes')
      : null;
    try {
      const installation = await registerCustomCloudConnector(input);
      notifyCloudConnectorsChanged();
      if (input.authType === 'oauth') {
        const authorization = await startCloudConnectorOAuth(installation.id);
        if (!popup || popup.closed) {
          window.location.assign(authorization.authorizationUrl);
        } else {
          const handleMessage = (event: MessageEvent) => {
            if (event.origin !== window.location.origin) return;
            if (event.data?.type === CONNECTOR_OAUTH_ERROR_TYPE) {
              window.removeEventListener('message', handleMessage);
              stopWatchingAuthorization(installation.id);
              popup?.close();
              showToast({
                title: 'Authorization Failed',
                message: 'The provider did not complete connector authorization.',
                type: 'error',
                mode: 'capsule',
              });
              return;
            }
            if (
              event.data?.type !== CONNECTOR_OAUTH_SUCCESS_TYPE
              || event.data?.installationId !== installation.id
            ) return;
            window.removeEventListener('message', handleMessage);
            completeAuthorization(installation.id);
          };
          window.addEventListener('message', handleMessage);
          watchAuthorization(installation.id, popup);
          popup.location.replace(authorization.authorizationUrl);
          popup.focus();
        }
      } else {
        popup?.close();
        await syncTools(installation.id);
      }
      showToast({
        title: 'Custom Connector Added',
        message: input.authType === 'oauth'
          ? 'Complete authorization in the secure provider window.'
          : 'The connector and its verified tools are ready.',
        type: 'success',
        mode: 'capsule',
      });
      return true;
    } catch (cause) {
      popup?.close();
      showToast({
        title: 'Registration Failed',
        message: cause instanceof Error
          ? cause.message
          : 'The custom connector could not be registered.',
        type: 'error',
        mode: 'capsule',
      });
      return false;
    }
  }, [completeAuthorization, showToast, stopWatchingAuthorization, syncTools, watchAuthorization]);

  const disconnect = useCallback(async (installationId: string) => {
    if (!window.confirm(
      'Disconnect this connector? Paradox will remove its tool access and invalidate credentials used only by this connection.',
    )) return;
    setIsDisconnecting(current => ({ ...current, [installationId]: true }));
    try {
      await disconnectCloudConnector(installationId);
      evictCloudConnectorTools(installationId);
      showToast({
        title: 'Connector Disconnected',
        message: 'Paradox access and stored tool authority were revoked.',
        type: 'success',
        mode: 'capsule',
      });
    } catch (cause) {
      showToast({
        title: 'Disconnect Failed',
        message: cause instanceof Error
          ? cause.message
          : 'The connector could not be disconnected.',
        type: 'error',
        mode: 'capsule',
      });
    } finally {
      setIsDisconnecting(current => ({ ...current, [installationId]: false }));
      notifyCloudConnectorsChanged();
    }
  }, [showToast]);

  const checkHealth = useCallback(async (installationId: string) => {
    setIsCheckingHealth(current => ({ ...current, [installationId]: true }));
    try {
      const result = await checkCloudConnectorHealth(installationId);
      showToast({
        title: result.healthy ? 'Connector Healthy' : 'Connector Unavailable',
        message: result.healthy
          ? 'The MCP server completed a secure health check.'
          : 'The MCP server did not respond to the bounded health check.',
        type: result.healthy ? 'success' : 'error',
        mode: 'capsule',
      });
    } catch (cause) {
      showToast({
        title: 'Health Check Failed',
        message: cause instanceof Error
          ? cause.message
          : 'The connector health check could not be completed.',
        type: 'error',
        mode: 'capsule',
      });
    } finally {
      setIsCheckingHealth(current => ({ ...current, [installationId]: false }));
      notifyCloudConnectorsChanged();
    }
  }, [showToast]);

  return {
    checkHealth,
    disconnect,
    handleConnectOAuth,
    isCheckingHealth,
    isDisconnecting,
    isSyncing,
    registerCustom,
    syncTools,
  };
}
