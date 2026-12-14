import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SharedChatView } from '@/components/share/SharedChatView';
import { requireServerActorContext } from '@/lib/auth/server';
import { hasSupabaseAuthCookie } from '@/lib/auth/http';
import { cookies } from 'next/headers';
import { DEFAULT_MODEL_ID, findModelConfig } from '@/lib/models';
import { ShareNotFoundError } from '@/lib/sharing/errors';
import { chatSharingService } from '@/lib/sharing/service.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface SharedChatPageProps {
  params: Promise<{ token: string }>;
}

const loadShare = cache(async (token: string) => {
  try {
    return await chatSharingService.read(token);
  } catch (error) {
    if (error instanceof ShareNotFoundError) return null;
    throw error;
  }
});

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'recently' : dateFormatter.format(date);
}

export async function generateMetadata({ params }: SharedChatPageProps): Promise<Metadata> {
  const { token } = await params;
  const share = await loadShare(token);

  if (!share) {
    return {
      robots: { follow: false, index: false },
      title: 'Shared conversation · Paradox',
    };
  }

  return {
    description: `A shared conversation from Paradox.`,
    robots: { follow: false, index: false },
    title: `${share.snapshot.chat.title} · Paradox`,
  };
}

async function resolveViewer(): Promise<boolean> {
  const cookieStore = await cookies();
  if (!hasSupabaseAuthCookie(cookieStore.getAll())) return false;
  try {
    await requireServerActorContext();
    return true;
  } catch {
    return false;
  }
}

export default async function SharedChatPage({ params }: SharedChatPageProps) {
  const { token } = await params;
  const share = await loadShare(token);
  if (!share) notFound();

  const signedIn = await resolveViewer();
  const model = findModelConfig(share.snapshot.chat.modelId) ??
    findModelConfig(DEFAULT_MODEL_ID);

  return (
    <SharedChatView
      artifactsByMessageId={share.artifactsByMessageId}
      capturedAtLabel={formatDate(share.snapshot.capturedAt)}
      modelLabel={model?.name ?? share.snapshot.chat.modelId}
      publishedAtLabel={formatDate(share.publishedAt)}
      signedIn={signedIn}
      snapshot={share.snapshot}
      token={token}
    />
  );
}
