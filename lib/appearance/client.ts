'use client';

import { prepareBackgroundImage } from './compress';
import type { AppearanceState } from './types';

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error ?? 'That did not work. Try again.';
  } catch {
    return 'That did not work. Try again.';
  }
}

export async function fetchAppearance(): Promise<AppearanceState> {
  const response = await fetch('/api/appearance', { cache: 'no-store' });
  if (!response.ok) throw new Error(await readError(response));
  return (await response.json()) as AppearanceState;
}

export async function uploadBackgroundImage(file: File): Promise<AppearanceState> {
  const prepared = await prepareBackgroundImage(file);
  const body = new FormData();
  body.append('file', prepared.dark, file.name);
  body.append('fileLight', prepared.light, file.name);
  body.append('opacityDark', String(prepared.opacity.dark));
  body.append('opacityLight', String(prepared.opacity.light));

  const response = await fetch('/api/appearance', { method: 'POST', body });
  if (!response.ok) throw new Error(await readError(response));
  return (await response.json()) as AppearanceState;
}

export async function removeBackgroundImage(): Promise<AppearanceState> {
  const response = await fetch('/api/appearance', { method: 'DELETE' });
  if (!response.ok) throw new Error(await readError(response));
  return (await response.json()) as AppearanceState;
}
