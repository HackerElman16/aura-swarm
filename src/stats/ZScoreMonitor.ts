import { BaselineCollector, type BaselineKey } from './BaselineCollector.js';
import type { BaselineStore } from '../storage/BaselineStore.js';

/**
 * Sliding-window z-score anomaly detector. For each observed value it returns
 * a severity based on |Z| = |x - μ| / σ, using thresholds (default 2.5 warn /
 * 3.5 critical). Stays silent until the underlying baseline is warm.
 */

export type AnomalySeverity = 'normal' | 'warning' | 'critical';

export interface ZScoreResult {
  severity: AnomalySeverity;
  zScore: number;
  value: number;
  mean: number;
  stddev: number;
  warm: boolean;
}

export interface ZScoreMonitorOptions {
  warningThreshold?: number;
  criticalThreshold?: number;
  warmupSamples?: number;
  windowSize?: number;
  store?: BaselineStore;
}

export class ZScoreMonitor {
  private readonly collector: BaselineCollector;
  private readonly warningThreshold: number;
  private readonly criticalThreshold: number;

  constructor(options?: ZScoreMonitorOptions) {
    this.warningThreshold = options?.warningThreshold ?? 2.5;
    this.criticalThreshold = options?.criticalThreshold ?? 3.5;
    this.collector = new BaselineCollector({
      warmupSamples: options?.warmupSamples ?? 50,
      maxSamples: options?.windowSize ?? 100,
      store: options?.store,
    });
  }

  /**
   * Observes a value, updates the baseline, and classifies it. Note the
   * z-score is computed against the baseline *before* this value is folded
   * in, so a single outlier cannot mask itself.
   */
  observe(key: BaselineKey, value: number): ZScoreResult {
    const prior = this.collector.stats(key);
    const result = this.classify(value, prior.mean, prior.stddev, prior.warm);
    this.collector.add(key, value);
    return result;
  }

  /** Classifies a value against an explicit baseline without recording it. */
  classify(value: number, mean: number, stddev: number, warm: boolean): ZScoreResult {
    if (!warm || stddev <= 1e-9) {
      return { severity: 'normal', zScore: 0, value, mean, stddev, warm };
    }
    const zScore = (value - mean) / stddev;
    const abs = Math.abs(zScore);
    let severity: AnomalySeverity = 'normal';
    if (abs >= this.criticalThreshold) severity = 'critical';
    else if (abs >= this.warningThreshold) severity = 'warning';
    return { severity, zScore, value, mean, stddev, warm };
  }

  isWarm(key: BaselineKey): boolean {
    return this.collector.isWarm(key);
  }

  sampleCount(key: BaselineKey): number {
    return this.collector.sampleCount(key);
  }

  reset(): void {
    this.collector.reset();
  }
}
