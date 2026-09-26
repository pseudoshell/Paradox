import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList, isIP, type LookupFunction } from 'node:net';

export class EgressPolicyError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'EgressPolicyError';
    this.code = code;
  }
}

export function isEgressPolicyError(error: unknown): error is EgressPolicyError {
  return Boolean(
    error
    && typeof error === 'object'
    && error instanceof Error
    && error.name === 'EgressPolicyError'
    && typeof (error as { code?: unknown }).code === 'string',
  );
}


export interface ValidateEndpointOptions {
  allowLocalhost?: boolean;
  allowedProtocols?: string[];
}

export interface ResolvedEgressTarget {
  address: string;
  family: 4 | 6;
  url: URL;
}

export type EgressLookup = (
  hostname: string,
) => Promise<ReadonlyArray<{ address: string; family: number }>>;

/** Adapts one validated address to both Node DNS callback result shapes. */
export function createPinnedLookup(
  address: string,
  family: 4 | 6,
): LookupFunction {
  return ((_hostname: string, options: unknown, callback: (...args: any[]) => void) => {
    if (typeof options === 'object' && options !== null && 'all' in options
      && (options as { all?: unknown }).all === true) {
      callback(null, [{ address, family }]);
      return;
    }
    callback(null, address, family);
  }) as LookupFunction;
}

const blockedAddresses = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blockedAddresses.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['fc00::', 7],
  ['fec0::', 10],
  ['fe80::', 10],
  ['ff00::', 8],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  blockedAddresses.addSubnet(network, prefix, 'ipv6');
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const FORBIDDEN_HOSTS = new Set(['metadata', 'metadata.google.internal']);

export { isPublicWebUrl } from '../research/url-policy.ts';

export function validateMcpEndpointUrl(
  rawUrl: string,
  options: ValidateEndpointOptions = {},
): URL {
  const allowedProtocols = options.allowedProtocols ?? ['https:'];
  const allowLocalhost = options.allowLocalhost ?? false;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw invalidUrl();
  }

  const hostname = canonicalHostname(parsed.hostname);
  const loopbackHost = LOOPBACK_HOSTS.has(hostname);
  if (
    !allowedProtocols.includes(parsed.protocol)
    && !(allowLocalhost && loopbackHost && parsed.protocol === 'http:')
  ) {
    throw new EgressPolicyError(
      'UNSUPPORTED_PROTOCOL',
      'Only HTTPS connector endpoints are permitted.',
    );
  }
  if (
    parsed.username
    || parsed.password
    || parsed.hash
    || FORBIDDEN_HOSTS.has(hostname)
    || hostname.endsWith('.local')
    || (loopbackHost && !allowLocalhost)
  ) {
    throw forbiddenTarget();
  }

  const literal = stripIpv6Brackets(hostname);
  if (isIP(literal) !== 0 && isBlockedAddress(literal) && !(allowLocalhost && loopbackHost)) {
    throw forbiddenTarget();
  }
  return parsed;
}

export async function resolveMcpEgressTarget(
  rawUrl: string,
  options: ValidateEndpointOptions & { lookup?: EgressLookup } = {},
): Promise<ResolvedEgressTarget> {
  const url = validateMcpEndpointUrl(rawUrl, options);
  const hostname = canonicalHostname(url.hostname);
  const literal = stripIpv6Brackets(hostname);
  const literalFamily = isIP(literal);
  const addresses = literalFamily === 0
    ? await resolveHostname(hostname, options.lookup ?? lookupAll)
    : [{ address: literal, family: literalFamily }];

  if (addresses.length === 0) {
    throw new EgressPolicyError(
      'EGRESS_DNS_UNAVAILABLE',
      'The connector endpoint could not be resolved.',
    );
  }

  const allowLoopback = options.allowLocalhost === true && LOOPBACK_HOSTS.has(hostname);
  for (const result of addresses) {
    if (
      (result.family !== 4 && result.family !== 6)
      || isIP(result.address) !== result.family
      || (isBlockedAddress(result.address) && !(allowLoopback && isLoopbackAddress(result.address)))
    ) {
      throw forbiddenTarget();
    }
  }

  const selected = addresses[0];
  return { address: selected.address, family: selected.family as 4 | 6, url };
}

export function isBlockedAddress(address: string): boolean {
  if (isIpv4MappedIpv6(address)) return true;
  const family = isIP(address);
  return family === 4
    ? blockedAddresses.check(address, 'ipv4')
    : family === 6
      ? blockedAddresses.check(address, 'ipv6')
      : true;
}

function isIpv4MappedIpv6(address: string): boolean {
  const normalized = address.toLowerCase();
  return normalized.startsWith('::ffff:')
    || /^(?:0+:){5}ffff:/.test(normalized);
}

async function lookupAll(hostname: string) {
  return dnsLookup(hostname, { all: true, verbatim: true });
}

async function resolveHostname(hostname: string, lookup: EgressLookup) {
  try {
    return await lookup(hostname);
  } catch {
    throw new EgressPolicyError(
      'EGRESS_DNS_UNAVAILABLE',
      'The connector endpoint could not be resolved.',
    );
  }
}

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
}

function canonicalHostname(hostname: string): string {
  const normalized = hostname.toLowerCase();
  return normalized.endsWith('.') ? normalized.slice(0, -1) : normalized;
}

function isLoopbackAddress(address: string): boolean {
  return address === '::1' || address.startsWith('127.');
}

function invalidUrl(): EgressPolicyError {
  return new EgressPolicyError(
    'INVALID_ENDPOINT_URL',
    'The connector endpoint URL is invalid.',
  );
}

function forbiddenTarget(): EgressPolicyError {
  return new EgressPolicyError(
    'FORBIDDEN_EGRESS_TARGET',
    'The connector endpoint is not an allowed public network target.',
  );
}
