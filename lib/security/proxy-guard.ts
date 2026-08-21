import { EgressPolicyError, validateMcpEndpointUrl } from '../connectors/egress-policy.ts';
import {
  ProxyGuardError,
  validateProxyResponseHeaders,
  type ProxyGuardOptions,
} from './proxy-guard-validator.ts';

export { ProxyGuardError, validateProxyResponseHeaders, type ProxyGuardOptions };

/**
 * Validates outbound proxy target URL against SSRF egress policy and protocol restrictions.
 */
export function validateOutboundProxyUrl(
  urlStr: string,
  options?: { allowLocalhost?: boolean },
): URL {
  return validateMcpEndpointUrl(urlStr, options);
}
