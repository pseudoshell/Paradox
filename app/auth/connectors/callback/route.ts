export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  CONNECTOR_OAUTH_CHANNEL_NAME,
  CONNECTOR_OAUTH_ERROR_TYPE,
  CONNECTOR_OAUTH_SUCCESS_TYPE,
} from '@/lib/connectors/oauth-handoff';
import { connectorOAuthService } from '@/lib/connectors/oauth-service.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import type { RequestSecurityResult } from '@/lib/security/request-guard.server';

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  const providerError = url.searchParams.get('error');
  let security: RequestSecurityResult | null = null;
  try {
    const result = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.connectors.oauth.callback',
      maxHits: 10,
      windowType: '1m',
      requireSameOrigin: false,
    });
    if (result instanceof Response) return result;
    security = result;
    if (providerError || !state || !code) throw new Error('OAUTH_CALLBACK_REJECTED');
    const receipt = await connectorOAuthService.completeAuthorization(state, code);
    await logRequestSecurityEvent(request, security.context, {
      details: { outcome: 'success', replayed: receipt.replayed },
      eventType: 'connector.oauth_authorized',
      targetResource: `connector:${receipt.installationId}`,
    });
    return callbackPage({
      installationId: receipt.installationId,
      message: 'Authorization completed. Paradox is synchronizing the connector.',
      success: true,
    });
  } catch {
    if (security) {
      await logRequestSecurityEvent(request, security.context, {
        details: {
          hasProviderError: Boolean(providerError),
          outcome: 'failure',
        },
        eventType: 'connector.oauth_failed',
      });
    }
    return callbackPage({
      message: 'Authorization could not be completed. Return to Paradox and try again.',
      success: false,
    });
  }
}

function callbackPage(result: {
  installationId?: string;
  message: string;
  success: boolean;
}): Response {
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const payload = JSON.stringify({
    type: result.success ? CONNECTOR_OAUTH_SUCCESS_TYPE : CONNECTOR_OAUTH_ERROR_TYPE,
    installationId: result.installationId ?? null,
  }).replaceAll('<', '\\u003c');
  const title = result.success ? 'Connector authorized' : 'Authorization failed';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>body{font-family:system-ui,sans-serif;background:#111;color:#eee;display:grid;min-height:100vh;place-items:center;margin:0}main{max-width:28rem;padding:2rem;text-align:center}p{color:#aaa;line-height:1.5}a{color:#fff}button{margin-top:.5rem;border:0;border-radius:999px;background:#eee;color:#111;font:inherit;font-size:.875rem;padding:.5rem 1rem;cursor:pointer}button:hover{background:#fff}</style></head>
<body><main><h1>${title}</h1><p>${result.message}</p><p><a href="/apps">Return to Paradox</a></p>
<div id="close-row" hidden><button id="close-window" type="button">Close window</button><p id="countdown-note" hidden>Returning Paradox to the app in a moment…</p><p id="close-hint" hidden>This window cannot close itself — close the tab instead.</p></div></main>
<script nonce="${nonce}">var payload=${payload};var appsUrl="/apps?connector_oauth=success&installation="+encodeURIComponent(${JSON.stringify(result.installationId ?? '')});try{var channel=new BroadcastChannel(${JSON.stringify(CONNECTOR_OAUTH_CHANNEL_NAME)});channel.postMessage(payload);channel.close()}catch(error){}if(window.opener){try{window.opener.postMessage(payload,window.location.origin)}catch(error){}}var closeRow=document.getElementById('close-row');var hint=document.getElementById('close-hint');var button=document.getElementById('close-window');function revealHint(){if(hint)hint.hidden=false}function leave(){window.location.replace(appsUrl)}if(button){button.addEventListener('click',function(){window.close();setTimeout(revealHint,400)})}window.close();if(!window.closed&&closeRow){closeRow.hidden=false;if(${result.success}){var countdownNote=document.getElementById('countdown-note');if(countdownNote)countdownNote.hidden=false;setTimeout(leave,4000)}}</script>
</body></html>`;
  return new Response(html, {
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
      'Content-Type': 'text/html; charset=utf-8',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
    status: result.success ? 200 : 400,
  });
}
