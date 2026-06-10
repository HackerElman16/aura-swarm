import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { render } from 'ink-testing-library';
import { App } from '../../src/ui/App.js';
import { AuraRuntime } from '../../src/AuraRuntime.js';
import { defaultConfig } from '../../src/config/defaults.js';
import type { AuraTransport, ConnectedClient } from '../../src/mcp/transports/StdioTransport.js';
import type { AgentListResult, SwarmStatusResult } from '../../src/mcp/RufloToolRegistry.js';

function fakeTransport(): AuraTransport {
  return {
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
}

function makeRuntime(): AuraRuntime {
  return new AuraRuntime({
    config: defaultConfig(),
    dbPath: ':memory:',
    readOnly: true,
    noRecord: true,
    transport: fakeTransport(),
  });
}

const status: SwarmStatusResult = {
  topology: 'hierarchical',
  agentCount: 2,
  activeCount: 1,
  consensusProtocol: 'raft',
  uptime: 60,
  tasksCompleted: 3,
  tasksFailed: 0,
};

const agents: AgentListResult = {
  agents: [
    {
      id: 'q',
      name: 'arch-1',
      type: 'architect',
      status: 'active',
      tasksCurrent: 1,
      tasksTotal: 3,
      memoryUsedMb: 64,
      uptimeSec: 60,
      lastActivity: new Date().toISOString(),
    },
    {
      id: 'c1',
      name: 'coder-1',
      type: 'coder',
      status: 'idle',
      tasksCurrent: 0,
      tasksTotal: 1,
      memoryUsedMb: 16,
      uptimeSec: 30,
      lastActivity: new Date().toISOString(),
    },
  ],
};

describe('TopologyTab (via App)', () => {
  let runtime: AuraRuntime;

  afterEach(async () => {
    if (runtime !== undefined) await runtime.shutdown();
  });

  it('renders the view switcher and topology header', () => {
    runtime = makeRuntime();
    runtime.monitor.ingestAgents(agents);
    runtime.monitor.ingestStatus(status);
    const { lastFrame, unmount } = render(<App runtime={runtime} initialTab="Topology" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('view:');
    expect(frame).toContain('graph');
    expect(frame).toContain('arch-1');
    unmount();
  });

  it('shows selection detail for the leader node', () => {
    runtime = makeRuntime();
    runtime.monitor.ingestAgents(agents);
    runtime.monitor.ingestStatus(status);
    const { lastFrame, unmount } = render(<App runtime={runtime} initialTab="Topology" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('leader');
    unmount();
  });
});
