import { describe, it, expect } from 'vitest';
import { CostTracker } from '../../src/cost/CostTracker.js';
import { PricingTable } from '../../src/cost/PricingTable.js';
import { ToolCallInterceptor } from '../../src/mcp/ToolCallInterceptor.js';

describe('CostTracker', () => {
  it('prices a call with reported model tier', () => {
    const tracker = new CostTracker(new PricingTable());
    const priced = tracker.price('memory_search', { query: 'hello world' }, { results: [] });
    expect(priced.costUsd).toBeGreaterThanOrEqual(0);
    expect(priced.model).toBe('claude-haiku');
    expect(priced.estimated).toBe(true);
  });

  it('accumulates totals across records', () => {
    const tracker = new CostTracker();
    tracker.record('memory_search', 'coder-1', { query: 'x'.repeat(400) }, { data: 'y'.repeat(400) });
    tracker.record('memory_search', 'coder-1', { query: 'x'.repeat(400) }, { data: 'y'.repeat(400) });
    const summary = tracker.getSummary();
    expect(summary.totalCalls).toBe(2);
    expect(summary.totalInputTokens).toBeGreaterThan(0);
  });

  it('breaks down spend by tool and agent', () => {
    const tracker = new CostTracker();
    tracker.record('memory_search', 'coder-1', { q: 'a'.repeat(500) }, { r: 'b'.repeat(500) });
    tracker.record('memory_search', 'tester-1', { q: 'a'.repeat(500) }, { r: 'b'.repeat(500) });
    const tools = tracker.topTools();
    const agents = tracker.topAgents();
    expect(tools[0]?.toolName).toBe('memory_search');
    expect(agents.length).toBe(2);
  });

  it('attaches to an interceptor and records non-error calls', () => {
    const tracker = new CostTracker();
    const interceptor = new ToolCallInterceptor();
    tracker.attach(interceptor);
    const id = interceptor.begin('memory_search', { agentId: 'coder-1', query: 'z'.repeat(400) });
    interceptor.complete(id, { results: [] });
    expect(tracker.getSummary().totalCalls).toBe(1);
  });

  it('does not record errored calls', () => {
    const tracker = new CostTracker();
    const interceptor = new ToolCallInterceptor();
    tracker.attach(interceptor);
    const id = interceptor.begin('memory_search', { agentId: 'coder-1' });
    interceptor.fail(id, new Error('boom'));
    expect(tracker.getSummary().totalCalls).toBe(0);
  });

  it('produces a cost series for sparklines', () => {
    const tracker = new CostTracker();
    tracker.record('memory_search', 'coder-1', { q: 'a'.repeat(500) }, { r: 'b'.repeat(500) });
    expect(tracker.costSeries().length).toBeGreaterThan(0);
  });

  it('prices local tools as free', () => {
    const tracker = new CostTracker();
    const priced = tracker.price('swarm_status', { includeAgents: true }, { topology: 'mesh' });
    expect(priced.costUsd).toBe(0);
    expect(priced.model).toBe('local');
  });
});
