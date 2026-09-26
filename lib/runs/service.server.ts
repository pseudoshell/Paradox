import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import { computeCanonicalSha256 } from '@/lib/cloud/canonical-hash';
import { createProductId } from '@/lib/cloud/ids';
import type { RunEventRepository } from './repository';
import { runEventRepository } from './repository.server';
import {
  parseAppendRunEventRequest,
  parseListRunEventsQuery,
  parseRunId,
  parseTransitionRunRequest,
} from './validation';
import { parseChatId } from '@/lib/chats/validation';

type ActorContextResolver = () => Promise<ActorContext>;

export class RunPersistenceService {
  constructor(
    private readonly repository: RunEventRepository = runEventRepository,
    private readonly resolveContext: ActorContextResolver =
      requireServerActorContext,
  ) {}

  async readRun(runId: unknown) {
    const parsedRunId = parseRunId(runId);
    const context = await this.resolveContext();
    return this.repository.readRun(context, parsedRunId);
  }

  async readLatestRunForChat(chatId: unknown) {
    const parsedChatId = parseChatId(chatId);
    const context = await this.resolveContext();
    return this.repository.readLatestRunForChat(context, parsedChatId);
  }

  async listEvents(query: unknown) {
    const parsedQuery = parseListRunEventsQuery(query);
    const context = await this.resolveContext();
    return this.repository.listEvents(context, parsedQuery);
  }

  async appendEvent(input: unknown) {
    const request = parseAppendRunEventRequest(input);
    const context = await this.resolveContext();
    return this.repository.appendEvent(context, {
      ...request,
      eventId: createProductId(),
    });
  }

  async transitionRun(input: unknown) {
    const request = parseTransitionRunRequest(input);
    const context = await this.resolveContext();
    return this.repository.transitionRun(context, {
      ...request,
      commandHash: await computeCanonicalSha256(request),
      eventId: createProductId(),
    });
  }
}

export const runPersistenceService = new RunPersistenceService();
