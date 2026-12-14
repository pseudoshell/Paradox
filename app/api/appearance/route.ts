import { NextResponse, type NextRequest } from 'next/server';
import { createProductId } from '@/lib/cloud/ids';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { readBackground, clearBackground, writeBackground } from '@/lib/appearance/repository.server';
import { toAppearanceState } from '@/lib/appearance/state';
import {
  deleteBackgroundObject,
  pruneBackgroundObjects,
  putBackgroundObject,
} from '@/lib/appearance/storage.server';
import { backgroundObjectKey, validateBackgroundUpload } from '@/lib/appearance/validation';
import { DEFAULT_BACKGROUND_OPACITY, MAX_BACKGROUND_BYTES } from '@/lib/appearance/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function appearanceResponse(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    headers: { 'Cache-Control': 'private, no-store' },
    status,
  });
}

function readOpacityPercent(value: FormDataEntryValue | null): number | null {
  if (typeof value !== 'string') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) return null;
  return parsed;
}

export async function GET(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.appearance.read',
      maxHits: 60,
      requireSameOrigin: false,
      windowType: '1m',
    });
    if (security instanceof Response) return security;

    const background = await readBackground({
      actorId: security.context.actorId,
      workspaceId: security.context.workspaceId,
    });
    return appearanceResponse(toAppearanceState(background));
  } catch {
    return appearanceResponse({ error: 'Appearance is unavailable right now.' }, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.appearance.write',
      maxHits: 60,
      windowType: '1h',
    });
    if (security instanceof Response) return security;

    const declaredLength = Number(request.headers.get('content-length') ?? '0');
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BACKGROUND_BYTES + 64 * 1024) {
      return appearanceResponse({ error: 'That image is larger than 8 MB.' }, 413);
    }

    const form = await request.formData();
    const file = form.get('file');
    const lightFile = form.get('fileLight');
    if (!(file instanceof File) || !(lightFile instanceof File)) {
      return appearanceResponse({ error: 'Choose an image to use as a background.' }, 400);
    }

    const validated = validateBackgroundUpload({
      byteSize: file.size,
      mimeType: file.type,
    });
    if ('error' in validated) {
      return appearanceResponse({ error: validated.error }, 400);
    }

    const opacity = {
      dark: readOpacityPercent(form.get('opacityDark')) ?? DEFAULT_BACKGROUND_OPACITY.dark,
      light: readOpacityPercent(form.get('opacityLight')) ?? DEFAULT_BACKGROUND_OPACITY.light,
    };
    const bytes = await file.arrayBuffer();
    const lightBytes = await lightFile.arrayBuffer();
    const nonce = createProductId();
    const objectKey = backgroundObjectKey({
      actorId: security.context.actorId,
      mimeType: validated.mimeType,
      nonce,
      workspaceId: security.context.workspaceId,
    });
    const objectKeyLight = backgroundObjectKey({
      actorId: security.context.actorId,
      mimeType: validated.mimeType,
      nonce: `${nonce}-light`,
      workspaceId: security.context.workspaceId,
    });

    await Promise.all([
      putBackgroundObject({ bytes, contentType: validated.mimeType, objectKey }),
      putBackgroundObject({ bytes: lightBytes, contentType: validated.mimeType, objectKey: objectKeyLight }),
    ]);

    const { previousObjectKeys } = await writeBackground({
      actorId: security.context.actorId,
      byteSize: bytes.byteLength,
      mimeType: validated.mimeType,
      objectKey,
      objectKeyLight,
      opacity,
      updatedAt: new Date().toISOString(),
      workspaceId: security.context.workspaceId,
    });

    // The new row is the source of truth; the renditions it replaced are
    // unreachable now, so this delete is cleanup rather than part of the swap.
    const stale = previousObjectKeys.filter(
      key => key !== objectKey && key !== objectKeyLight,
    );
    await Promise.all(stale.map(key => deleteBackgroundObject(key)));

    // The swap is authoritative; anything else in the folder is a leftover from
    // an earlier attempt and can go, including this one if it half-failed.
    await pruneBackgroundObjects({
      actorId: security.context.actorId,
      keep: [objectKey, objectKeyLight],
      workspaceId: security.context.workspaceId,
    });

    const background = await readBackground({
      actorId: security.context.actorId,
      workspaceId: security.context.workspaceId,
    });
    return appearanceResponse(toAppearanceState(background));
  } catch {
    return appearanceResponse({ error: 'The background could not be saved.' }, 500);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.appearance.remove',
      maxHits: 20,
      windowType: '1h',
    });
    if (security instanceof Response) return security;

    const { previousObjectKeys } = await clearBackground({
      actorId: security.context.actorId,
      workspaceId: security.context.workspaceId,
    });
    await Promise.all(previousObjectKeys.map(key => deleteBackgroundObject(key)));
    await pruneBackgroundObjects({
      actorId: security.context.actorId,
      keep: [],
      workspaceId: security.context.workspaceId,
    });

    return appearanceResponse(toAppearanceState(null));
  } catch {
    return appearanceResponse({ error: 'The background could not be removed.' }, 500);
  }
}
