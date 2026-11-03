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
  write_file: 'Writing file',
};

const STEP_PATTERN = /^Executing (list_files|read_file|run_code|write_file)(?:: (.*?))?\.{3}$/;

export function describeComputerAction(toolName: string, input: unknown): string | null {
  const detail = (input ?? {}) as Record<string, unknown>;
  if (toolName === 'run_code' && typeof detail.command === 'string') {
    return firstLineOf(detail.command);
  }
  if ((toolName === 'read_file' || toolName === 'write_file' || toolName === 'list_files')
    && typeof detail.path === 'string') {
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
  const trimmed = line.replace(/["'`]+$/, '').trim();
  if (!trimmed) return null;
  return trimmed.length > 100 ? `${trimmed.slice(0, 100)}…` : trimmed;
}
