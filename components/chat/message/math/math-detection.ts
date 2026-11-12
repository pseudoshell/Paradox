/**
 * Whether a reply should pay for the math renderer.
 *
 * Kept deliberately broad: a reply mentioning a price counts, and the math
 * plugin set therefore has to stay a superset of the basic one, or a table
 * sharing a reply with a dollar sign loses its tables. See katex-plugin-list.
 */
export function hasMathContent(text: string): boolean {
  return text.includes('$') || text.includes('\\(') || text.includes('\\[');
}
