import type { CostBucket } from './CostTracker.js';

/**
 * Projects future spend from the per-minute cost buckets using linear
 * regression over a recent window, plus a simple burn-rate estimate. Feeds
 * the Cost tab's "time to budget" and projected daily/total spend widgets.
 */

export interface Forecast {
  /** USD/minute burn rate (recent average). */
  burnRatePerMin: number;
  /** Linear-fit slope (USD/min change per minute). */
  slope: number;
  projectedNextHourUsd: number;
  projectedDayUsd: number;
  /** Minutes until `remainingUsd` is exhausted at current burn (null if flat). */
  minutesToBudget: number | null;
  confidence: 'low' | 'medium' | 'high';
}

export class CostForecast {
  /**
   * @param window Number of most-recent buckets to fit (default 30 = 30 min).
   */
  forecast(buckets: readonly CostBucket[], remainingUsd: number, window = 30): Forecast {
    const recent = buckets.slice(-window);
    if (recent.length === 0) {
      return {
        burnRatePerMin: 0,
        slope: 0,
        projectedNextHourUsd: 0,
        projectedDayUsd: 0,
        minutesToBudget: null,
        confidence: 'low',
      };
    }

    const costs = recent.map((b) => b.costUsd);
    const burnRatePerMin = mean(costs);
    const { slope } = linearFit(costs);

    const projectedNextHourUsd = Math.max(0, burnRatePerMin * 60 + slope * sumRange(60));
    const projectedDayUsd = Math.max(0, burnRatePerMin * 60 * 24);

    let minutesToBudget: number | null = null;
    if (burnRatePerMin > 1e-9 && remainingUsd > 0) {
      minutesToBudget = remainingUsd / burnRatePerMin;
    } else if (remainingUsd <= 0) {
      minutesToBudget = 0;
    }

    const confidence: Forecast['confidence'] =
      recent.length >= 20 ? 'high' : recent.length >= 8 ? 'medium' : 'low';

    return {
      burnRatePerMin,
      slope,
      projectedNextHourUsd,
      projectedDayUsd,
      minutesToBudget,
      confidence,
    };
  }
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Ordinary least squares fit of y = slope*x + intercept over index x. */
function linearFit(values: readonly number[]): { slope: number; intercept: number } {
  const n = values.length;
  if (n < 2) return { slope: 0, intercept: values[0] ?? 0 };
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    const y = values[i] ?? 0;
    sumX += i;
    sumY += y;
    sumXY += i * y;
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return { slope: 0, intercept: sumY / n };
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  return { slope, intercept };
}

function sumRange(n: number): number {
  return (n * (n - 1)) / 2;
}
