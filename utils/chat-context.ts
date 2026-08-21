export interface ChatMessagePayload {
  role: 'user' | 'assistant';
  content: string;
  images?: string[];
  pdfs?: { name: string; data: string }[];
}

const ARTIFACT_CONTROL_MARKER = /<artifact-report\s+status="(?:started|completed|failed)"\s*\/>/g;
const RESEARCH_STEP_TAGS = /<research-step[\s\S]*?\/>/g;
const RESEARCH_BLOCKS = /```deepresearch[\s\S]*?```/g;
const RESEARCH_TIME_TAGS = /<researchTime>[\d\.]+<\/researchTime>/g;
const THINKING_TIME_TAGS = /<thinkingTime>[\d\.]+<\/thinkingTime>/g;

/**
 * Optimizes conversational history payload for Next.js API delivery.
 * 
 * Production standards applied:
 * 1. Slices history to the last N messages (default: 20) to maintain deep conversational memory while bounding network payloads.
 * 2. Strips heavy Base64 image and PDF data from history items older than the recent window (default: 4) to conserve network upload bandwidth.
 * 3. Strips `<think>...</think>` internal reasoning logs and raw research step blocks from older assistant replies to reduce input token overhead.
 * 
 * @param conversation The complete array of messages from client-side state.
 * @param maxMessages Maximum number of past messages to send for textual context (default: 20).
 * @param recentWindow Number of recent messages that retain active media files (default: 4).
 */
export function pruneChatHistory(
  conversation: ChatMessagePayload[],
  maxMessages = 20,
  recentWindow = 4
): ChatMessagePayload[] {
  if (!conversation || conversation.length === 0) return [];

  // Slice history to the last maxMessages
  const sliced = conversation.slice(-maxMessages);
  const recentThreshold = sliced.length - recentWindow;

  return sliced.map((msg, idx) => {
    const isRecent = idx >= recentThreshold;
    let content = msg.content;

    if (msg.role === 'assistant') {
      // Artifact markers & research telemetry are client transport metadata. Keep the textual answer
      // in conversational context without exposing raw tool logs or control tags to the model.
      content = content
        .replace(ARTIFACT_CONTROL_MARKER, '')
        .replace(RESEARCH_TIME_TAGS, '')
        .replace(THINKING_TIME_TAGS, '');

      if (!isRecent) {
        // Strip raw intermediate research tool step blocks from older turns
        content = content
          .replace(RESEARCH_BLOCKS, '')
          .replace(RESEARCH_STEP_TAGS, '');

        // Prune assistant internal thoughts from older history to optimize token consumption
        if (content.includes('</think>')) {
          let temp = content;
          if (!temp.includes('<think>')) {
            temp = '<think>' + temp;
          }
          content = temp.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
        }
      }
    }

    return {
      role: msg.role,
      content: content.trim(),
      // Strip heavy media assets from older turns, leaving them only in the immediate window
      images: isRecent ? msg.images : undefined,
      pdfs: isRecent ? msg.pdfs : undefined,
    };
  });
}

