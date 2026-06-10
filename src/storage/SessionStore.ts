import type { Database } from './Database.js';

/**
 * Persistence for sessions, tool_calls, budget_usage and alerts tables.
 * All timestamps are stored as epoch milliseconds (INTEGER).
 */

export interface SessionRow {
  id: string;
  name: string;
  startedAt: number;
  endedAt: number | null;
  totalCalls: number;
  totalCostUsd: number;
  topology: string | null;
  agentCount: number;
}

export interface ToolCallRow {
  id: string;
  sessionId: string;
  timestamp: number;
  agentId: string;
  agentName: string;
  toolName: string;
  argsJson: string;
  resultJson: string | null;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  isError: boolean;
  errorMessage: string | null;
  signature: string;
  prevHash: string;
}

export interface AlertRow {
  id: string;
  timestamp: number;
  severity: 'info' | 'warning' | 'critical';
  category: string;
  title: string;
  detail: string | null;
  agentId: string | null;
  toolName: string | null;
  zScore: number | null;
  isResolved: boolean;
  resolvedAt: number | null;
}

interface RawSessionRow {
  id: string;
  name: string;
  started_at: number;
  ended_at: number | null;
  total_calls: number;
  total_cost_usd: number;
  topology: string | null;
  agent_count: number;
}

interface RawToolCallRow {
  id: string;
  session_id: string;
  timestamp: number;
  agent_id: string;
  agent_name: string;
  tool_name: string;
  args_json: string;
  result_json: string | null;
  latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  is_error: number;
  error_message: string | null;
  signature: string;
  prev_hash: string;
}

interface RawAlertRow {
  id: string;
  timestamp: number;
  severity: 'info' | 'warning' | 'critical';
  category: string;
  title: string;
  detail: string | null;
  agent_id: string | null;
  tool_name: string | null;
  z_score: number | null;
  is_resolved: number;
  resolved_at: number | null;
}

export class SessionStore {
  constructor(private readonly db: Database) {}

  // ── sessions ──────────────────────────────────────────────────────────

  createSession(session: {
    id: string;
    name: string;
    startedAt: number;
    topology?: string | null;
    agentCount?: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO sessions (id, name, started_at, topology, agent_count)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        session.id,
        session.name,
        session.startedAt,
        session.topology ?? null,
        session.agentCount ?? 0,
      );
  }

  endSession(sessionId: string, endedAt: number): void {
    this.db.prepare(`UPDATE sessions SET ended_at = ? WHERE id = ?`).run(endedAt, sessionId);
  }

  updateSessionStats(sessionId: string, topology: string | null, agentCount: number): void {
    this.db
      .prepare(`UPDATE sessions SET topology = ?, agent_count = ? WHERE id = ?`)
      .run(topology, agentCount, sessionId);
  }

  getSession(sessionId: string): SessionRow | null {
    const row = this.db
      .prepare(`SELECT * FROM sessions WHERE id = ?`)
      .get(sessionId) as RawSessionRow | undefined;
    return row === undefined ? null : mapSession(row);
  }

  listSessions(limit = 100): SessionRow[] {
    const rows = this.db
      .prepare(`SELECT * FROM sessions ORDER BY started_at DESC LIMIT ?`)
      .all(limit) as RawSessionRow[];
    return rows.map(mapSession);
  }

  findSessionByPrefixOrName(query: string): SessionRow | null {
    const row = this.db
      .prepare(
        `SELECT * FROM sessions WHERE id = ? OR name = ? OR id LIKE ?
         ORDER BY started_at DESC LIMIT 1`,
      )
      .get(query, query, `${query}%`) as RawSessionRow | undefined;
    return row === undefined ? null : mapSession(row);
  }

  // ── tool calls ────────────────────────────────────────────────────────

  insertToolCall(row: ToolCallRow): void {
    this.db
      .prepare(
        `INSERT INTO tool_calls (
           id, session_id, timestamp, agent_id, agent_name, tool_name,
           args_json, result_json, latency_ms, input_tokens, output_tokens,
           cost_usd, is_error, error_message, signature, prev_hash
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.id,
        row.sessionId,
        row.timestamp,
        row.agentId,
        row.agentName,
        row.toolName,
        row.argsJson,
        row.resultJson,
        row.latencyMs,
        row.inputTokens,
        row.outputTokens,
        row.costUsd,
        row.isError ? 1 : 0,
        row.errorMessage,
        row.signature,
        row.prevHash,
      );
    this.db
      .prepare(
        `UPDATE sessions
         SET total_calls = total_calls + 1, total_cost_usd = total_cost_usd + ?
         WHERE id = ?`,
      )
      .run(row.costUsd, row.sessionId);
  }

  getToolCalls(sessionId: string, limit = 100_000): ToolCallRow[] {
    const rows = this.db
      .prepare(`SELECT * FROM tool_calls WHERE session_id = ? ORDER BY timestamp ASC LIMIT ?`)
      .all(sessionId, limit) as RawToolCallRow[];
    return rows.map(mapToolCall);
  }

  getLastToolCall(sessionId: string): ToolCallRow | null {
    const row = this.db
      .prepare(`SELECT * FROM tool_calls WHERE session_id = ? ORDER BY timestamp DESC LIMIT 1`)
      .get(sessionId) as RawToolCallRow | undefined;
    return row === undefined ? null : mapToolCall(row);
  }

  countToolCalls(sessionId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS c FROM tool_calls WHERE session_id = ?`)
      .get(sessionId) as { c: number };
    return row.c;
  }

