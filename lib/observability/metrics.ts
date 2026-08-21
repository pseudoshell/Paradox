/**
 * Lightweight, bounded metrics aggregator for tracking Service Level Indicators (SLIs).
 */

export interface LatencySummary {
  count: number;
  maxMs: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
}

export class BoundedLatencyHistogram {
  private samples: number[] = [];
  private readonly maxSamples: number;

  constructor(maxSamples = 1000) {
    this.maxSamples = Math.max(10, maxSamples);
  }

  record(durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    if (this.samples.length >= this.maxSamples) {
      this.samples.shift();
    }
    this.samples.push(Math.round(durationMs * 100) / 100);
  }

  getSummary(): LatencySummary {
    if (this.samples.length === 0) {
      return { count: 0, maxMs: 0, minMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0 };
    }

    const sorted = [...this.samples].sort((a, b) => a - b);
    const count = sorted.length;

    const p50Index = Math.min(count - 1, Math.floor(count * 0.5));
    const p95Index = Math.min(count - 1, Math.floor(count * 0.95));
    const p99Index = Math.min(count - 1, Math.floor(count * 0.99));

    return {
      count,
      maxMs: sorted[count - 1],
      minMs: sorted[0],
      p50Ms: sorted[p50Index],
      p95Ms: sorted[p95Index],
      p99Ms: sorted[p99Index],
    };
  }

  reset(): void {
    this.samples = [];
  }
}

export interface OperationalMetricsSnapshot {
  errorCount: number;
  httpLatencies: LatencySummary;
  requestCount: number;
  timestamp: string;
  uptimeSeconds: number;
}
