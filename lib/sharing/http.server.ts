import 'server-only';

import { NextResponse } from 'next/server';
import { ForbiddenError } from '@/lib/auth/context';
import { UnauthenticatedError } from '@/lib/auth/identity';
import { SharingError } from './errors';
import type { ChatShareStatus, SharedChatReadModel } from './types';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function errorResponse(
  code: string,
  message: string,
  status: number,
  retryable: boolean,
): NextResponse {
  return NextResponse.json(
    { code, error: message, retryable },
    { status, headers: NO_STORE },
  );
}

export function sharingApiErrorResponse(error: unknown): NextResponse {
  if (error instanceof UnauthenticatedError) {
    return errorResponse(error.code, error.message, error.status, false);
  }
  if (error instanceof ForbiddenError) {
    return errorResponse(error.code, error.message, error.status, false);
  }
  if (error instanceof SharingError) {
    return errorResponse(error.code, error.message, error.status, error.retryable);
  }
  console.error('chat sharing request failed:', error);
  return errorResponse(
    'SHARE_UNAVAILABLE',
    'The sharing operation could not be completed.',
    500,
    true,
  );
}

export interface ShareStatusPayload {
  messageCount: number;
  published: boolean;
  publishedAt: string | null;
  shareId: string | null;
  snapshotUpdatedAt: string | null;
  token: string | null;
  viewCount: number;
}

export function shareStatusResponse(status: ChatShareStatus): NextResponse {
  const payload: ShareStatusPayload = {
    messageCount: status.messageCount,
    published: status.published,
    publishedAt: status.publishedAt,
    shareId: status.shareId,
    snapshotUpdatedAt: status.snapshotUpdatedAt,
    token: status.token,
    viewCount: status.viewCount,
  };
  return NextResponse.json(payload, { headers: NO_STORE });
}

export function shareReadResponse(share: SharedChatReadModel): NextResponse {
  return NextResponse.json(
    {
      messageCount: share.messageCount,
      publishedAt: share.publishedAt,
      snapshot: share.snapshot,
      snapshotUpdatedAt: share.snapshotUpdatedAt,
      snapshotVersion: share.snapshotVersion,
    },
    { headers: NO_STORE },
  );
}
