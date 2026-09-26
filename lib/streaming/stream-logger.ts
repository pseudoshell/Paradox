/**
 * Stream and Chat Logging Controller
 * 
 * Controls output detail between local testing and live production:
 * - Local development (or CHAT_STREAM_VERBOSE=true): preserves live word-by-word streaming,
 *   reasoning traces, and full tool result inspection in the author's terminal.
 * - Production (NODE_ENV=production): suppresses per-token / per-chunk writes to avoid
 *   leaking user chat content into platform logs and to prevent SSE throughput degradation,
 *   logging only metadata, tool names, and counts.
 */

export function isVerboseStreamLoggingEnabled(): boolean {
  const flag = process.env.CHAT_STREAM_VERBOSE?.toLowerCase().trim();
  if (flag === 'true' || flag === '1') return true;
  if (flag === 'false' || flag === '0') return false;
  return process.env.NODE_ENV !== 'production';
}

export const streamLogger = {
  isVerbose(): boolean {
    return isVerboseStreamLoggingEnabled();
  },

  logPartType(partType: string): void {
    if (isVerboseStreamLoggingEnabled()) {
      console.log(`[CHAT] Part type: ${partType}`);
    }
  },

  logReasoningDelta(text: string): void {
    if (isVerboseStreamLoggingEnabled()) {
      console.log(`[CHAT reasoning-delta] text: "${text}"`);
    }
  },

  logTextDelta(text: string): void {
    if (isVerboseStreamLoggingEnabled()) {
      console.log(`[CHAT text-delta] text: "${text}"`);
    }
  },

  logToolInputDelta(delta: unknown): void {
    if (isVerboseStreamLoggingEnabled()) {
      console.log(
        `[CHAT] Tool input delta: delta="${delta}", type=${typeof delta}`,
      );
    }
  },

  logToolCall(toolName: string, part?: unknown, input?: unknown): void {
    if (isVerboseStreamLoggingEnabled()) {
      console.log(
        '[CHAT] Tool call part object keys:',
        part && typeof part === 'object' ? Object.keys(part) : [],
      );
      console.log('[CHAT] Tool call part object JSON:', JSON.stringify(part));
      console.log(`[CHAT] Tool call: name=${toolName}, input=`, JSON.stringify(input));
    } else {
      console.log(`[CHAT] Tool call: name=${toolName}`);
    }
  },

  logToolResult(toolName: string, part?: unknown, resultsCount?: number): void {
    if (isVerboseStreamLoggingEnabled()) {
      console.log('[CHAT] Tool result part object JSON:', JSON.stringify(part));
      console.log(`[CHAT] Tool result: name=${toolName}`);
    } else {
      if (typeof resultsCount === 'number') {
        console.log(`[CHAT] Tool result: name=${toolName}, count=${resultsCount}`);
      } else {
        console.log(`[CHAT] Tool result: name=${toolName}`);
      }
    }
  },

  logEnqueuedSearch(toolName: string, target?: string): void {
    if (isVerboseStreamLoggingEnabled()) {
      if (toolName === 'webSearch') {
        console.log(`[CHAT] Enqueuing search-loading for query: "${target || ''}"`);
      } else if (toolName === 'browsePage') {
        console.log(`[CHAT] Enqueuing search-loading for browsePage: "${target || ''}"`);
      } else if (toolName === 'mapWebsite') {
        console.log(`[CHAT] Enqueuing search-loading for mapWebsite: "${target || ''}"`);
      } else {
        console.log(`[CHAT] Enqueuing search-loading for proxy tool: "${toolName}"`);
      }
    } else {
      console.log(`[CHAT] Enqueuing tool execution: ${toolName}`);
    }
  },

  logWarnEmptyToolQuery(toolInput: unknown): void {
    if (isVerboseStreamLoggingEnabled()) {
      console.warn('[CHAT] Tool call query is empty!', JSON.stringify(toolInput));
    } else {
      console.warn('[CHAT] Tool call query is empty!');
    }
  },

  logFormattedMessages(formattedMessages: Array<{ role: string; content?: unknown }>): void {
    if (isVerboseStreamLoggingEnabled()) {
      console.log(
        '[CHAT formattedMessages]',
        JSON.stringify(
          formattedMessages.map((message: any) => ({
            role: message.role,
            contentType: typeof message.content,
            snippet:
              typeof message.content === 'string'
                ? message.content.substring(0, 80)
                : 'parts',
          })),
          null,
          2,
        ),
      );
    } else {
      console.log(
        `[CHAT formattedMessages] count=${formattedMessages.length}, roles=${formattedMessages.map((m) => m.role).join(',')}`,
      );
    }
  },

  logResearchPlanning(action: string, detail?: string, count?: number): void {
    if (isVerboseStreamLoggingEnabled()) {
      if (detail) {
        console.log(`[DEEP RESEARCH PLANNER] ${action}: ${detail}`);
      } else {
        console.log(`[DEEP RESEARCH PLANNER] ${action}`);
      }
    } else {
      if (typeof count === 'number') {
        console.log(`[DEEP RESEARCH PLANNER] ${action} (count=${count})`);
      } else {
        console.log(`[DEEP RESEARCH PLANNER] ${action}`);
      }
    }
  },
};
