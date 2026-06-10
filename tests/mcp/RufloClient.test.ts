import { describe, it, expect, beforeEach } from 'vitest';
import { RufloClient } from '../../src/mcp/RufloClient.js';
import type { AuraTransport, ConnectedClient } from '../../src/mcp/transports/StdioTransport.js';

/**
 * A fake MCP client + transport so the queue, metrics, typing and error
 * handling can be exercised without spawning a real Ruflo process.
 */
class FakeMcpClient {
  failTools = new Set<string>();
  delayMs = 0;
  calls: { name: string; args: unknown }[] = [];

  async callTool(req: { name: string; arguments: Record<string, unknown> }): Promise<unknown> {
    this.calls.push({ name: req.name, args: req.arguments });
    if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.failTools.has(req.name)) throw new Error('tool boom');
    return { structuredContent: fakeResult(req.name) };
  }

  async close(): Promise<void> {}
}

function fakeResult(name: string): unknown {
  switch (name) {
    case 'swarm_status':
      return {
        topology: 'hierarchical',
        agentCount: 3,
        activeCount: 2,
        consensusProtocol: 'raft',
        uptime: 100,
        tasksCompleted: 10,
        tasksFailed: 1,
      };
    case 'agent_list':
      return { agents: [] };
    default:
      return {};
  }
}

class FakeTransport implements AuraTransport {
  readonly kind = 'stdio' as const;
  constructor(public fake: FakeMcpClient) {}
  describe(): string {
    return 'fake';
  }
  async connect(): Promise<ConnectedClient> {
    return {
      client: this.fake as unknown as ConnectedClient['client'],
      close: () => this.fake.close(),
    };
  }
}

describe('RufloClient', () => {
  let fake: FakeMcpClient;
  let client: RufloClient;

  beforeEach(() => {
    fake = new FakeMcpClient();
    client = new RufloClient({ transport: new FakeTransport(fake), backoffBaseMs: 10 });
  });

  it('connects and reports connected state', async () => {
    expect(client.isConnected()).toBe(false);
    await client.connect();
    expect(client.isConnected()).toBe(true);
    await client.disconnect();
    expect(client.isConnected()).toBe(false);
  });

  it('calls a tool and returns a validated, typed result', async () => {
    await client.connect();
    const status = await client.callTool('swarm_status', { includeAgents: true });
    expect(status.topology).toBe('hierarchical');
    expect(status.agentCount).toBe(3);
    expect(fake.calls[0]?.name).toBe('swarm_status');
    await client.disconnect();
  });

  it('normalises malformed server output via schema catch defaults', async () => {
    await client.connect();
    const agents = await client.callTool('agent_list', { status: 'all' });
    expect(agents.agents).toEqual([]);
    await client.disconnect();
  });

  it('tracks metrics across calls', async () => {
    await client.connect();
    await client.callTool('swarm_status', { includeAgents: true });
    await client.callTool('agent_list', { status: 'all' });
    const metrics = client.getMetrics();
    expect(metrics.totalCalls).toBe(2);
    expect(metrics.totalErrors).toBe(0);
    expect(metrics.connected).toBe(true);
    await client.disconnect();
  });

  it('surfaces tool errors and counts them', async () => {
    fake.failTools.add('swarm_status');
    await client.connect();
    await expect(client.callTool('swarm_status', { includeAgents: true })).rejects.toThrow('boom');
    expect(client.getMetrics().totalErrors).toBe(1);
    await client.disconnect();
  });

  it('respects concurrency by queueing excess calls', async () => {
    fake.delayMs = 20;
    const limited = new RufloClient({
      transport: new FakeTransport(fake),
      concurrency: 2,
      backoffBaseMs: 10,
    });
    await limited.connect();
    const promises = [
      limited.callTool('agent_list', { status: 'all' }),
      limited.callTool('agent_list', { status: 'all' }),
      limited.callTool('agent_list', { status: 'all' }),
      limited.callTool('agent_list', { status: 'all' }),
    ];
    expect(limited.getQueueDepth()).toBeGreaterThan(0);
    await Promise.all(promises);
    expect(limited.getMetrics().totalCalls).toBe(4);
    await limited.disconnect();
  });

  it('times out a slow call', async () => {
    fake.delayMs = 100;
    await client.connect();
    await expect(
      client.callTool('agent_list', { status: 'all' }, { timeout: 20 }),
    ).rejects.toThrow(/timed out/);
    await client.disconnect();
  });
});
