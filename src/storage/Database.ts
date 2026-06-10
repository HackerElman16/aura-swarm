import BetterSqlite3 from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { expandHome } from '../utils/logger.js';
import { DEFAULT_DB_PATH } from '../config/defaults.js';

/**
 * SQLite connection manager. WAL mode, foreign keys on, busy timeout for
 * concurrent CLI + TUI access. The schema lives in schema.sql next to this
 * module; an embedded copy is used when running from a bundled binary where
 * the .sql asset is not on disk.
 */

const EMBEDDED_SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  total_calls INTEGER DEFAULT 0,
  total_cost_usd REAL DEFAULT 0,
  topology TEXT,
  agent_count INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tool_calls (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  timestamp INTEGER NOT NULL,
  agent_id TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  args_json TEXT NOT NULL,
  result_json TEXT,
  latency_ms INTEGER NOT NULL,
  input_tokens INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0,
  is_error INTEGER DEFAULT 0,
  error_message TEXT,
  signature TEXT NOT NULL,
  prev_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS baselines (
  metric_name TEXT NOT NULL,
  agent_type TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  sample_count INTEGER NOT NULL,
  mean REAL NOT NULL,
  stddev REAL NOT NULL,
  p50 REAL NOT NULL,
  p95 REAL NOT NULL,
  p99 REAL NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (metric_name, agent_type, tool_name)
);

CREATE TABLE IF NOT EXISTS budget_usage (
  scope TEXT NOT NULL,
  period_key TEXT NOT NULL,
  used_usd REAL NOT NULL DEFAULT 0,
  agent_id TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (scope, period_key, agent_id)
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  timestamp INTEGER NOT NULL,
  severity TEXT NOT NULL CHECK(severity IN ('info','warning','critical')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT,
  agent_id TEXT,
  tool_name TEXT,
  z_score REAL,
  is_resolved INTEGER DEFAULT 0,
  resolved_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_tool_calls_session ON tool_calls(session_id);
CREATE INDEX IF NOT EXISTS idx_tool_calls_agent ON tool_calls(agent_id);
CREATE INDEX IF NOT EXISTS idx_tool_calls_tool ON tool_calls(tool_name);
CREATE INDEX IF NOT EXISTS idx_tool_calls_timestamp ON tool_calls(timestamp);
CREATE INDEX IF NOT EXISTS idx_alerts_timestamp ON alerts(timestamp);
CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity, is_resolved);
`;

export class Database {
  private readonly db: BetterSqlite3.Database;
  private readonly path: string;

  constructor(dbPath?: string) {
    this.path = dbPath === ':memory:' ? ':memory:' : expandHome(dbPath ?? DEFAULT_DB_PATH);
    if (this.path !== ':memory:') {
      mkdirSync(dirname(this.path), { recursive: true });
    }
    this.db = new BetterSqlite3(this.path);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(this.loadSchema());
  }

  private loadSchema(): string {
    try {
      const here = dirname(fileURLToPath(import.meta.url));
      const schemaPath = join(here, 'schema.sql');
      if (existsSync(schemaPath)) {
        return readFileSync(schemaPath, 'utf8');
      }
    } catch {
      // fall through to embedded copy
    }
    return EMBEDDED_SCHEMA;
  }

  get raw(): BetterSqlite3.Database {
    return this.db;
  }

  getPath(): string {
    return this.path;
  }

  /** Current database file size in bytes (0 for in-memory DBs). */
  sizeBytes(): number {
    if (this.path === ':memory:') return 0;
    try {
      return statSync(this.path).size;
    } catch {
      return 0;
    }
  }

  prepare<Params extends unknown[] | Record<string, unknown> = unknown[]>(
    sql: string,
  ): BetterSqlite3.Statement<Params> {
    return this.db.prepare<Params>(sql);
  }

  transaction<Args extends unknown[], R>(fn: (...args: Args) => R): (...args: Args) => R {
    return this.db.transaction(fn) as (...args: Args) => R;
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  /** Reclaims space; used by the recorder when max_db_size_mb is exceeded. */
  vacuum(): void {
    this.db.exec('VACUUM');
  }

  close(): void {
    this.db.close();
  }

  isOpen(): boolean {
    return this.db.open;
  }
}
