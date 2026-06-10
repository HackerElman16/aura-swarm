import type { CoordinationMetricsResult } from '../mcp/RufloToolRegistry.js';

/**
 * Derives qualitative coordination health from raw coordination_metrics,
 * tracking trends across polls so the Topology tab can show whether the
 * swarm is stabilising or thrashing.
 */

export type CoordinationHealth = 'healthy' | 'degraded' | 'unstable';

export interface CoordinationSnapshot {
  health: CoordinationHealth;
  messagesPerSec: number;
  consensusLatencyMs: number;
  leaderElections: number;
  syncConflicts: number;
  partitions: number;
  /** Election churn since the previous snapshot. */
  electionDelta: number;
  conflictDelta: number;
  notes: string[];
}

const HISTORY_LIMIT = 30;

export class CoordinationAnalyzer {
  private lastElections = 0;
  private lastConflicts = 0;
  private initialized = false;
  private readonly latencyHistory: number[] = [];

  analyze(metrics: CoordinationMetricsResult): CoordinationSnapshot {
    const electionDelta = this.initialized
      ? Math.max(0, metrics.leaderElections - this.lastElections)
      : 0;
    const conflictDelta = this.initialized
      ? Math.max(0, metrics.syncConflicts - this.lastConflicts)
      : 0;

    this.lastElections = metrics.leaderElections;
    this.lastConflicts = metrics.syncConflicts;
    this.initialized = true;

    this.latencyHistory.push(metrics.consensusLatencyMs);
    if (this.latencyHistory.length > HISTORY_LIMIT) this.latencyHistory.shift();

    const notes: string[] = [];
    let score = 0;

    if (metrics.partitions > 0) {
      score += 3;
      notes.push(`${metrics.partitions} network partition(s) detected`);
    }
    if (electionDelta >= 2) {
      score += 2;
      notes.push(`leader election churn: ${electionDelta} new elections`);
    } else if (electionDelta === 1) {
      score += 1;
      notes.push('leader re-election occurred');
    }
    if (conflictDelta >= 3) {
      score += 2;
      notes.push(`${conflictDelta} new sync conflicts`);
    }
    if (metrics.consensusLatencyMs > 500) {
      score += 2;
      notes.push(`high consensus latency: ${Math.round(metrics.consensusLatencyMs)}ms`);
    } else if (metrics.consensusLatencyMs > 200) {
      score += 1;
    }

    const health: CoordinationHealth = score >= 4 ? 'unstable' : score >= 2 ? 'degraded' : 'healthy';
    if (notes.length === 0) notes.push('coordination nominal');

    return {
      health,
      messagesPerSec: metrics.messagesPerSec,
      consensusLatencyMs: metrics.consensusLatencyMs,
      leaderElections: metrics.leaderElections,
      syncConflicts: metrics.syncConflicts,
      partitions: metrics.partitions,
      electionDelta,
      conflictDelta,
      notes,
    };
  }

  latencyTrend(): number[] {
    return [...this.latencyHistory];
  }

  reset(): void {
    this.lastElections = 0;
    this.lastConflicts = 0;
    this.initialized = false;
    this.latencyHistory.length = 0;
  }
}
