import 'server-only';

import type { OAuthDiscoveryMetadata } from './oauth-discovery.server.ts';
import {
  allowsDevelopmentOAuthLoopback,
  parseOAuthClientRuntimeConfig,
  resolveConfiguredOAuthClient,
} from './oauth-client-config.ts';
import {
  registerDynamicOAuthClient,
  type OAuthClientRegistration,
} from './oauth-registration.server.ts';

export interface SelectedOAuthClient {
  redirectUri: string;
  registration: OAuthClientRegistration;
}

export async function selectServerOAuthClient(
  metadata: OAuthDiscoveryMetadata,
  options: {
    allowLocalhost: boolean;
    allowLoopbackRedirect?: boolean;
  },
): Promise<SelectedOAuthClient> {
  const allowLoopbackRedirect = options.allowLoopbackRedirect
    ?? allowsDevelopmentOAuthLoopback(process.env.NODE_ENV);
  const config = parseOAuthClientRuntimeConfig(
    {
      PARADOX_OAUTH_PRE_REGISTERED_CLIENTS:
        process.env.PARADOX_OAUTH_PRE_REGISTERED_CLIENTS,
      PARADOX_PUBLIC_ORIGIN: process.env.PARADOX_PUBLIC_ORIGIN,
      ...(process.env.NODE_ENV === 'development'
        && !process.env.PARADOX_PUBLIC_ORIGIN
        ? { PARADOX_PUBLIC_ORIGIN: 'http://localhost:3000' }
        : {}),
    },
    allowLoopbackRedirect,
  );
  const configured = resolveConfiguredOAuthClient(metadata, config);
  return {
    redirectUri: config.redirectUri,
    registration: configured ?? await registerDynamicOAuthClient(
      metadata,
      config.redirectUri,
      { allowLocalhost: options.allowLocalhost },
    ),
  };
}
