import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  MODEL_CREDENTIAL_PROVIDERS,
  parseProviderCredentialSelection,
} from '@/lib/credentials/provider-selection';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const preferenceInputSchema = z.object({
  provider: z.enum(MODEL_CREDENTIAL_PROVIDERS),
  preference: z.unknown(),
});

export async function GET(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.credentials.preferences',
      maxHits: 60,
      windowType: '1m',
      requireSameOrigin: false,
    });
    if (security instanceof Response) return security;

    const supabase = createSupabaseAdminClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.admin.getUserById(security.context.authUserId);

    if (error || !user) {
      return NextResponse.json({ preferences: {} }, { status: 200 });
    }

    const meta = (user.user_metadata as Record<string, unknown>) || {};
    const preferences =
      (meta.model_credential_preferences as Record<string, unknown>) || {};

    return NextResponse.json({ preferences }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to retrieve preferences' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.credentials.preferences',
      maxHits: 60,
      windowType: '1m',
      requireSameOrigin: true,
    });
    if (security instanceof Response) return security;

    const body = await request.json().catch(() => null);
    const parsed = preferenceInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid preference input format.' },
        { status: 400 },
      );
    }

    const { provider, preference } = parsed.data;
    let validatedPreference;
    try {
      validatedPreference = parseProviderCredentialSelection(preference);
    } catch {
      return NextResponse.json(
        { error: 'Invalid provider credential selection.' },
        { status: 400 },
      );
    }

    const supabase = createSupabaseAdminClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.admin.getUserById(security.context.authUserId);

    if (userError || !user) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }

    const existingMeta = (user.user_metadata as Record<string, unknown>) || {};
    const existingPrefs =
      (existingMeta.model_credential_preferences as Record<string, unknown>) || {};

    const updatedPrefs = {
      ...existingPrefs,
      [provider]: validatedPreference,
    };

    const { error: updateError } = await supabase.auth.admin.updateUserById(
      security.context.authUserId,
      {
        user_metadata: {
          ...existingMeta,
          model_credential_preferences: updatedPrefs,
        },
      },
    );

    if (updateError) {
      return NextResponse.json(
        { error: 'Failed to persist preference in cloud.' },
        { status: 500 },
      );
    }

    return NextResponse.json({
      success: true,
      preferences: updatedPrefs,
    });
  } catch (error) {
    return NextResponse.json(
      { error: 'Internal server error while persisting preference.' },
      { status: 500 },
    );
  }
}
