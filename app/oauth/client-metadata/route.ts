import { NextResponse, type NextRequest } from 'next/server';
import {
  buildOAuthClientMetadataDocument,
  OAuthClientConfigurationError,
  parseOAuthClientRuntimeConfig,
} from '@/lib/connectors/oauth-client-config';

export function GET(request: NextRequest) {
  try {
    const config = parseOAuthClientRuntimeConfig({
      PARADOX_PUBLIC_ORIGIN: process.env.PARADOX_PUBLIC_ORIGIN,
    });
    const document = buildOAuthClientMetadataDocument(config);
    if (!document || request.nextUrl.origin !== config.canonicalOrigin) {
      return new NextResponse(null, { status: 404 });
    }
    return NextResponse.json(document, {
      headers: {
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      },
    });
  } catch (error) {
    if (error instanceof OAuthClientConfigurationError) {
      return new NextResponse(null, { status: 404 });
    }
    throw error;
  }
}
