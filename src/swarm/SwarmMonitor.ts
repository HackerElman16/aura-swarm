import { EventEmitter } from 'eventemitter3';
import type { RufloClient } from '../mcp/RufloClient.js';
import { AgentTracker } from './AgentTracker.js';
import { TopologyBuilder } from './TopologyBuilder.js';
import { CoordinationAnalyzer, type CoordinationSnapshot } from './CoordinationAnalyzer.js';
import { POLL_INTERVALS } from '../config/defaults.js';
import { getLogger } from '../utils/logger.js';
import type {
  AgentListResult,
  CoordinationMetricsResult,
  NeuralMetricsResult,
  SwarmHealthResult,
  SwarmStatusResult,
} from '../mcp/RufloToolRegistry.js';

/**
 * Polls the Ruflo server on per-tool intervals and maintains a live view of
 * the swarm. Emits granular update events the UI subscribes to. Designed so
 * SessionReplay can emit the same events and drive the UI without a server.
 */

export interface SwarmState {
  status: SwarmStatusResult | null;
  health: SwarmHealthResult | null;
  agents: AgentListResult | null;
  coordination: CoordinationSnapshot | null;
  neural: NeuralMetricsResult | null;
  lastUpdated: number;
}

export interface SwarmMonitorEvents {
  status: (status: SwarmStatusResult) => void;
  health: (health: SwarmHealthResult) => void;
  agents: (agents: AgentListResult) => void;
  coordination: (snapshot: CoordinationSnapshot) => void;
  neural: (neural: NeuralMetricsResult) => void;
  topology: (builder: TopologyBuilder) => void;
  error: (tool: string, error: Error) => void;
  tick: (state: SwarmState) => void;
}

export interface SwarmMonitorOptions {
  client: RufloClient;
  /** Multiplier applied to all poll intervals (config refresh_interval scaling). */
  intervalScale?: number;
  readOnly?: boolean;
}

export class SwarmMonitor extends EventEmitter<SwarmMonitorEvents> {
  readonly tracker = new AgentTracker();
  readonly topology = new TopologyBuilder();
  readonly coordination = new CoordinationAnalyzer();

  private readonly client: RufloClient;
  private readonly intervalScale: number;
  private readonly log = getLogger().child('SwarmMonitor');
  private readonly timers: NodeJS.Timeout[] = [];
  private running = false;

  private state: SwarmState = {
    status: null,
    health: null,
    agents: null,
    coordination: null,
    neural: null,
    lastUpdated: 0,
  };

  constructor(options: SwarmMonitorOptions) {
    super();
    this.client = options.client;
    this.intervalScale = options.intervalScale ?? 1;
  }

  getState(): SwarmState {
    return { ...this.state };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.log.info('starting polling loops');

    this.schedule('swarm_status', POLL_INTERVALS.swarm_status, () => this.pollStatusAndAgents());
    this.schedule('swarm_health', POLL_INTERVALS.swarm_health, () => this.pollHealth());
    this.schedule('coordination_metrics', POLL_INTERVALS.coordination_metrics, () =>
      this.pollCoordination(),
    );
    this.schedule('neural_metrics', POLL_INTERVALS.neural_metrics, () => this.pollNeural());

    // Immediate first pass so the UI is not blank.
    void this.pollStatusAndAgents();
    void this.pollHealth();
    void this.pollCoordination();
    void this.pollNeural();
  }

  private schedule(label: string, baseMs: number, fn: () => Promise<void>): void {
    const interval = Math.max(250, baseMs * this.intervalScale);
    const timer = setInterval(() => {
      void fn().catch((err) => {
        const error = err instanceof Error ? err : new Error(String(err));
        this.log.warn(`poll failed: ${label}`, { error: error.message });
        this.emit('error', label, error);
      });
    }, interval);
    this.timers.push(timer);
  }

  stop(): void {
    this.running = false;
    for (const timer of this.timers) clearInterval(timer);
    this.timers.length = 0;
    this.log.info('stopped polling loops');
  }

  isRunning(): boolean {
    return this.running;
  }

  private async pollStatusAndAgents(): Promise<void> {
    if (!this.client.isConnected()) return;
    const [status, agents] = await Promise.all([
      this.client.callTool('swarm_status', { includeAgents: true }),
      this.client.callTool('agent_list', { status: 'all' }),
    ]);
    this.applyStatus(status);
    this.applyAgents(agents);
    this.topology.build(status, agents);
    this.emit('topology', this.topology);
    this.bumpTick();
  }

  /** Direct ingestion path used by SessionReplay (no live server). */
  ingestStatus(status: SwarmStatusResult): void {
    this.applyStatus(status);
    if (this.state.agents !== null) {
      this.topology.build(status, this.state.agents);
      this.emit('topology', this.topology);
    }
    this.bumpTick();
  }

  ingestAgents(agents: AgentListResult): void {
    this.applyAgents(agents);
    if (this.state.status !== null) {
      this.topology.build(this.state.status, agents);
      this.emit('topology', this.topology);
    }
    this.bumpTick();
  }

  private applyStatus(status: SwarmStatusResult): void {
    this.state.status = status;
    this.emit('status', status);
  }

  private applyAgents(agents: AgentListResult): void {
    this.state.agents = agents;
    this.tracker.update(agents.agents);
    this.emit('agents', agents);
  }

  private async pollHealth(): Promise<void> {
    if (!this.client.isConnected()) return;
    const health = await this.client.callTool('swarm_health', {});
    this.state.health = health;
    this.emit('health', health);
    this.bumpTick();
  }

  private async pollCoordination(): Promise<void> {
    if (!this.client.isConnected()) return;
    const metrics = await this.client.callTool('coordination_metrics', {});
    this.ingestCoordination(metrics);
  }

  ingestCoordination(metrics: CoordinationMetricsResult): void {
    const snapshot = this.coordination.analyze(metrics);
    this.state.coordination = snapshot;
    this.emit('coordination', snapshot);
    this.bumpTick();
  }

  private async pollNeural(): Promise<void> {
    if (!this.client.isConnected()) return;
    const neural = await this.client.callTool('neural_metrics', {});
    this.state.neural = neural;
    this.emit('neural', neural);
    this.bumpTick();
  }

  private bumpTick(): void {
    this.state.lastUpdated = Date.now();
    this.emit('tick', this.getState());
  }
}
