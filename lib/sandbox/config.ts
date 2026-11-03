/**
 * Settings for the agent computer. Kept free of server imports so the rules
 * themselves can be tested without a running app.
 */
export interface SandboxConfig {
  apiKey: string | null;
  commandTimeoutMs: number;
  enabled: boolean;
  machineId: string | null;
  maxMachinesPerWorkspace: number;
  maxOutputChars: number;
  template: string;
}

export const DEFAULT_SANDBOX_TEMPLATE = 'agent-browser';
export const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;
export const MAX_COMMAND_TIMEOUT_MS = 600_000;
export const DEFAULT_MAX_OUTPUT_CHARS = 20_000;
export const MAX_OUTPUT_CHARS_LIMIT = 200_000;

type Environment = Record<string, string | undefined>;

function readFlag(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

function readInteger(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt((value ?? '').trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

function readTemplate(value: string | undefined): string {
  const normalized = (value ?? '').trim();
  if (!normalized || normalized.length > 100) return DEFAULT_SANDBOX_TEMPLATE;
  return normalized;
}

function readMachineId(value: string | undefined): string | null {
  const normalized = (value ?? '').trim();
  if (!normalized || normalized.length > 200) return null;
  return normalized;
}

export function readSandboxConfig(env: Environment = process.env): SandboxConfig {
  const apiKey = (env.INSTABOX_API_KEY ?? '').trim();
  return {
    apiKey: apiKey.length > 0 ? apiKey : null,
    commandTimeoutMs: readInteger(
      env.AGENT_COMPUTER_TIMEOUT_MS,
      DEFAULT_COMMAND_TIMEOUT_MS,
      1_000,
      MAX_COMMAND_TIMEOUT_MS,
    ),
    enabled: readFlag(env.AGENT_COMPUTER_ENABLED),
    machineId: readMachineId(env.INSTABOX_MACHINE_ID),
    maxMachinesPerWorkspace: readInteger(env.AGENT_COMPUTER_MAX_MACHINES, 1, 1, 100),
    maxOutputChars: readInteger(
      env.AGENT_COMPUTER_MAX_OUTPUT,
      DEFAULT_MAX_OUTPUT_CHARS,
      1_000,
      MAX_OUTPUT_CHARS_LIMIT,
    ),
    template: readTemplate(env.INSTABOX_TEMPLATE),
  };
}

export function isSandboxAvailable(config: SandboxConfig): boolean {
  return config.enabled && config.apiKey !== null;
}
