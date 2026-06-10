import { AuraConfigSchema, type AuraConfig } from './schema.js';

/** The fully-resolved default configuration. */
export function defaultConfig(): AuraConfig {
  return AuraConfigSchema.parse({});
}

/** Default config rendered as a commented TOML document for `aura config --init`. */
export const DEFAULT_CONFIG_TOML = `# AURA — Agent Unified Runtime Analytics
# Configuration file. All values shown are the defaults.

[ruflo]
command = "npx"
args = ["ruflo@latest", "mcp", "start"]
connect_timeout_ms = 10000
reconnect_attempts = 5

[ui]
refresh_interval_ms = 2000
theme = "dark"           # "dark" | "light" | "catppuccin" | "nord"
compact_mode = false

[budget]
max_usd = 10.0
warn_at = 0.8
scope = "day"            # "session" | "day" | "total"
on_exceed = "warn"       # "warn" | "pause" | "shutdown"

[stats]
baseline_samples = 50
z_score_warning = 2.5
z_score_critical = 3.5
window_size = 100

[recorder]
auto_record = true
max_db_size_mb = 500
export_dir = "~/.aura/exports"

[logging]
level = "info"           # "debug" | "info" | "warn" | "error"
file = "~/.aura/aura.log"
`;

/** Polling intervals (ms) per Ruflo tool, mirroring the monitoring contract. */
export const POLL_INTERVALS = {
  swarm_status: 2_000,
  swarm_health: 5_000,
  agent_list: 2_000,
  coordination_metrics: 10_000,
  neural_metrics: 30_000,
} as const;

export type PolledTool = keyof typeof POLL_INTERVALS;

export const DEFAULT_CONFIG_PATH = '~/.aura/config.toml';
export const DEFAULT_DB_PATH = '~/.aura/aura.db';