  /** Deletes the oldest ended sessions (and their calls) to free space. */
  pruneOldestSessions(keep: number): number {
    const stale = this.db
      .prepare(
        `SELECT id FROM sessions WHERE ended_at IS NOT NULL
         ORDER BY started_at DESC LIMIT -1 OFFSET ?`,
      )
      .all(keep) as { id: string }[];
    const deleteCalls = this.db.prepare(`DELETE FROM tool_calls WHERE session_id = ?`);
    const deleteSession = this.db.prepare(`DELETE FROM sessions WHERE id = ?`);
    const tx = this.db.transaction((ids: string[]) => {
      for (const id of ids) {
        deleteCalls.run(id);
        deleteSession.run(id);
      }
    });
    tx(stale.map((s) => s.id));
    return stale.length;
  }

  // ── budget usage ──────────────────────────────────────────────────────
  // The swarm-wide counter is stored with agent_id = '' (not NULL): SQLite
  // treats NULLs as distinct in unique constraints, which would break the
  // ON CONFLICT accumulation.

  getBudgetUsage(scope: string, periodKey: string, agentId: string | null): number {
    const row = this.db
      .prepare(
        `SELECT used_usd FROM budget_usage
         WHERE scope = ? AND period_key = ? AND agent_id = ?`,
      )
      .get(scope, periodKey, agentId ?? '') as { used_usd: number } | undefined;
    return row?.used_usd ?? 0;
  }

  addBudgetUsage(scope: string, periodKey: string, agentId: string | null, deltaUsd: number): number {
    this.db
      .prepare(
        `INSERT INTO budget_usage (scope, period_key, used_usd, agent_id, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (scope, period_key, agent_id)
         DO UPDATE SET used_usd = used_usd + excluded.used_usd, updated_at = excluded.updated_at`,
      )
      .run(scope, periodKey, deltaUsd, agentId ?? '', Date.now());
    return this.getBudgetUsage(scope, periodKey, agentId);
  }

  resetBudgetUsage(scope?: string): void {
    if (scope === undefined) {
      this.db.prepare(`DELETE FROM budget_usage`).run();
    } else {
      this.db.prepare(`DELETE FROM budget_usage WHERE scope = ?`).run(scope);
    }
  }

  // ── alerts ────────────────────────────────────────────────────────────

  insertAlert(alert: AlertRow): void {
    this.db
      .prepare(
        `INSERT INTO alerts (
           id, timestamp, severity, category, title, detail,
           agent_id, tool_name, z_score, is_resolved, resolved_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        alert.id,
        alert.timestamp,
        alert.severity,
        alert.category,
        alert.title,
        alert.detail,
        alert.agentId,
        alert.toolName,
        alert.zScore,
        alert.isResolved ? 1 : 0,
        alert.resolvedAt,
      );
  }

  resolveAlert(alertId: string, resolvedAt: number): void {
    this.db
      .prepare(`UPDATE alerts SET is_resolved = 1, resolved_at = ? WHERE id = ?`)
      .run(resolvedAt, alertId);
  }

  listAlerts(options?: { unresolvedOnly?: boolean; limit?: number }): AlertRow[] {
    const limit = options?.limit ?? 500;
    const sql = options?.unresolvedOnly
      ? `SELECT * FROM alerts WHERE is_resolved = 0 ORDER BY timestamp DESC LIMIT ?`
      : `SELECT * FROM alerts ORDER BY timestamp DESC LIMIT ?`;
    const rows = this.db.prepare(sql).all(limit) as RawAlertRow[];
    return rows.map(mapAlert);
  }
}

function mapSession(row: RawSessionRow): SessionRow {
  return {
    id: row.id,
    name: row.name,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    totalCalls: row.total_calls,
    totalCostUsd: row.total_cost_usd,
    topology: row.topology,
    agentCount: row.agent_count,
  };
}

function mapToolCall(row: RawToolCallRow): ToolCallRow {
  return {
    id: row.id,
    sessionId: row.session_id,
    timestamp: row.timestamp,
    agentId: row.agent_id,
    agentName: row.agent_name,
    toolName: row.tool_name,
    argsJson: row.args_json,
    resultJson: row.result_json,
    latencyMs: row.latency_ms,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    costUsd: row.cost_usd,
    isError: row.is_error === 1,
    errorMessage: row.error_message,
    signature: row.signature,
    prevHash: row.prev_hash,
  };
}

function mapAlert(row: RawAlertRow): AlertRow {
  return {
    id: row.id,
    timestamp: row.timestamp,
    severity: row.severity,
    category: row.category,
    title: row.title,
    detail: row.detail,
    agentId: row.agent_id,
    toolName: row.tool_name,
    zScore: row.z_score,
    isResolved: row.is_resolved === 1,
    resolvedAt: row.resolved_at,
  };
}
