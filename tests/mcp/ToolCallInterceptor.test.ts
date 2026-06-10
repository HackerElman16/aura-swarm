import { describe, it, expect, vi } from 'vitest';
import { ToolCallInterceptor, attributeAgent } from '../../src/mcp/ToolCallInterceptor.js';

describe('ToolCallInterceptor', () => {
  it('emits start and end events with latency', async () => {
    const interceptor = new ToolCallInterceptor();
    const starts: string[] = [];
    const ends: number[] = [];
    interceptor.on('call_start', (e) => starts.push(e.toolName));
    interceptor.on('call_end', (e) => ends.push(e.latencyMs));

    const id = interceptor.begin('swarm_status', { agentId: 'a1' });
    await new Promise((r) => setTimeout(r, 5));
    const end = interceptor.complete(id, { ok: true });

    expect(starts).toEqual(['swarm_status']);
    expect(ends.length).toBe(1);
    expect(end?.latencyMs).toBeGreaterThanOrEqual(0);
    expect(end?.isError).toBe(false);
  });

  it('marks failed calls as errors', () => {
    const interceptor = new ToolCallInterceptor();
    const id = interceptor.begin('agent_list', {});
    const end = interceptor.fail(id, new Error('nope'));
    expect(end?.isError).toBe(true);
    expect(end?.errorMessage).toBe('nope');
    expect(interceptor.getStats().errors).toBe(1);
  });

  it('returns null when completing an unknown call id', () => {
    const interceptor = new ToolCallInterceptor();
    expect(interceptor.complete('missing', {})).toBeNull();
  });

  it('tracks active/completed counts', () => {
    const interceptor = new ToolCallInterceptor();
    const id1 = interceptor.begin('t', {});
    interceptor.begin('t', {});
    expect(interceptor.getStats().active).toBe(2);
    interceptor.complete(id1, {});
    expect(interceptor.getStats().active).toBe(1);
    expect(interceptor.getStats().completed).toBe(1);
  });

  it('attributes agent from common arg shapes', () => {
    expect(attributeAgent({ agentId: 'x', agentName: 'coder-1' })).toEqual({
      agentId: 'x',
      agentName: 'coder-1',
    });
    expect(attributeAgent({ agent_id: 'y' })).toEqual({ agentId: 'y', agentName: 'y' });
    expect(attributeAgent({})).toEqual({ agentId: 'aura-monitor', agentName: 'aura-monitor' });
    expect(attributeAgent(null)).toEqual({ agentId: 'aura-monitor', agentName: 'aura-monitor' });
  });

  it('reset clears all counters', () => {
    const interceptor = new ToolCallInterceptor();
    const id = interceptor.begin('t', {});
    interceptor.complete(id, {});
    interceptor.reset();
    expect(interceptor.getStats()).toEqual({ active: 0, completed: 0, errors: 0 });
  });

  it('does not fire listeners after removal', () => {
    const interceptor = new ToolCallInterceptor();
    const spy = vi.fn();
    interceptor.on('call_start', spy);
    interceptor.off('call_start', spy);
    interceptor.begin('t', {});
    expect(spy).not.toHaveBeenCalled();
  });
});
