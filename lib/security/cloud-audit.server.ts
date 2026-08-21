import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import type { GenerationOperationType } from '@/lib/runs/types';
import { logRequestSecurityEvent } from './request-audit.server';

type ChatTurnAuditOutcome = 'cancelled' | 'failed' | 'started' | 'succeeded';

interface ChatTurnAuditReference {
  attempt: number;
  chatId: ProductId;
  replayed?: boolean;
  runId: ProductId;
}

interface ChatTurnCompletionAudit extends ChatTurnAuditReference {
  outcome: Exclude<ChatTurnAuditOutcome, 'started'>;
}

interface RunAuditReference {
  attempt: number;
  operation: GenerationOperationType;
  replayed?: boolean;
  runId: ProductId;
}

/**
 * Records the start of a cloud chat turn without capturing prompt or model
 * material. The audit writer is best-effort and never changes the request
 * result when the audit store is unavailable.
 */
export function auditChatTurnStarted(
  request: Request,
  context: Pick<ActorContext, 'actorId' | 'workspaceId'>,
  reference: ChatTurnAuditReference,
): Promise<boolean> {
  return logRequestSecurityEvent(request, context, {
    details: {
      attempt: reference.attempt,
      outcome: 'started' satisfies ChatTurnAuditOutcome,
      replayed: reference.replayed ?? false,
    },
    eventType: 'chat.turn_started',
    targetResource: `chat:${reference.chatId}`,
  });
}

/**
 * Records a terminal cloud chat outcome using only bounded identifiers and
 * status metadata. Response content and provider data never enter the log.
 */
export function auditChatTurnCompleted(
  request: Request,
  context: Pick<ActorContext, 'actorId' | 'workspaceId'>,
  reference: ChatTurnCompletionAudit,
): Promise<boolean> {
  return logRequestSecurityEvent(request, context, {
    details: {
      attempt: reference.attempt,
      outcome: reference.outcome,
      replayed: reference.replayed ?? false,
    },
    eventType: 'chat.turn_completed',
    targetResource: `chat:${reference.chatId}`,
  });
}

/**
 * Records a successful durable workflow dispatch. The external workflow
 * identifier is deliberately omitted; the authoritative run id is enough to
 * correlate the event inside the tenant boundary.
 */
export function auditRunDispatched(
  request: Request,
  context: Pick<ActorContext, 'actorId' | 'workspaceId'>,
  reference: RunAuditReference,
): Promise<boolean> {
  return logRequestSecurityEvent(request, context, {
    details: {
      attempt: reference.attempt,
      operation: reference.operation,
      replayed: reference.replayed ?? false,
    },
    eventType: 'run.dispatched',
    targetResource: `run:${reference.runId}`,
  });
}

/**
 * Records a user-requested durable run cancellation. It is safe to emit this
 * for an idempotent already-cancelled response by setting `replayed` true.
 */
export function auditRunCancelled(
  request: Request,
  context: Pick<ActorContext, 'actorId' | 'workspaceId'>,
  reference: RunAuditReference,
): Promise<boolean> {
  return logRequestSecurityEvent(request, context, {
    details: {
      attempt: reference.attempt,
      operation: reference.operation,
      outcome: 'cancelled',
      replayed: reference.replayed ?? false,
    },
    eventType: 'run.cancelled',
    targetResource: `run:${reference.runId}`,
  });
}
