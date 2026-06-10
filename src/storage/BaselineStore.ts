import type { Database } from './Database.js';

/**
 * Persistence for statistical baselines (mean/stddev/percentiles) keyed by
 * (metric_name, agent_type, tool_name). Baselines survive restarts so the
 * anomaly monitors do not need a fresh warm-up every session.
 */

export interface BaselineRow {
  metricName: string;
  agentType: string;
  toolName: string;
  sampleCount: number;
  mean: number;
  stddev: number;
  p50: number;
  p95: number;
  p99: number;
  updatedAt: number;
}

interface RawBaselineRow {
  metric_name: string;
  agent_type: string;
  tool_name: string;
  sample_count: number;
  mean: number;
  stddev: number;
  p50: number;
  p95: number;
  p99: number;
  updated_at: number;
}

export class BaselineStore {
  constructor(private readonly db: Database) {}

  upsert(row: BaselineRow): void {
    this.db
      .prepare(
        `INSERT INTO baselines (
           metric_name, agent_type, tool_name, sample_count,
           mean, stddev, p50, p95, p99, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (metric_name, agent_type, tool_name) DO UPDATE SET
           sample_count = excluded.sample_count,
           mean = excluded.mean,
           stddev = excluded.stddev,
           p50 = excluded.p50,
           p95 = excluded.p95,
           p99 = excluded.p99,
           updated_at = excluded.updated_at`,
      )
      .run(
        row.metricName,
        row.agentType,
        row.toolName,
        row.sampleCount,
        row.mean,
        row.stddev,
        row.p50,
        row.p95,
        row.p99,
        row.updatedAt,
      );
  }

  get(metricName: string, agentType: string, toolName: string): BaselineRow | null {
    const row = this.db
      .prepare(
        `SELECT * FROM baselines
         WHERE metric_name = ? AND agent_type = ? AND tool_name = ?`,
      )
      .get(metricName, agentType, toolName) as RawBaselineRow | undefined;
    return row === undefined ? null : mapRow(row);
  }

  listForMetric(metricName: string): BaselineRow[] {
    const rows = this.db
      .prepare(`SELECT * FROM baselines WHERE metric_name = ? ORDER BY updated_at DESC`)
      .all(metricName) as RawBaselineRow[];
    return rows.map(mapRow);
  }

  listAll(): BaselineRow[] {
    const rows = this.db
      .prepare(`SELECT * FROM baselines ORDER BY metric_name, agent_type, tool_name`)
      .all() as RawBaselineRow[];
    return rows.map(mapRow);
  }

  delete(metricName: string, agentType: string, toolName: string): void {
    this.db
      .prepare(
        `DELETE FROM baselines
         WHERE metric_name = ? AND agent_type = ? AND tool_name = ?`,
      )
      .run(metricName, agentType, toolName);
  }

  clear(): void {
    this.db.prepare(`DELETE FROM baselines`).run();
  }
}

function mapRow(row: RawBaselineRow): BaselineRow {
  return {
    metricName: row.metric_name,
    agentType: row.agent_type,
    toolName: row.tool_name,
    sampleCount: row.sample_count,
    mean: row.mean,
    stddev: row.stddev,
    p50: row.p50,
    p95: row.p95,
    p99: row.p99,
    updatedAt: row.updated_at,
  };
}
