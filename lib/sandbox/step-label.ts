/**
 * How a computer tool call reads in the task timeline. The stream carries the
 * call as `Executing <tool>: <detail>...`, and this turns that back into a
 * label a reader understands, or null for any other tool.
 */
export interface ComputerStepLabel {
  detail: string | null;
  label: string;
}

const LABELS: Record<string, string> = {
  list_files: 'Listing files',
  read_file: 'Reading file',
  run_code: 'Running code',
  screenshot: 'Taking screenshot',
  share_file: 'Sharing file',
  write_file: 'Writing file',
};

const STEP_PATTERN = /^Executing (list_files|read_file|run_code|screenshot|share_file|write_file)(?:: (.*?))?\.{3}$/;

export function describeComputerAction(toolName: string, input: unknown): string | null {
  const detail = (input ?? {}) as Record<string, unknown>;
  if (toolName === 'run_code' && typeof detail.command === 'string') {
    return firstLineOf(detail.command);
  }
  if (toolName === 'screenshot' && typeof detail.url === 'string') {
    return detail.url.trim() || null;
  }
  if (
    (toolName === 'read_file'
      || toolName === 'write_file'
      || toolName === 'share_file'
      || toolName === 'list_files')
    && typeof detail.path === 'string'
  ) {
    return detail.path.trim() || null;
  }
  return null;
}

export function parseComputerStep(stepText: string): ComputerStepLabel | null {
  const match = STEP_PATTERN.exec(stepText.trim());
  if (!match) return null;
  const [, toolName, detail] = match;
  const label = LABELS[toolName];
  if (!label) return null;
  return { detail: detail && detail.trim() ? detail.trim() : null, label };
}

function firstLineOf(text: string): string | null {
  const line = text.split('\n').find((candidate) => candidate.trim().length > 0)?.trim() ?? '';
  if (!line) return null;
  let label = line;
  for (const quote of ['"', "'", '`']) {
    if (!label.endsWith(quote)) continue;
    const occurrences = label.split(quote).length - 1;
    if (occurrences % 2 === 1) label = label.slice(0, -1).trimEnd();
  }
  if (!label) return null;
  return label.length > 100 ? `${label.slice(0, 100)}…` : label;
}
