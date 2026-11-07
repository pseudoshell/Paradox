import 'server-only';

import type { ChatRequestMessage } from '@/app/api/chat/_lib/types';
import { openRouterFileInputsAllowed } from './openrouter-file-inputs.server';
import { pdfNamesInRequest } from './pdf-inputs';

interface ModelIdentity {
  id: string;
  name: string;
  provider: string;
}

/**
 * Why a request carrying PDFs cannot be sent, or null when it can. Only
 * OpenRouter is guarded: it charges file input against a minimum balance, so a
 * model that reads PDFs fine elsewhere still refuses them on a free account.
 * The alternative is a failed stream with a vendor message the chat cannot use.
 */
export async function pdfInputRefusal(input: {
  apiKey: string | null;
  messages: ChatRequestMessage[];
  model: ModelIdentity;
}): Promise<string | null> {
  if (input.model.provider !== 'openrouter') return null;
  if (!input.apiKey) return null;

  const names = pdfNamesInRequest(input.messages);
  if (names.length === 0) return null;

  const allowed = await openRouterFileInputsAllowed(input.apiKey);
  if (allowed) return null;

  const what = names.length === 1 ? `“${names[0]}”` : `${names.length} PDFs`;
  return `OpenRouter only accepts file attachments on accounts holding at least $0.50 of balance, so ${what} cannot be sent to ${input.model.name}. Add credits on OpenRouter, or switch to a model like Gemini that reads PDFs on your current plan.`;
}
