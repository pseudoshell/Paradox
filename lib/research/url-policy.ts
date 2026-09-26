/**
 * Browser-safe URL Egress Policy Checker
 * 
 * Determines whether a URL points to a public, routable web destination.
 * Safe to import in both client-side bundles (Next.js Turbopack / Webpack)
 * and server-side runtimes without requiring Node built-ins ('node:net', 'node:dns').
 */

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const FORBIDDEN_HOSTS = new Set(['metadata', 'metadata.google.internal']);

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
}

function canonicalHostname(hostname: string): string {
  const normalized = hostname.toLowerCase();
  return normalized.endsWith('.') ? normalized.slice(0, -1) : normalized;
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    // Disallow leading zeros (e.g. 010.0.0.1)
    if (part.length > 1 && part.startsWith('0')) return null;
    octets.push(num);
  }
  return octets as [number, number, number, number];
}

function isPrivateOrReservedIpv4(o0: number, o1: number, o2: number, _o3: number): boolean {
  // 0.0.0.0/8 (Current network)
  if (o0 === 0) return true;
  // 10.0.0.0/8 (Private)
  if (o0 === 10) return true;
  // 100.64.0.0/10 (Carrier-grade NAT)
  if (o0 === 100 && o1 >= 64 && o1 <= 127) return true;
  // 127.0.0.0/8 (Loopback)
  if (o0 === 127) return true;
  // 169.254.0.0/16 (Link-local, including cloud metadata 169.254.169.254)
  if (o0 === 169 && o1 === 254) return true;
  // 172.16.0.0/12 (Private)
  if (o0 === 172 && o1 >= 16 && o1 <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments)
  if (o0 === 192 && o1 === 0 && o2 === 0) return true;
  // 192.0.2.0/24 (TEST-NET-1)
  if (o0 === 192 && o1 === 0 && o2 === 2) return true;
  // 192.168.0.0/16 (Private)
  if (o0 === 192 && o1 === 168) return true;
  // 198.18.0.0/15 (Network benchmark tests)
  if (o0 === 198 && (o1 === 18 || o1 === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (o0 === 198 && o1 === 51 && o2 === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (o0 === 203 && o1 === 0 && o2 === 113) return true;
  // 224.0.0.0/4 (Multicast)
  if (o0 >= 224 && o0 <= 239) return true;
  // 240.0.0.0/4 (Reserved / broadcast 255.255.255.255)
  if (o0 >= 240) return true;

  return false;
}

function isPrivateOrReservedIpv6(rawIpv6: string): boolean {
  const norm = rawIpv6.toLowerCase();
  // Loopback and unspecified
  if (norm === '::1' || norm === '::' || norm === '0:0:0:0:0:0:0:1' || norm === '0:0:0:0:0:0:0:0') {
    return true;
  }
  // IPv4-mapped IPv6 (::ffff:192.168.1.1)
  if (norm.startsWith('::ffff:') || /^(?:0+:){5}ffff:/.test(norm)) {
    const v4Part = norm.split('ffff:')[1];
    if (v4Part) {
      const octets = parseIpv4Octets(v4Part);
      if (octets && isPrivateOrReservedIpv4(...octets)) return true;
    }
    return true;
  }
  // Unique local fc00::/7 (fc.. or fd..)
  if (norm.startsWith('fc') || norm.startsWith('fd')) return true;
  // Link-local fe80::/10 (fe8.., fe9.., fea.., feb..)
  if (/^fe[89ab]/i.test(norm)) return true;
  // Site-local fec0::/10
  if (/^fec[0-9a-f]/i.test(norm)) return true;
  // Multicast ff00::/8
  if (norm.startsWith('ff')) return true;
  // Documentation 2001:db8::/32
  if (norm.startsWith('2001:db8:') || norm.startsWith('2001:0db8:')) return true;
  // Discard prefix 100::/64
  if (norm.startsWith('100::')) return true;
  // 64:ff9b::/96
  if (norm.startsWith('64:ff9b:')) return true;

  return false;
}

/**
 * Checks whether a URL points to a public, routable web destination.
 * Rejects private RFC 1918 subnets, loopback, link-local, cloud metadata,
 * and internal mDNS/LAN domain names.
 */
export function isPublicWebUrl(rawUrl: string | URL): boolean {
  let parsed: URL;
  try {
    parsed = typeof rawUrl === 'string' ? new URL(rawUrl) : rawUrl;
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const hostname = canonicalHostname(parsed.hostname);
  if (
    !hostname
    || parsed.username
    || parsed.password
    || FORBIDDEN_HOSTS.has(hostname)
    || hostname.endsWith('.local')
    || hostname.endsWith('.internal')
    || hostname.endsWith('.lan')
    || hostname.endsWith('.home')
    || hostname.endsWith('.corp')
    || LOOPBACK_HOSTS.has(hostname)
  ) {
    return false;
  }

  const literal = stripIpv6Brackets(hostname);

  // Check IPv4
  const v4Octets = parseIpv4Octets(literal);
  if (v4Octets) {
    if (isPrivateOrReservedIpv4(...v4Octets)) {
      return false;
    }
    return true;
  }

  // Check IPv6
  if (literal.includes(':')) {
    if (isPrivateOrReservedIpv6(literal)) {
      return false;
    }
  }

  return true;
}
