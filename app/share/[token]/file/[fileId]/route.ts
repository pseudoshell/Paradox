import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { PRIVATE_FILE_BUCKET } from '@/lib/files/storage';
import { chatShareRepository } from '@/lib/sharing/repository.server';
import { chatSharingService } from '@/lib/sharing/service.server';
import type { ProductId } from '@/lib/cloud/ids';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SIGNED_URL_TTL_SECONDS = 120;

interface SharedFileRouteContext {
  params: Promise<{ fileId: string; token: string }>;
}

/**
 * Serves a file that belongs to a published chat. Authorization is the share
 * itself: the token must still resolve to a live share, and the file id must
 * appear in that share's snapshot, so a file added to the chat after the
 * snapshot was taken can never be reached through this route.
 *
 * The bytes are handed off to a short-lived storage URL rather than proxied so
 * range requests (PDF viewers, video) work without re-implementing them here.
 */
export async function GET(
  request: NextRequest,
  routeContext: SharedFileRouteContext,
) {
  const { fileId, token } = await routeContext.params;

  try {
    const share = await chatSharingService.readWithoutCountingView(token);
    if (!share) return notFound();

    const allowed = share.snapshot.messages.some(message =>
      message.attachments.some(attachment => attachment.fileId === fileId),
    );
    if (!allowed) return notFound();

    const file = await chatShareRepository.readSharedFile(share.chatId as ProductId, fileId);
    if (!file) return notFound();

    const client = createSupabaseAdminClient();
    const { data, error } = await client.storage
      .from(PRIVATE_FILE_BUCKET)
      .createSignedUrl(file.storageObjectKey, SIGNED_URL_TTL_SECONDS);

    if (error || !data?.signedUrl) return notFound();

    return NextResponse.redirect(data.signedUrl, {
      headers: { 'Cache-Control': 'private, no-store' },
      status: 302,
    });
  } catch {
    return notFound();
  }
}

function notFound(): NextResponse {
  return new NextResponse(null, {
    headers: { 'Cache-Control': 'private, no-store' },
    status: 404,
  });
}
