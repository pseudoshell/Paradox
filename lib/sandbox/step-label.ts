/**
 * How a computer tool call reads in the task timeline. The stream carries the
 * call as `Executing <tool>: <detail>...`, and this turns that back into a
 * label a reader understands, or null for any other tool.
 */
export interface ComputerStepLabel {
  detail: string | null;
  label: string;
  /** The tool that ran, so the timeline can give each kind its own icon. */
  tool: string;
}

/**
 * The longest command the timeline carries. Long enough that a real one-liner
 * is shown in full when a reader expands it, short enough that a generated
 * script cannot bloat the message that records the step.
 */
export const MAX_STEP_DETAIL_CHARS = 2_000;

const LABELS: Record<string, string> = {
  list_files: 'Listing files',
  read_file: 'Reading file',
  run_code: 'Running code',
  screenshot: 'Taking screenshot',
  share_file: 'Sharing file',
  write_file: 'Writing file',
};

const STEP_PATTERN = /^Executing (list_files|read_file|run_code|screenshot|share_file|write_file)(?:: ([\s\S]*?))?\.{3}$/;

export function describeComputerAction(toolName: string, input: unknown): string | null {
  const detail = (input ?? {}) as Record<string, unknown>;
  if (toolName === 'run_code' && typeof detail.command === 'string') {
    return capDetail(detail.command);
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
  const trimmedDetail = detail && detail.trim() ? detail.trim() : null;
  // The same tool captures a page or the desktop, and those are not the same
  // thing to a reader, so the label follows what was captured.
  const label = toolName === 'screenshot' && trimmedDetail ? 'Capturing page' : LABELS[toolName];
  if (!label) return null;
  return { detail: trimmedDetail, label, tool: toolName };
}

/** The whole command, bounded, so a reader can open it and see what ran. */
function capDetail(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  return trimmed.length > MAX_STEP_DETAIL_CHARS
    ? `${trimmed.slice(0, MAX_STEP_DETAIL_CHARS).trimEnd()}…`
    : trimmed;
}

/**
 * The one line the timeline shows before a command is expanded: the first line
 * that carries something, without the dangling quote a cut multi-line command
 * leaves behind.
 */
export function previewOfDetail(detail: string): string {
  const line = detail.split('\n').find((candidate) => candidate.trim().length > 0)?.trim() ?? '';
  let preview = line;
  for (const quote of ['"', "'", '`']) {
    if (!preview.endsWith(quote)) continue;
    const occurrences = preview.split(quote).length - 1;
    if (occurrences % 2 === 1) preview = preview.slice(0, -1).trimEnd();
  }
  return preview;
}
