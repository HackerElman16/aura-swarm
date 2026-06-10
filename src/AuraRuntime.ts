import { Database } from './storage/Database.js';
import { SessionStore } from './storage/SessionStore.js';
import { BaselineStore } from './storage/BaselineStore.js';
import { RufloClient } from './mcp/RufloClient.js';
import { SwarmMonitor } from './swarm/SwarmMonitor.js';
import { SessionRecorder } from './recorder/SessionRecorder.js';
import { SessionReplay } from './recorder/SessionReplay.js';
import { ExportEngine } from './recorder/ExportEngine.js';
import { PatternAnalyzer } from './memory/PatternAnalyzer.js';
import { MemoryInspector } from './memory/MemoryInspector.js';
import { MemoryGraph } from './memory/MemoryGraph.js';
import { CostTracker } from './cost/CostTracker.js';
import { CostForecast } from './cost/CostForecast.js';
import { PricingTable } from './cost/PricingTable.js';
import { BudgetEnforcer } from './cost/BudgetEnforcer.js';
import { AlertManager } from './stats/AlertManager.js';
import { StdioTransport, type AuraTransport } from './mcp/transports/StdioTransport.js';
import { HttpTransport, looksLikeUrl } from './mcp/transports/HttpTransport.js';
import { loadOrCreateKeyPair } from './utils/crypto.js';
import { getLogger } from './utils/logger.js';
import { DEFAULT_DB_PATH } from './config/defaults.js';
import type { AuraConfig } from './config/schema.js';

/**
 * Dependency container that wires together every subsystem and owns their
 * lifecycle. Created once by the CLI; the TUI reads reactive state from the
 * monitor/cost/alert services and issues actions through the recorder/budget.
 */

export interface AuraRuntimeOptions {
  config: AuraConfig;
  dbPath?: string;
  readOnly?: boolean;
  /** Force a transport (tests / `--url`); otherwise derived from config. */
  transport?: AuraTransport;
  /** Skip auto-record regardless of config (watch mode). */
  noRecord?: boolean;
}

export class AuraRuntime {
  readonly config: AuraConfig;
  readonly db: Database;
  readonly store: SessionStore;
  readonly baselineStore: BaselineStore;
  readonly client: RufloClient;
  readonly monitor: SwarmMonitor;
  readonly costTracker: CostTracker;
  readonly costForecast = new CostForecast();
  readonly pricing: PricingTable;
  readonly budget: BudgetEnforcer;
  readonly alerts: AlertManager;
  readonly recorder: SessionRecorder;
  readonly replay: SessionReplay;
  readonly exporter: ExportEngine;
  readonly memory: MemoryInspector;
  readonly memoryGraph = new MemoryGraph();
  readonly patterns = new PatternAnalyzer();
  readonly readOnly: boolean;

  private readonly detachers: Array<() => void> = [];
  private readonly log = getLogger().child('AuraRuntime');
  private started = false;

  constructor(options: AuraRuntimeOptions) {
    this.config = options.config;
    this.readOnly = options.readOnly ?? false;

    this.db = new Database(options.dbPath ?? DEFAULT_DB_PATH);
    this.store = new SessionStore(this.db);
    this.baselineStore = new BaselineStore(this.db);

    const transport = options.transport ?? buildTransport(this.config);
    this.client = new RufloClient({
      transport,
      reconnectAttempts: this.config.ruflo.reconnect_attempts,
    });

    this.monitor = new SwarmMonitor({
      client: this.client,
      readOnly: this.readOnly,
    });

    this.pricing = new PricingTable();
    this.costTracker = new CostTracker(this.pricing);

    this.budget = new BudgetEnforcer({
      store: this.store,
      config: {
        maxUsd: this.config.budget.max_usd,
        warnAt: this.config.budget.warn_at,
        scope: this.config.budget.scope,
        onExceed: this.config.budget.on_exceed,
      },
      onShutdown: async () => {
        this.log.warn('budget shutdown triggered');
        try {
          await this.client.callTool('swarm_shutdown', {}, { priority: 'high' });
        } catch {
          // best-effort
        }
      },
    });

    this.alerts = new AlertManager({
      sessionStore: this.store,
      baselineStore: this.baselineStore,
      warningThreshold: this.config.stats.z_score_warning,
      criticalThreshold: this.config.stats.z_score_critical,
      warmupSamples: this.config.stats.baseline_samples,
      windowSize: this.config.stats.window_size,
    });

    const keyPair = loadOrCreateKeyPair();
    this.recorder = new SessionRecorder({
      store: this.store,
      interceptor: this.client.interceptor,
      costTracker: this.costTracker,
      keyPair,
      maxDbSizeMb: this.config.recorder.max_db_size_mb,
      dbSizeBytes: () => this.db.sizeBytes(),
    });

    this.replay = new SessionReplay(this.store);
    this.exporter = new ExportEngine(this.store, this.config.recorder.export_dir);
    this.memory = new MemoryInspector(this.client);

    this.wire(options.noRecord ?? false);
  }

