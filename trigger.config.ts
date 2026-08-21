import { defineConfig } from '@trigger.dev/sdk';

export default defineConfig({
  dirs: ['./trigger'],
  maxDuration: 3_600,
  project: 'proj_vgkxgaqlzbnzzeqsbatv',
  retries: {
    default: {
      factor: 2,
      maxAttempts: 4,
      maxTimeoutInMs: 30_000,
      minTimeoutInMs: 1_000,
      randomize: true,
    },
    enabledInDev: false,
  },
  runtime: 'node-22',
});
