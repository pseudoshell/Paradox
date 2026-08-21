import type { OAuthDiscoveryMetadata } from './oauth-discovery.server.ts';
import type { OAuthClientRegistration } from './oauth-registration.server.ts';
import type { OAuthAuthorizationStart } from './oauth-transaction.ts';

export function buildOAuthAuthorizationUrl(
  metadata: OAuthDiscoveryMetadata,
  registration: OAuthClientRegistration,
  transaction: OAuthAuthorizationStart,
): string {
  const url = new URL(metadata.authorizationEndpoint);
  url.searchParams.set('client_id', registration.clientId);
  url.searchParams.set('code_challenge', transaction.codeChallenge);
  url.searchParams.set('code_challenge_method', transaction.codeChallengeMethod);
  url.searchParams.set('redirect_uri', transaction.redirectUri);
  url.searchParams.set('resource', metadata.resource);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', transaction.state);
  if (metadata.scopesSupported.length > 0) {
    url.searchParams.set('scope', metadata.scopesSupported.join(' '));
  }
  return url.toString();
}
