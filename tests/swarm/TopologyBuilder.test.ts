import { describe, it, expect } from 'vitest';
import { TopologyBuilder } from '../../src/swarm/TopologyBuilder.js';
import type { AgentListResult, SwarmStatusResult } from '../../src/mcp/RufloToolRegistry.js';

function status(topology: SwarmStatusResult['topology']): SwarmStatusResult {
  return {
    topology,
    agentCount: 3,
    activeCount: 2,
    consensusProtocol: 'raft',
    uptime: 10,
    tasksCompleted: 1,
    tasksFailed: 0,
  };
}

const agents: AgentListResult = {
  agents: [
    {
      id: 'q',
      name: 'arch-1',
      type: 'architect',
      status: 'active',
      tasksCurrent: 2,
      tasksTotal: 5,
      memoryUsedMb: 128,
      uptimeSec: 10,
      lastActivity: new Date().toISOString(),
    },
    {
      id: 'c1',
      name: 'coder-1',
      type: 'coder',
      status: 'active',
      tasksCurrent: 3,
      tasksTotal: 9,
      memoryUsedMb: 256,
      uptimeSec: 10,
      lastActivity: new Date().toISOString(),
    },
    {
      id: 't1',
      name: 'tester-1',
      type: 'tester',
      status: 'idle',
      tasksCurrent: 0,
      tasksTotal: 1,
      memoryUsedMb: 32,
      uptimeSec: 8,
      lastActivity: new Date().toISOString(),
    },
  ],
};

describe('TopologyBuilder', () => {
  it('builds nodes and picks the architect as leader', () => {
    const builder = new TopologyBuilder();
    builder.build(status('hierarchical'), agents);
    expect(builder.nodes.size).toBe(3);
    const leader = [...builder.nodes.values()].find((n) => n.consensusRole === 'leader');
    expect(leader?.id).toBe('q');
  });

  it('wires star topology so leader connects to all', () => {
    const builder = new TopologyBuilder();
    builder.build(status('star'), agents);
    const leader = builder.nodes.get('q');
    expect(leader?.connections.sort()).toEqual(['c1', 't1']);
  });

  it('wires full mesh connections', () => {
    const builder = new TopologyBuilder();
    builder.build(status('mesh'), agents);
    for (const node of builder.nodes.values()) {
      expect(node.connections.length).toBe(2);
    }
  });

  it('wires ring topology with two neighbours each', () => {
    const builder = new TopologyBuilder();
    builder.build(status('ring'), agents);
    expect(builder.ringSize).toBe(3);
    for (const node of builder.nodes.values()) {
      expect(node.connections.length).toBe(2);
    }
  });

  it('finds the highest-load node as bottleneck', () => {
    const builder = new TopologyBuilder();
    builder.build(status('hierarchical'), agents);
    const bottleneck = builder.findBottleneck();
    expect(bottleneck?.id).toBe('c1');
  });

  it('renders ascii without throwing and includes header', () => {
    const builder = new TopologyBuilder();
    builder.build(status('hierarchical'), agents);
    const ascii = builder.toAscii(80);
    expect(ascii).toContain('topology=hierarchical');
    expect(ascii).toContain('arch-1');
  });

  it('renders empty state for no agents', () => {
    const builder = new TopologyBuilder();
    builder.build(status('hierarchical'), { agents: [] });
    expect(builder.toAscii()).toContain('no agents');
  });
});
