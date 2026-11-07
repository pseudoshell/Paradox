/**
 * What to tell someone when the model provider refuses a request.
 *
 * The vendor message is written for an operator ("This request requires at
 * least $0.50 in balance for files") and ours was generic enough to be useless
 * ("The model response could not be completed"), so a turn that failed on
 * money, plan or permission read as a bug. These map the causes a person can
 * act on, and keep the vendor wording for everything else.
 */
export const GENERIC_PROVIDER_FAILURE =
  'The model response could not be completed. Please try again.';

const RULES: Array<{ pattern: RegExp; describe: (message: string) => string }> = [
  {
    pattern: /balance for files|requires at least \$[\d.]+ in balance/i,
    describe: () =>
      'This model’s provider needs at least $0.50 of balance to accept file attachments. Add credits, or switch to a model that reads PDFs natively.',
  },
  {
    pattern: /insufficient (credits|balance|quota)|no credit|payment required|\b402\b/i,
    describe: () =>
      'This model’s provider reports no credit left for this request. Add credits with the provider, or switch models.',
  },
  {
    pattern: /not available in your subscription tier|subscription tier|plan does not include/i,
    describe: () =>
      'This model is not included in the provider plan behind the configured key. Switch models, or upgrade the provider plan.',
  },
  {
    pattern: /rate limit|too many requests|\b429\b/i,
    describe: () => 'The provider is rate limiting this key. Try again in a moment.',
  },
  {
    pattern: /no permission|unauthori[sz]ed|forbidden|\b403\b|invalid api key|invalid_key|no auth/i,
    describe: () =>
      'The configured key is not allowed to use this model. Check the key’s permissions in the provider dashboard, or switch models.',
  },
];

/** The reason a provider refused, in words a person can act on. */
export function describeProviderFailure(message: string | null | undefined): string {
  const text = typeof message === 'string' ? message.trim() : '';
  if (!text) return GENERIC_PROVIDER_FAILURE;
  for (const rule of RULES) {
    if (rule.pattern.test(text)) return rule.describe(text);
  }
  return GENERIC_PROVIDER_FAILURE;
}

/**
 * Whether a failure sentence was written for the person reading it, rather than
 * being a transport or SDK exception. The chat client hides raw exceptions
 * behind one generic sentence; these must survive that, or a refusal that says
 * exactly what to do reads as a bug.
 */
const ACTIONABLE_OPENINGS = [
  ...RULES.map((rule) => rule.describe('').slice(0, 28)),
  'OpenRouter only accepts file',
];

export function isActionableFailureMessage(message: string | null | undefined): boolean {
  const text = typeof message === 'string' ? message.trim() : '';
  if (!text) return false;
  return ACTIONABLE_OPENINGS.some((opening) => text.startsWith(opening));
}
