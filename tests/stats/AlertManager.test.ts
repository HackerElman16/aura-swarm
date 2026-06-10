import { describe, it, expect, vi } from 'vitest';
import { AlertManager } from '../../src/stats/AlertManager.js';
import { ToolCallInterceptor } from '../../src/mcp/ToolCallInterceptor.js';
import type { InterceptedCallEnd } from '../../src/mcp/ToolCallInterceptor.js';

function call(overrides: Partial<InterceptedCallEnd> = {}): InterceptedCallEnd {
  return {
    callId: 'c',
    toolName: 'memory_search',
    agentId: 'coder-1',
    agentName: 'coder-1',
    args: {},
    startedAt: 0,
    result: {},
    latencyMs: 100,
    endedAt: 100,
    isError: false,
    errorMessage: null,
    ...overrides,
  };
}

describe('AlertManager', () => {
  it('raises a latency alert on a clear spike', () => {
    const manager = new AlertManager({ warmupSamples: 30, dedupeWindowMs: 0 });
    const alerts = vi.fn();
    manager.on('alert', alerts);
    for (let i = 0; i < 60; i++) manager.ingestCall(call({ latencyMs: 100 + (i % 4) }));
    manager.ingestCall(call({ latencyMs: 50000 }));
    expect(alerts).toHaveBeenCalled();
    const latencyAlerts = manager.list().filter((a) => a.category === 'latency');
    expect(latencyAlerts.length).toBeGreaterThan(0);
  });

  it('raises an error-rate alert when failures dominate', () => {
    const manager = new AlertManager({ dedupeWindowMs: 0 });
    for (let i = 0; i < 30; i++) manager.ingestCall(call({ isError: true }));
    const errorAlerts = manager.list().filter((a) => a.category === 'error_rate');
    expect(errorAlerts.length).toBeGreaterThan(0);
    expect(errorAlerts[0]?.severity).toBe('critical');
  });

  it('deduplicates identical alerts within the window', () => {
    const manager = new AlertManager({ dedupeWindowMs: 60_000 });
    manager.raiseCoordination('warning', 'Coordination degraded', 'note');
    manager.raiseCoordination('warning', 'Coordination degraded', 'note');
    expect(manager.list().length).toBe(1);
  });

  it('resolves an alert', () => {
    const manager = new AlertManager();
    manager.raiseCoordination('critical', 'X', 'y');
    const alert = manager.list()[0];
    expect(alert).toBeDefined();
    manager.resolve(alert!.id);
    expect(manager.list({ unresolvedOnly: true }).length).toBe(0);
  });

  it('counts unresolved alerts by severity', () => {
    const manager = new AlertManager({ dedupeWindowMs: 0 });
    manager.raiseCoordination('critical', 'A', '1');
    manager.raiseCoordination('warning', 'B', '2');
    const counts = manager.counts();
    expect(counts.critical).toBe(1);
    expect(counts.warning).toBe(1);
  });

  it('attaches to an interceptor', () => {
    const manager = new AlertManager({ dedupeWindowMs: 0 });
    const interceptor = new ToolCallInterceptor();
    const detach = manager.attach(interceptor);
    for (let i = 0; i < 30; i++) {
      const id = interceptor.begin('t', { agentId: 'coder-1' });
      interceptor.fail(id, new Error('x'));
    }
    expect(manager.list().some((a) => a.category === 'error_rate')).toBe(true);
    detach();
  });

  it('raises cost alerts via ingestCost', () => {
    const manager = new AlertManager({ warmupSamples: 30, dedupeWindowMs: 0 });
    for (let i = 0; i < 60; i++) manager.ingestCost('memory_search', 'coder-1', 0.001 + (i % 3) * 0.0001);
    manager.ingestCost('memory_search', 'coder-1', 5.0);
    expect(manager.list().some((a) => a.category === 'cost')).toBe(true);
  });
});
