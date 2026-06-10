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
