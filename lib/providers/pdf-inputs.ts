/**
 * What a request would send to a provider as file input, and whether the
 * provider will take it. Kept free of server imports so the rules can be tested
 * without a network or a running app.
 */
export const MIN_FILE_INPUT_BALANCE_USD = 0.5;

export interface PdfBearingMessage {
  attachments?: Array<{ category?: string; name?: string; url?: string } | null> | null;
  pdfs?: Array<{ data?: string; name?: string } | null> | null;
}

function isSafeUrl(url: unknown): url is string {
  return typeof url === 'string'
    && (url.startsWith('data:') || url.startsWith('http://') || url.startsWith('https://'));
}

/** The PDFs a request would send, counted the way the message formatter does. */
export function pdfNamesInRequest(messages: PdfBearingMessage[] | null | undefined): string[] {
  const names: string[] = [];
  for (const message of messages ?? []) {
    for (const pdf of message.pdfs ?? []) {
      if (pdf && isSafeUrl(pdf.data) && pdf.name) names.push(pdf.name);
    }
    for (const attachment of message.attachments ?? []) {
      if (attachment?.category === 'pdf' && isSafeUrl(attachment.url)) {
        names.push(String(attachment.name ?? 'document.pdf'));
      }
    }
  }
  return names;
}

/**
 * Whether a request carrying files will be accepted. An unreadable balance
 * counts as allowed: the provider stays the authority, and a stale reading must
 * not block a turn that would otherwise work.
 */
export function allowsFileInputs(balanceUsd: number | null): boolean {
  if (balanceUsd === null) return true;
  return balanceUsd >= MIN_FILE_INPUT_BALANCE_USD;
}
