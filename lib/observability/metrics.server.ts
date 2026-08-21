import 'server-only';

import {
  BoundedLatencyHistogram,
  type OperationalMetricsSnapshot,
} from './metrics';

const PROCESS_START_TIME = Date.now();
const requestHistogram = new BoundedLatencyHistogram(2000);
let totalRequestCount = 0;
let totalErrorCount = 0;

export const telemetryMetrics = {
  recordRequest(durationMs: number, isError = false): void {
    totalRequestCount++;
    if (isError) {
      totalErrorCount++;
    }
    requestHistogram.record(durationMs);
  },

  getSnapshot(): OperationalMetricsSnapshot {
    return {
      errorCount: totalErrorCount,
      httpLatencies: requestHistogram.getSummary(),
      requestCount: totalRequestCount,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor((Date.now() - PROCESS_START_TIME) / 1000),
    };
  },

  reset(): void {
    totalRequestCount = 0;
    totalErrorCount = 0;
    requestHistogram.reset();
  },
};
