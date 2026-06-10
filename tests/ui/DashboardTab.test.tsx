import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { render } from 'ink-testing-library';
import { App } from '../../src/ui/App.js';
import { AuraRuntime } from '../../src/AuraRuntime.js';
import { defaultConfig } from '../../src/config/defaults.js';
import type { AuraTransport, ConnectedClient } from '../../src/mcp/transports/StdioTransport.js';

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

describe('DashboardTab (via App)', () => {
  let runtime: AuraRuntime;

  afterEach(async () => {
    if (runtime !== undefined) await runtime.shutdown();
  });

  it('renders the dashboard sections', () => {
    runtime = makeRuntime();
    const { lastFrame, unmount } = render(<App runtime={runtime} initialTab="Dashboard" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('AURA');
    expect(frame).toContain('Swarm');
    expect(frame).toContain('Throughput');
    expect(frame).toContain('Live tool calls');
    unmount();
  });

  it('shows the tab strip with all tabs', () => {
    runtime = makeRuntime();
    const { lastFrame, unmount } = render(<App runtime={runtime} initialTab="Dashboard" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Dashboard');
    expect(frame).toContain('Topology');
    expect(frame).toContain('Cost');
    unmount();
  });

  it('reflects ingested swarm status', () => {
    runtime = makeRuntime();
    runtime.monitor.ingestStatus({
      topology: 'mesh',
      agentCount: 4,
      activeCount: 3,
      consensusProtocol: 'gossip',
      uptime: 120,
      tasksCompleted: 42,
      tasksFailed: 2,
    });
    const { lastFrame, unmount } = render(<App runtime={runtime} initialTab="Dashboard" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('mesh');
    expect(frame).toContain('gossip');
    unmount();
  });
});
