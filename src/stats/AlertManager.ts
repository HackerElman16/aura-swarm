import { EventEmitter } from 'eventemitter3';
import { v7 as uuidv7 } from 'uuid';
import { ZScoreMonitor, type AnomalySeverity } from './ZScoreMonitor.js';
import { IQRMonitor } from './IQRMonitor.js';
import type { BaselineKey } from './BaselineCollector.js';
import type { BaselineStore } from '../storage/BaselineStore.js';
import type { SessionStore, AlertRow } from '../storage/SessionStore.js';
import type { InterceptedCallEnd, ToolCallInterceptor } from '../mcp/ToolCallInterceptor.js';
import type { AgentType } from '../mcp/RufloToolRegistry.js';
import { getLogger } from '../utils/logger.js';

/**
 * Central anomaly + alerting engine. Feeds tool-call latency, cost and error
 * signals through the z-score and IQR monitors, deduplicates, persists alerts
 * and emits them for the Alerts tab. Combines both detectors: an alert fires
 * when z-score says warning/critical OR IQR flags an extreme outlier.
 */

export type AlertSeverity = 'info' | 'warning' | 'critical';
export type AlertCategory = 'latency' | 'cost' | 'error_rate' | 'task_duration' | 'coordination';

export interface Alert {
  id: string;
  timestamp: number;
  severity: AlertSeverity;
  category: AlertCategory;
  title: string;
  detail: string;
  agentId: string | null;
  toolName: string | null;
  zScore: number | null;
  resolved: boolean;
}

export interface AlertManagerEvents {
  alert: (alert: Alert) => void;
  resolved: (alertId: string) => void;
}

export interface AlertManagerOptions {
  sessionStore?: SessionStore;
  baselineStore?: BaselineStore;
  warningThreshold?: number;
  criticalThreshold?: number;
  warmupSamples?: number;
  windowSize?: number;
  /** Minimum ms between identical (category+key) alerts. */
  dedupeWindowMs?: number;
}

export class AlertManager extends EventEmitter<AlertManagerEvents> {
  private readonly latencyZ: ZScoreMonitor;
  private readonly costZ: ZScoreMonitor;
  private readonly latencyIqr = new IQRMonitor();
  private readonly costIqr = new IQRMonitor();
  private readonly sessionStore?: SessionStore;
  private readonly dedupeWindowMs: number;
  private readonly log = getLogger().child('AlertManager');

  private readonly recent = new Map<string, number>();
  private readonly active: Alert[] = [];
  private readonly errorWindow: boolean[] = [];

  constructor(options?: AlertManagerOptions) {
    super();
    const zOpts = {
      warningThreshold: options?.warningThreshold ?? 2.5,
      criticalThreshold: options?.criticalThreshold ?? 3.5,
      warmupSamples: options?.warmupSamples ?? 50,
      windowSize: options?.windowSize ?? 100,
      store: options?.baselineStore,
    };
    this.latencyZ = new ZScoreMonitor(zOpts);
    this.costZ = new ZScoreMonitor(zOpts);
    this.sessionStore = options?.sessionStore;
    this.dedupeWindowMs = options?.dedupeWindowMs ?? 30_000;
  }

  /** Subscribes to the interceptor to evaluate every completed call. */
  attach(interceptor: ToolCallInterceptor): () => void {
    const handler = (event: InterceptedCallEnd): void => this.ingestCall(event);
    interceptor.on('call_end', handler);
    return () => interceptor.off('call_end', handler);
  }

  ingestCall(event: InterceptedCallEnd): void {
    const agentType = inferAgentType(event.agentName);
    const key: BaselineKey = {
      metricName: 'latency',
      agentType,
      toolName: event.toolName,
    };

    this.evaluateLatency(event, key);
    this.evaluateErrorRate(event);
  }

  /** Feeds a priced cost value (called by the CostTracker bridge). */
  ingestCost(toolName: string, agentName: string, costUsd: number): void {
    const key: BaselineKey = {
      metricName: 'cost',
      agentType: inferAgentType(agentName),
      toolName,
    };
    const z = this.costZ.observe(key, costUsd);
    const iqr = this.costIqr.observe(key, costUsd);
    const severity = combineSeverity(z.severity, iqr.verdict === 'extreme');
    if (severity !== 'normal') {
      this.raise({
        severity: severity === 'critical' ? 'critical' : 'warning',
        category: 'cost',
        title: `High cost on ${toolName}`,
        detail: `cost $${costUsd.toFixed(4)} (z=${z.zScore.toFixed(2)}, mean $${z.mean.toFixed(4)})`,
        agentId: agentName,
        toolName,
        zScore: z.zScore,
      });
    }
  }

