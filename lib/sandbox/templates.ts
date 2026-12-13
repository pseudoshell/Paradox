/**
 * The machine images a workspace can choose from. Kept free of server imports
 * so the settings UI and the sandbox service read one list, and so the parsing
 * of a saved choice can be tested without a database.
 */

/**
 * Only images with a desktop and a browser: the agent captures pages and the
 * desktop, and Instabox's `ci` image has neither, so offering it would offer
 * tools that cannot work.
 */
export const COMPUTER_TEMPLATES = ['agent-browser', 'android', 'omarchy'] as const;

export type ComputerTemplate = (typeof COMPUTER_TEMPLATES)[number];

export const DEFAULT_COMPUTER_TEMPLATE: ComputerTemplate = 'agent-browser';

/** The scope a saved credential carries to remember which image it uses. */
export const COMPUTER_TEMPLATE_SCOPE_PREFIX = 'template:';

export function isComputerTemplate(value: unknown): value is ComputerTemplate {
  return typeof value === 'string'
    && (COMPUTER_TEMPLATES as readonly string[]).includes(value);
}

/** The machine image saved with a key, or the default when it names none. */
export function templateOfScopes(scopes: readonly string[] | null | undefined): ComputerTemplate {
  const scope = scopes?.find((entry) => entry.startsWith(COMPUTER_TEMPLATE_SCOPE_PREFIX));
  const candidate = scope?.slice(COMPUTER_TEMPLATE_SCOPE_PREFIX.length);
  return isComputerTemplate(candidate) ? candidate : DEFAULT_COMPUTER_TEMPLATE;
}
