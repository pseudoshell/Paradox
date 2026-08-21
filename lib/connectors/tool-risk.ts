/**
 * Conservative risk classification for connector (MCP) tools.
 *
 * The model decides when to invoke connector tools, so any tool capable of
 * mutating external state must be treated as a prompt-injection surface.
 * Classification is fail-closed: when the name and description carry no
 * recognizable read-only signal, the tool is classified state-changing.
 */

export type ConnectorToolRisk = 'read-only' | 'state-changing';

const READ_ONLY_NAME_PATTERN =
  /(?:^|[_\-\s])(search|list|get|fetch|read|query|find|lookup|show|view|retrieve|describe|check|count|history|log(s)?|status|health|whoami|me)(?:$|[_\-\s\d])/i;

const STATE_CHANGING_NAME_PATTERN =
  /(?:^|[_\-\s])(create|add|new|delete|del|remove|rm|destroy|update|edit|modify|patch|set|write|send|submit|post|reply|comment|invite|share|assign|merge|move|copy|clone|archive|unarchive|close|reopen|resolve|label|tag|milestone|deploy|release|publish|run|trigger|execute|invoke|cancel|retry|approve|reject|pay|purchase|transfer|rotate|revoke|grant|enable|disable|toggle)(?:$|[_\-\s\d])/i;

const READ_ONLY_DESCRIPTION_PATTERN =
  /\b(read[- ]only|retrieve[sd]?|list[sed]?|search(es|ed)?|fetch(es|ed)?|look ?up|get(s)? the|view(s|ing)?|check(s|ed)?|quer(y|ies|ied)|no (side effects|changes)|does not (change|modify|create|delete))\b/i;

export function classifyConnectorToolRisk(
  toolName: string,
  description: string | null | undefined,
): ConnectorToolRisk {
  if (STATE_CHANGING_NAME_PATTERN.test(toolName)) {
    return 'state-changing';
  }
  const nameReadsReadOnly = READ_ONLY_NAME_PATTERN.test(toolName);
  const descriptionMutates =
    typeof description === 'string'
    && STATE_CHANGING_NAME_PATTERN.test(description);
  if (nameReadsReadOnly && !descriptionMutates) {
    return 'read-only';
  }
  if (descriptionMutates) {
    return 'state-changing';
  }
  if (
    typeof description === 'string'
    && READ_ONLY_DESCRIPTION_PATTERN.test(description)
  ) {
    return 'read-only';
  }
  return 'state-changing';
}
