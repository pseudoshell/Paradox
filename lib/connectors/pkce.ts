import { createHash, randomBytes } from 'node:crypto';

export interface PkcePair {
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  codeVerifier: string;
}

export function base64UrlEncode(buffer: Buffer): string {
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function generatePkcePair(verifierLength = 64): PkcePair {
  const length = Math.max(43, Math.min(128, verifierLength));
  const rawBytes = randomBytes(Math.ceil((length * 3) / 4));
  const codeVerifier = base64UrlEncode(rawBytes).slice(0, length);

  const hash = createHash('sha256').update(codeVerifier).digest();
  const codeChallenge = base64UrlEncode(hash);

  return {
    codeChallenge,
    codeChallengeMethod: 'S256',
    codeVerifier,
  };
}

export function verifyPkceChallenge(
  codeVerifier: string,
  expectedChallenge: string,
): boolean {
  if (!codeVerifier || !expectedChallenge) return false;
  const hash = createHash('sha256').update(codeVerifier).digest();
  const actualChallenge = base64UrlEncode(hash);
  return actualChallenge === expectedChallenge;
}
