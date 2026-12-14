import { type NextRequest, NextResponse } from 'next/server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { readComputerAccount } from '@/lib/sandbox/account.server';
import {
  findWorkspaceComputerCredential,
  resolveWorkspaceComputerKey,
} from '@/lib/sandbox/credentials.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** A personal read of the workspace's account: never cached, never shared. */
function statusResponse(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    headers: { 'Cache-Control': 'private, no-store' },
    status,
  });
}

/**
 * What the workspace's own Instabox account holds, for the Computer tab to show
 * after a key is saved. Read-only: it never creates a machine, so opening
 * settings costs the account nothing.
 */
export async function GET(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.computer.status',
      maxHits: 30,
      windowType: '1m',
      requireSameOrigin: false,
    });
    if (security instanceof Response) return security;

    const credential = await findWorkspaceComputerCredential(security.context);
    if (!credential) {
      return statusResponse({ connected: false, credential: null, machines: [], maxMachines: null });
    }
    const stored = {
      createdAt: credential.createdAt,
      hint: credential.hint,
      id: credential.id,
      label: credential.label,
      scopes: credential.scopes,
    };

    const apiKey = await resolveWorkspaceComputerKey(security.context, credential.id);
    if (!apiKey) {
      return statusResponse({
        connected: true,
        credential: stored,
        error: 'The saved Instabox key could not be read. Replace it to reconnect.',
        machines: [],
        maxMachines: null,
      });
    }

    try {
      const account = await readComputerAccount(apiKey);
      return statusResponse({ connected: true, credential: stored, ...account });
    } catch (error) {
      const message = (error as { message?: unknown } | null)?.message;
      return statusResponse({
        connected: true,
        credential: stored,
        error: typeof message === 'string' && message.trim()
          ? message.trim()
          : 'Instabox did not answer. Try again in a moment.',
        machines: [],
        maxMachines: null,
      });
    }
  } catch {
    return statusResponse({ error: 'Status is unavailable right now.' }, 500);
  }
}
