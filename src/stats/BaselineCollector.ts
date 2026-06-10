import type { BaselineStore, BaselineRow } from '../storage/BaselineStore.js';

/**
 * Collects samples per (metric, agentType, tool) key and computes summary
 * statistics (mean/stddev/percentiles). During the warm-up window the
 * collector stays silent so the anomaly monitors do not fire on cold data.
 */

export interface BaselineStats {
  sampleCount: number;
  mean: number;
  stddev: number;
  p50: number;
  p95: number;
  p99: number;
  warm: boolean;
}

export interface BaselineKey {
  metricName: string;
  agentType: string;
  toolName: string;
}

export class BaselineCollector {
  private readonly samples = new Map<string, number[]>();
  private readonly warmupSamples: number;
  private readonly maxSamples: number;
  private readonly store: BaselineStore | null;

  constructor(options?: { warmupSamples?: number; maxSamples?: number; store?: BaselineStore }) {
    this.warmupSamples = options?.warmupSamples ?? 50;
    this.maxSamples = options?.maxSamples ?? 1000;
    this.store = options?.store ?? null;
    if (this.store !== null) this.hydrate();
  }

  private hydrate(): void {
    if (this.store === null) return;
    for (const row of this.store.listAll()) {
      // Seed the window with synthetic samples around the stored mean so a
      // restart preserves warm status without storing every raw sample.
      const key = keyOf(row);
      const seed = reconstructSamples(row);
      this.samples.set(key, seed);
    }
  }

  add(key: BaselineKey, value: number): BaselineStats {
    if (!Number.isFinite(value)) return this.stats(key);
    const k = compositeKey(key);
    const arr = this.samples.get(k) ?? [];
    arr.push(value);
    if (arr.length > this.maxSamples) arr.shift();
    this.samples.set(k, arr);

    const stats = computeStats(arr, this.warmupSamples);
    if (this.store !== null && stats.warm && arr.length % 10 === 0) {
      this.persist(key, stats);
    }
    return stats;
  }

  stats(key: BaselineKey): BaselineStats {
    const arr = this.samples.get(compositeKey(key)) ?? [];
    return computeStats(arr, this.warmupSamples);
  }

  isWarm(key: BaselineKey): boolean {
    return (this.samples.get(compositeKey(key))?.length ?? 0) >= this.warmupSamples;
  }

  sampleCount(key: BaselineKey): number {
    return this.samples.get(compositeKey(key))?.length ?? 0;
  }

  private persist(key: BaselineKey, stats: BaselineStats): void {
    if (this.store === null) return;
    const row: BaselineRow = {
      metricName: key.metricName,
      agentType: key.agentType,
      toolName: key.toolName,
      sampleCount: stats.sampleCount,
      mean: stats.mean,
      stddev: stats.stddev,
      p50: stats.p50,
      p95: stats.p95,
      p99: stats.p99,
      updatedAt: Date.now(),
    };
    this.store.upsert(row);
  }

  reset(): void {
    this.samples.clear();
  }
}

export function computeStats(values: readonly number[], warmupSamples: number): BaselineStats {
  const n = values.length;
  if (n === 0) {
    return { sampleCount: 0, mean: 0, stddev: 0, p50: 0, p95: 0, p99: 0, warm: false };
  }
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / n;
  const stddev = Math.sqrt(variance);
  const sorted = [...values].sort((a, b) => a - b);
  return {
    sampleCount: n,
    mean,
    stddev,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    warm: n >= warmupSamples,
  };
}

export function percentile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0] ?? 0;
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  const loVal = sorted[lo] ?? 0;
  const hiVal = sorted[hi] ?? loVal;
  return loVal + (hiVal - loVal) * frac;
}

function compositeKey(key: BaselineKey): string {
  return `${key.metricName}|${key.agentType}|${key.toolName}`;
}

function keyOf(row: BaselineRow): string {
  return `${row.metricName}|${row.agentType}|${row.toolName}`;
}

/** Reconstructs an approximate sample window from stored summary stats. */
function reconstructSamples(row: BaselineRow): number[] {
  const count = Math.min(row.sampleCount, 100);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const sign = i % 2 === 0 ? 1 : -1;
    out.push(row.mean + sign * row.stddev * (i / count));
  }
  return out;
}
