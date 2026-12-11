export class RateLimitUnavailableError extends Error {
  readonly code = 'RATE_LIMIT_UNAVAILABLE';
  readonly retryable = true;
  readonly status = 503;

  constructor() {
    super('Rate limiting is temporarily unavailable.');
    this.name = 'RateLimitUnavailableError';
  }
}

export type RateLimitWindow = '1s' | '10s' | '1m' | '1h' | '1d';


export type SecurityAuditEventType =
  | 'auth.login_attempt'
  | 'auth.logout'
  | 'auth.session_revoked'
  | 'account.password_changed'
  | 'credential.created'
  | 'credential.deleted'
  | 'credential.rotated'
  | 'connector.installed'
  | 'connector.uninstalled'
  | 'connector.discovered'
  | 'connector.health_checked'
  | 'connector.oauth_authorized'
  | 'connector.oauth_failed'
  | 'chat.turn_started'
  | 'chat.turn_completed'
  | 'run.dispatched'
  | 'run.cancelled'
  | 'file.uploaded'
  | 'file.deleted'
  | 'egress.blocked_ssrf'
  | 'security.rate_limited'
  | 'security.csrf_denied';

export interface RateLimitBucketConfig {
  bucketKey: string;
  maxHits: number;
  windowDurationMs: number;
  windowType: RateLimitWindow;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  currentHits: number;
  maxHits: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

export interface SecurityAuditEvent {
  actorId?: string | null;
  details?: Record<string, unknown>;
  eventType: SecurityAuditEventType;
  ipAddress?: string | null;
  targetResource?: string | null;
  userAgent?: string | null;
  workspaceId: string;
}

/**
 * Calculates window start timestamp for sliding window bucket boundaries.
 */
export function calculateWindowStartMs(nowMs: number, windowDurationMs: number): number {
  if (windowDurationMs <= 0) {
    throw new RangeError('windowDurationMs must be positive');
  }
  return Math.floor(nowMs / windowDurationMs) * windowDurationMs;
}

/**
 * Maps rate limit window string identifier to milliseconds.
 */
export function parseRateLimitWindowMs(windowType: RateLimitWindow): number {
  switch (windowType) {
    case '1s':
      return 1_000;
    case '10s':
      return 10_000;
    case '1m':
      return 60_000;
    case '1h':
      return 3_600_000;
    case '1d':
      return 86_400_000;
  }
}
