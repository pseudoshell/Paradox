import type {
  ChatSubmissionRequest,
  ResearchSubmissionRequest,
} from './types';
import { computeCanonicalSha256 } from '../cloud/canonical-hash.ts';

/** Creates a deterministic digest without putting message content in logs or IDs. */
export async function computeChatSubmissionRequestHash(
  request: ChatSubmissionRequest,
): Promise<string> {
  return computeCanonicalSha256({
    attachmentDescriptors: request.attachmentDescriptors,
    chatId: request.chatId,
    content: request.content,
    modelId: request.modelId,
    provider: request.provider,
  });
}

export async function computeResearchSubmissionRequestHash(
  request: ResearchSubmissionRequest,
): Promise<string> {
  return computeCanonicalSha256({
    attachmentDescriptors: request.attachmentDescriptors,
    chatId: request.chatId,
    content: request.content,
    credentialId: request.credentialId,
    credentialSource: request.credentialSource,
    modelId: request.modelId,
    operationType: 'research',
    provider: request.provider,
  });
}