  private wire(noRecord: boolean): void {
    // Cost accounting from every completed call.
    this.detachers.push(this.costTracker.attach(this.client.interceptor));
    // Anomaly detection from every completed call.
    this.detachers.push(this.alerts.attach(this.client.interceptor));

    // Bridge priced cost into budget + cost-based alerts.
    const costHandler = (priced: {
      costUsd: number;
      agentId: string;
      toolName: string;
    }): void => {
      this.budget.addSpend(priced.costUsd, priced.agentId);
      this.alerts.ingestCost(priced.toolName, priced.agentId, priced.costUsd);
    };
    this.costTracker.on('cost', costHandler);
    this.detachers.push(() => this.costTracker.off('cost', costHandler));

    // Raise alerts when coordination degrades.
    const coordHandler = (snapshot: { health: string; notes: string[] }): void => {
      if (snapshot.health === 'unstable') {
        this.alerts.raiseCoordination('critical', 'Coordination unstable', snapshot.notes.join('; '));
      } else if (snapshot.health === 'degraded') {
        this.alerts.raiseCoordination('warning', 'Coordination degraded', snapshot.notes.join('; '));
      }
    };
    this.monitor.on('coordination', coordHandler);
    this.detachers.push(() => this.monitor.off('coordination', coordHandler));

    // Keep session metadata fresh + auto-record toggle.
    if (!noRecord && !this.readOnly && this.config.recorder.auto_record) {
      const statusHandler = (): void => {
        const state = this.monitor.getState();
        if (this.recorder.isRecording() && state.status !== null) {
          this.recorder.updateMeta(state.status.topology, state.status.agentCount);
        }
      };
      this.monitor.on('status', statusHandler);
      this.detachers.push(() => this.monitor.off('status', statusHandler));
    }
  }

  async start(sessionName?: string): Promise<void> {
    if (this.started) return;
    this.started = true;
    await this.client.connect();

    if (!this.readOnly && this.config.recorder.auto_record) {
      const id = this.recorder.start(sessionName ?? `session-${new Date().toISOString()}`);
      this.budget.setSessionId(id);
    }
    this.monitor.start();
  }

  /** Starts recording explicitly (record subcommand). */
  startRecording(name: string): string {
    const id = this.recorder.start(name);
    this.budget.setSessionId(id);
    return id;
  }

  async shutdown(): Promise<void> {
    this.monitor.stop();
    this.recorder.stop();
    this.replay.dispose();
    for (const detach of this.detachers) detach();
    this.detachers.length = 0;
    await this.client.disconnect();
    if (this.db.isOpen()) this.db.close();
    this.started = false;
  }
}

export function buildTransport(config: AuraConfig): AuraTransport {
  if (looksLikeUrl(config.ruflo.command)) {
    return new HttpTransport({
      url: config.ruflo.command,
      connectTimeoutMs: config.ruflo.connect_timeout_ms,
    });
  }
  return new StdioTransport({
    command: config.ruflo.command,
    args: config.ruflo.args,
    connectTimeoutMs: config.ruflo.connect_timeout_ms,
  });
}
