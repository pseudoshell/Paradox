const SECRET_KEY_PATTERN = /^tr_(?:dev|prod|stg)_[A-Za-z0-9_-]+$/;

export class TriggerConfigurationError extends Error {
  readonly code = 'TRIGGER_CONFIGURATION_UNAVAILABLE';
  readonly retryable = true;

  constructor() {
    super('Durable execution is not configured.');
    this.name = 'TriggerConfigurationError';
  }
}

export function assertTriggerSecretKey(value: string | undefined): void {
  if (
    !value
    || value !== value.trim()
    || value.length > 512
    || !SECRET_KEY_PATTERN.test(value)
  ) {
    throw new TriggerConfigurationError();
  }
}
