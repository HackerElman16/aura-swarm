import { percentile, type BaselineKey } from './BaselineCollector.js';

/**
 * Interquartile-range outlier detector, complementary to the z-score monitor.
 * IQR is robust to non-normal, skewed latency/cost distributions where the
 * mean/stddev assumption breaks down. A value is an outlier when it falls
 * outside [Q1 - k*IQR, Q3 + k*IQR] (Tukey's fences, k=1.5 mild / 3.0 extreme).
 */

export type IqrVerdict = 'normal' | 'mild' | 'extreme';

export interface IqrResult {
  verdict: IqrVerdict;
  value: number;
  q1: number;
  q3: number;
  iqr: number;
  lowerFence: number;
  upperFence: number;
  warm: boolean;
}

export class IQRMonitor {
  private readonly windows = new Map<string, number[]>();
  private readonly windowSize: number;
  private readonly warmupSamples: number;
  private readonly mildK: number;
  private readonly extremeK: number;

  constructor(options?: {
    windowSize?: number;
    warmupSamples?: number;
    mildK?: number;
    extremeK?: number;
  }) {
    this.windowSize = options?.windowSize ?? 100;
    this.warmupSamples = options?.warmupSamples ?? 20;
    this.mildK = options?.mildK ?? 1.5;
    this.extremeK = options?.extremeK ?? 3.0;
  }

  observe(key: BaselineKey, value: number): IqrResult {
    const k = compositeKey(key);
    const arr = this.windows.get(k) ?? [];
    const result = this.classify(value, arr);
    if (Number.isFinite(value)) {
      arr.push(value);
      if (arr.length > this.windowSize) arr.shift();
      this.windows.set(k, arr);
    }
    return result;
  }

  classify(value: number, samples: readonly number[]): IqrResult {
    const warm = samples.length >= this.warmupSamples;
    if (!warm) {
      return {
        verdict: 'normal',
        value,
        q1: 0,
        q3: 0,
        iqr: 0,
        lowerFence: 0,
        upperFence: 0,
        warm: false,
      };
    }
    const sorted = [...samples].sort((a, b) => a - b);
    const q1 = percentile(sorted, 0.25);
    const q3 = percentile(sorted, 0.75);
    const iqr = q3 - q1;
    const lowerFence = q1 - this.mildK * iqr;
    const upperFence = q3 + this.mildK * iqr;
    const extremeLower = q1 - this.extremeK * iqr;
    const extremeUpper = q3 + this.extremeK * iqr;

    let verdict: IqrVerdict = 'normal';
    if (value < extremeLower || value > extremeUpper) verdict = 'extreme';
    else if (value < lowerFence || value > upperFence) verdict = 'mild';

    return { verdict, value, q1, q3, iqr, lowerFence, upperFence, warm: true };
  }

  reset(): void {
    this.windows.clear();
  }
}

function compositeKey(key: BaselineKey): string {
  return `${key.metricName}|${key.agentType}|${key.toolName}`;
}
