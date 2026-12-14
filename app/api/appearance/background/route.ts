import { NextResponse, type NextRequest } from 'next/server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { readBackground } from '@/lib/appearance/repository.server';
import { readBackgroundObject } from '@/lib/appearance/storage.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * The bytes behind the appearance row, served first party so the browser never
 * holds a storage URL. The query carries the row's version, which is why the
 * response can be cached hard: a replacement is a different URL.
 */
export async function GET(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.appearance.image',
      maxHits: 240,
      requireSameOrigin: false,
      windowType: '1m',
    });
    if (security instanceof Response) return security;

    const background = await readBackground({
      actorId: security.context.actorId,
      workspaceId: security.context.workspaceId,
    });
    if (!background) return new NextResponse(null, { status: 404 });

    const variant = request.nextUrl.searchParams.get('variant') === 'light' ? 'light' : 'dark';
    const objectKey = variant === 'light' ? background.objectKeyLight : background.objectKey;
    const object = await readBackgroundObject(objectKey);
    if (!object) return new NextResponse(null, { status: 404 });

    const version = encodeURIComponent(background.updatedAt);
    return new NextResponse(object.bytes, {
      headers: {
        'Cache-Control': 'private, max-age=31536000, immutable',
        'Content-Length': String(object.bytes.byteLength),
        'Content-Type': background.mimeType,
        ETag: `"${version}-${variant}"`,
      },
      status: 200,
    });
  } catch {
    return new NextResponse(null, { status: 500 });
  }
}
