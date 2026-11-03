/**
 * The computer keeps its work under one directory. Every path the model sends
 * is resolved against it, so a tool call can never read or write outside it.
 */
export const SANDBOX_HOME = '/data/home';

export type SandboxPathResult =
  | { ok: true; path: string }
  | { ok: false; reason: string };

export function resolveSandboxPath(input: unknown): SandboxPathResult {
  if (typeof input !== 'string') {
    return { ok: false, reason: 'A path is required.' };
  }
  const raw = input.trim();
  if (!raw) return { ok: false, reason: 'A path is required.' };
  if (raw.includes('\0')) return { ok: false, reason: 'A path cannot contain a null byte.' };

  const segments = (raw.startsWith('/') ? raw : `${SANDBOX_HOME}/${raw}`).split('/');
  const resolved: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      resolved.pop();
      continue;
    }
    resolved.push(segment);
  }

  const path = `/${resolved.join('/')}`;
  if (path !== SANDBOX_HOME && !path.startsWith(`${SANDBOX_HOME}/`)) {
    return { ok: false, reason: `Files live under ${SANDBOX_HOME}.` };
  }
  return { ok: true, path };
}

export interface TruncatedOutput {
  text: string;
  truncated: boolean;
}

export function truncateOutput(text: string, maxChars: number): TruncatedOutput {
  if (text.length <= maxChars) return { text, truncated: false };
  return {
    text: `${text.slice(0, maxChars)}\n… output truncated at ${maxChars} characters`,
    truncated: true,
  };
}

export function firstLine(text: string, maxChars = 120): string {
  const line = text.split('\n').find((candidate) => candidate.trim().length > 0) ?? '';
  const trimmed = line.trim();
  return trimmed.length > maxChars ? `${trimmed.slice(0, maxChars)}…` : trimmed;
}
