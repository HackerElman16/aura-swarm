# AURA — Agent Unified Runtime Analytics

Terminal-native (TUI) observatory for AI agent swarms running on a
[Ruflo](https://www.npmjs.com/package/ruflo) MCP server. Think `htop`/`btop`,
but for AI agents instead of OS processes: live topology, per-agent load,
session recording with a tamper-evident audit chain, cost tracking with budget
enforcement, and statistical anomaly alerts.

AURA connects to Ruflo as an **MCP client** and only issues read-only
monitoring calls plus, optionally, a single `swarm_shutdown` when a hard budget
ceiling is hit.

```
┌ AURA · Topology ───────────────── ● connected · ✓ no alerts · $0.0123 · 14:32:07 ┐
│  1:Dashboard 2:Topology 3:Agents 4:Memory 5:Recorder 6:Replay 7:Cost 8:Alerts …  │
│                                                                                  │
│  topology=hierarchical  protocol=raft  depth=2  nodes=3                          │
│  Q arch-1         ●active      87% [leader]                                       │
│  ├─ C coder-1     ●active      72%                                                │
│  └─ T tester-1    ○idle        12%                                                │
└──────────────────────────────────────────────────────────────────────────────────┘
```

## Install & run

```bash
npm install
npm run build
npm run dev          # hot-reload dev mode
# or, after build:
node dist/index.js
```

Requires Node 22+. `better-sqlite3` and `hnswlib-node` compile native addons on
install.

## Commands

```bash
aura                          # launch the TUI dashboard (default)
aura connect                  # verify connectivity to Ruflo
aura watch                    # read-only TUI (no recording, no mutations)
aura record --session <name>  # launch and start recording a session
aura replay <session-id>      # open the Replay tab for a recorded session
aura sessions                 # list recorded sessions
aura export <session-id>      # export to JSON / NDJSON / CSV (-f, -o)
aura verify <session-id>      # verify the tamper-evident audit chain
aura budget [--max <usd>]     # show or reset budget counters (--reset)
aura config [--init]          # show effective config / write defaults
```

Connect to an already-running HTTP MCP server with `--url`:

```bash
aura --url http://localhost:9700/mcp
```

## Configuration

Config lives at `~/.aura/config.toml` (create it with `aura config --init`).
Every value is optional and falls back to a built-in default.

```toml
[ruflo]
command = "npx"
args = ["ruflo@latest", "mcp", "start"]

[ui]
refresh_interval_ms = 2000
theme = "dark"           # dark | light | catppuccin | nord

[budget]
max_usd = 10.0
warn_at = 0.8
scope = "day"            # session | day | total
on_exceed = "warn"       # warn | pause | shutdown

[stats]
baseline_samples = 50
z_score_warning = 2.5
z_score_critical = 3.5
```

## Tabs

| Tab | What it shows |
|-----|---------------|
| Dashboard | Swarm vitals, throughput sparkline, live call feed |
| Topology | ASCII swarm graph, agent table, consensus stats (`t` switches) |
| Agents | Per-agent cards with load history and detail pane |
| Memory | Namespace overview + semantic search (`/` jumps here) |
| Recorder | Start/stop recording (`s`), live record stream |
| Replay | DVR-style session playback with scrubber and export |
| Cost | Budget gauge, spend breakdown, burn-rate forecast |
| Alerts | Z-score + IQR anomaly alerts with resolve action |
| Audit | Tamper-evident chain view with `v` to verify integrity |
| Settings | Effective configuration + runtime info |

### Keys

`1`–`0` jump to a tab · `Tab` / `Shift+Tab` cycle · `r` refresh · `/` search ·
`?` help · `q` quit.

## How it works

- **MCP layer** (`src/mcp`) — typed `RufloClient` with auto-reconnect, a
  bounded-concurrency call queue, per-call timeouts and a `ToolCallInterceptor`
  that every other subsystem subscribes to.
- **Swarm layer** (`src/swarm`) — `SwarmMonitor` polls each tool on its own
  interval and maintains an `AgentTracker` + `TopologyBuilder` graph.
- **Recorder** (`src/recorder`) — signs every call with Ed25519 and chains it
  via SHA-256 (`prevHash`) so any retroactive edit is detectable; `SessionReplay`
  re-emits recorded calls so the same UI renders history.
- **Cost** (`src/cost`) — prices calls from a per-model `PricingTable`, enforces
  budgets with persisted counters, and forecasts spend by linear regression.
- **Stats** (`src/stats`) — combined z-score and IQR anomaly detection feeding a
  deduplicating `AlertManager`.
- **Storage** (`src/storage`) — `better-sqlite3` in WAL mode.

## Tests

```bash
npm test
```

Vitest covers the MCP client/interceptor, swarm monitor/topology, recorder +
audit chain, replay, cost tracking/budgets, the statistical monitors and the
two key tabs (rendered through `ink-testing-library`).

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — layered design, the single
  event-bus data flow, integrity model and anomaly detection.
- [docs/GUIDE.ru.md](docs/GUIDE.ru.md) — полное руководство пользователя (RU):
  установка, команды, конфигурация, вкладки, горячие клавиши.

## License

[MIT](LICENSE) © 2026 Elman Shahbazov.
