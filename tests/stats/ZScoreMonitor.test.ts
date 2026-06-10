import { describe, it, expect } from 'vitest';
import { ZScoreMonitor } from '../../src/stats/ZScoreMonitor.js';
import type { BaselineKey } from '../../src/stats/BaselineCollector.js';

const key: BaselineKey = { metricName: 'latency', agentType: 'coder', toolName: 'memory_search' };

describe('ZScoreMonitor', () => {
  it('stays silent during warm-up', () => {
    const monitor = new ZScoreMonitor({ warmupSamples: 50 });
    for (let i = 0; i < 10; i++) {
      const result = monitor.observe(key, 100);
      expect(result.severity).toBe('normal');
      expect(result.warm).toBe(false);
    }
  });

  it('flags a clear outlier after warm-up', () => {
    const monitor = new ZScoreMonitor({ warmupSamples: 30, warningThreshold: 2.5, criticalThreshold: 3.5 });
    for (let i = 0; i < 60; i++) {
      monitor.observe(key, 100 + (i % 5));
    }
    const result = monitor.observe(key, 100000);
    expect(result.warm).toBe(true);
    expect(result.severity).toBe('critical');
    expect(Math.abs(result.zScore)).toBeGreaterThan(3.5);
  });

  it('classifies values against an explicit baseline', () => {
    const monitor = new ZScoreMonitor();
    // z = (130-100)/10 = 3.0 → between warn (2.5) and critical (3.5)
    const warning = monitor.classify(130, 100, 10, true);
    expect(warning.severity).toBe('warning');
    // z = (140-100)/10 = 4.0 → above critical
    const critical = monitor.classify(140, 100, 10, true);
    expect(critical.severity).toBe('critical');
    const normal = monitor.classify(105, 100, 10, true);
    expect(normal.severity).toBe('normal');
  });

  it('treats zero stddev as normal', () => {
    const monitor = new ZScoreMonitor();
    const result = monitor.classify(500, 100, 0, true);
    expect(result.severity).toBe('normal');
  });

  it('reports warm + sample count', () => {
    const monitor = new ZScoreMonitor({ warmupSamples: 20 });
    for (let i = 0; i < 25; i++) monitor.observe(key, 50);
    expect(monitor.isWarm(key)).toBe(true);
    expect(monitor.sampleCount(key)).toBeGreaterThanOrEqual(20);
  });

  it('detects warning-band anomalies', () => {
    const monitor = new ZScoreMonitor({ warmupSamples: 30, warningThreshold: 2, criticalThreshold: 5 });
    for (let i = 0; i < 50; i++) monitor.observe(key, 100 + (i % 3));
    // z = (105-101)/1.5 ≈ 2.67 → between warn (2) and critical (5)
    const result = monitor.classify(105, 101, 1.5, true);
    expect(result.severity).toBe('warning');
  });
});
