import { describe, it, expect } from 'vitest';
import { SwarmMonitor } from '../../src/swarm/SwarmMonitor.js';
import { RufloClient } from '../../src/mcp/RufloClient.js';
import type { AuraTransport, ConnectedClient } from '../../src/mcp/transports/StdioTransport.js';
import type {
  AgentListResult,
  SwarmStatusResult,
  CoordinationMetricsResult,
} from '../../src/mcp/RufloToolRegistry.js';

function makeClient(): RufloClient {
  const transport: AuraTransport = {
    kind: 'stdio',
    describe: () => 'fake',
    connect: async (): Promise<ConnectedClient> => ({
      client: {
        callTool: async () => ({ structuredContent: {} }),
        close: async () => {},
      } as unknown as ConnectedClient['client'],
      close: async () => {},
    }),
  };
  return new RufloClient({ transport });
}

const status: SwarmStatusResult = {
  topology: 'hierarchical',
  agentCount: 2,
  activeCount: 1,
  consensusProtocol: 'raft',
  uptime: 50,
  tasksCompleted: 5,
  tasksFailed: 0,
};

const agents: AgentListResult = {
  agents: [
    {
      id: 'a1',
      name: 'arch-1',
      type: 'architect',
      status: 'active',
      tasksCurrent: 1,
      tasksTotal: 4,
      memoryUsedMb: 64,
      uptimeSec: 50,
      lastActivity: new Date().toISOString(),
    },
    {
      id: 'a2',
      name: 'coder-1',
      type: 'coder',
      status: 'idle',
      tasksCurrent: 0,
      tasksTotal: 2,
      memoryUsedMb: 32,
      uptimeSec: 40,
      lastActivity: new Date().toISOString(),
    },
  ],
};

describe('SwarmMonitor', () => {
  it('ingests status + agents and builds topology', () => {
    const monitor = new SwarmMonitor({ client: makeClient() });
    let topologyBuilt = false;
    monitor.on('topology', () => {
      topologyBuilt = true;
    });
    monitor.ingestAgents(agents);
    monitor.ingestStatus(status);

    expect(monitor.getState().status?.topology).toBe('hierarchical');
    expect(monitor.tracker.size()).toBe(2);
    expect(topologyBuilt).toBe(true);
    expect(monitor.topology.nodes.size).toBe(2);
  });

  it('emits status and agents events', () => {
    const monitor = new SwarmMonitor({ client: makeClient() });
    const events: string[] = [];
    monitor.on('status', () => events.push('status'));
    monitor.on('agents', () => events.push('agents'));
    monitor.ingestStatus(status);
    monitor.ingestAgents(agents);
    expect(events).toContain('status');
    expect(events).toContain('agents');
  });

  it('analyzes coordination into a snapshot', () => {
    const monitor = new SwarmMonitor({ client: makeClient() });
    const metrics: CoordinationMetricsResult = {
      messagesPerSec: 12,
      consensusLatencyMs: 600,
      leaderElections: 0,
      syncConflicts: 0,
      partitions: 1,
      edges: [],
    };
    let captured = false;
    monitor.on('coordination', (snap) => {
      captured = true;
      expect(snap.health).not.toBe('healthy');
    });
    monitor.ingestCoordination(metrics);
    expect(captured).toBe(true);
    expect(monitor.getState().coordination?.partitions).toBe(1);
  });

  it('tracks agent status counts', () => {
    const monitor = new SwarmMonitor({ client: makeClient() });
    monitor.ingestAgents(agents);
    const counts = monitor.tracker.countByStatus();
    expect(counts.active).toBe(1);
    expect(counts.idle).toBe(1);
  });
});
