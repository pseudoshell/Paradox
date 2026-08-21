import 'server-only';

import { findModelConfig, type ModelConfig } from '@/lib/models';
import { chatPersistenceService } from './service.server';
import {
  ChatValidationError,
  parseChatId,
  parseReserveChatTurnRequest,
} from './validation';

type TurnPersistence = Pick<typeof chatPersistenceService, 'submitChat'>;
type ModelProviderResolver = (modelId: string) => ModelConfig['provider'] | null;

function resolveModelProvider(modelId: string): ModelConfig['provider'] | null {
  return findModelConfig(modelId)?.provider ?? null;
}

export class ChatTurnService {
  constructor(
    private readonly persistence: TurnPersistence = chatPersistenceService,
    private readonly resolveProvider: ModelProviderResolver =
      resolveModelProvider,
  ) {}

  async reserve(chatId: unknown, input: unknown) {
    const parsedChatId = parseChatId(chatId);
    const request = parseReserveChatTurnRequest(input);
    const provider = this.resolveProvider(request.modelId);
    if (!provider) throw new ChatValidationError();
    return this.persistence.submitChat({
      ...request,
      chatId: parsedChatId,
      provider,
    });
  }
}

export const chatTurnService = new ChatTurnService();