  private evaluateLatency(event: InterceptedCallEnd, key: BaselineKey): void {
    const z = this.latencyZ.observe(key, event.latencyMs);
    const iqr = this.latencyIqr.observe(key, event.latencyMs);
    const severity = combineSeverity(z.severity, iqr.verdict === 'extreme');
    if (severity !== 'normal') {
      this.raise({
        severity: severity === 'critical' ? 'critical' : 'warning',
        category: 'latency',
        title: `Latency spike on ${event.toolName}`,
        detail: `${Math.round(event.latencyMs)}ms (z=${z.zScore.toFixed(2)}, mean ${Math.round(z.mean)}ms)`,
        agentId: event.agentId,
        toolName: event.toolName,
        zScore: z.zScore,
      });
    }
  }

  private evaluateErrorRate(event: InterceptedCallEnd): void {
    this.errorWindow.push(event.isError);
    if (this.errorWindow.length > 50) this.errorWindow.shift();
    if (this.errorWindow.length < 20) return;
    const errors = this.errorWindow.filter(Boolean).length;
    const rate = errors / this.errorWindow.length;
    if (rate >= 0.5) {
      this.raise({
        severity: 'critical',
        category: 'error_rate',
        title: 'Elevated error rate',
        detail: `${(rate * 100).toFixed(0)}% of last ${this.errorWindow.length} calls failed`,
        agentId: null,
        toolName: null,
        zScore: null,
      });
    } else if (rate >= 0.25) {
      this.raise({
        severity: 'warning',
        category: 'error_rate',
        title: 'Rising error rate',
        detail: `${(rate * 100).toFixed(0)}% of last ${this.errorWindow.length} calls failed`,
        agentId: null,
        toolName: null,
        zScore: null,
      });
    }
  }

  /** Raises a coordination alert from the SwarmMonitor analyzer. */
  raiseCoordination(severity: AlertSeverity, title: string, detail: string): void {
    this.raise({
      severity,
      category: 'coordination',
      title,
      detail,
      agentId: null,
      toolName: null,
      zScore: null,
    });
  }

  private raise(input: Omit<Alert, 'id' | 'timestamp' | 'resolved'>): void {
    const dedupeKey = `${input.category}|${input.toolName ?? ''}|${input.agentId ?? ''}|${input.severity}`;
    const now = Date.now();
    const last = this.recent.get(dedupeKey);
    if (last !== undefined && now - last < this.dedupeWindowMs) return;
    this.recent.set(dedupeKey, now);

    const alert: Alert = {
      id: uuidv7(),
      timestamp: now,
      resolved: false,
      ...input,
    };
    this.active.unshift(alert);
    if (this.active.length > 500) this.active.pop();

    if (this.sessionStore !== undefined) {
      try {
        this.sessionStore.insertAlert(toRow(alert));
      } catch (err) {
        this.log.warn('failed to persist alert', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    this.log.info('alert raised', { category: alert.category, severity: alert.severity });
    this.emit('alert', alert);
  }

  resolve(alertId: string): void {
    const alert = this.active.find((a) => a.id === alertId);
    if (alert === undefined || alert.resolved) return;
    alert.resolved = true;
    if (this.sessionStore !== undefined) {
      this.sessionStore.resolveAlert(alertId, Date.now());
    }
    this.emit('resolved', alertId);
  }

  list(options?: { unresolvedOnly?: boolean }): Alert[] {
    return options?.unresolvedOnly ? this.active.filter((a) => !a.resolved) : [...this.active];
  }

  counts(): Record<AlertSeverity, number> {
    const out: Record<AlertSeverity, number> = { info: 0, warning: 0, critical: 0 };
    for (const a of this.active) {
      if (!a.resolved) out[a.severity]++;
    }
    return out;
  }

  reset(): void {
    this.active.length = 0;
    this.recent.clear();
    this.errorWindow.length = 0;
    this.latencyZ.reset();
    this.costZ.reset();
    this.latencyIqr.reset();
    this.costIqr.reset();
  }
}

function combineSeverity(z: AnomalySeverity, iqrExtreme: boolean): AnomalySeverity {
  if (z === 'critical' || iqrExtreme) return 'critical';
  if (z === 'warning') return 'warning';
  return 'normal';
}

function inferAgentType(agentName: string): AgentType {
  const n = agentName.toLowerCase();
  if (n.includes('coder') || n.includes('dev')) return 'coder';
  if (n.includes('test')) return 'tester';
  if (n.includes('review')) return 'reviewer';
  if (n.includes('arch')) return 'architect';
  if (n.includes('research') || n.includes('search')) return 'researcher';
  return 'coordinator';
}

function toRow(alert: Alert): AlertRow {
  return {
    id: alert.id,
    timestamp: alert.timestamp,
    severity: alert.severity,
    category: alert.category,
    title: alert.title,
    detail: alert.detail,
    agentId: alert.agentId,
    toolName: alert.toolName,
    zScore: alert.zScore,
    isResolved: alert.resolved,
    resolvedAt: null,
  };
}
