# AURA Architecture

AURA is a layered, event-driven TUI. A single `AuraRuntime` dependency
container wires every subsystem together and owns their lifecycle; the React
(Ink) UI reads reactive state from the services and issues actions back through
them. Nothing in the UI talks to the MCP server directly.

```
                        ┌─────────────────────────────┐
                        │        Ink TUI (App)        │
                        │  10 tabs · keybinds · themes │
                        └───────────────┬─────────────┘
                                        │ reads view / sends actions
                        ┌───────────────▼─────────────┐
                        │         AuraRuntime          │  ← DI container
                        └──┬───────┬───────┬────────┬──┘
            ┌──────────────┘       │       │        └──────────────┐
   ┌────────▼────────┐   ┌─────────▼──┐ ┌──▼─────────┐   ┌─────────▼────────┐
   │  SwarmMonitor   │   │ Recorder + │ │ CostTracker│   │   AlertManager   │
   │ AgentTracker    │   │ AuditLogger│ │ Budget     │   │ ZScore + IQR     │
   │ TopologyBuilder │   │ Replay     │ │ Forecast   │   │                  │
   └────────┬────────┘   └─────┬──────┘ └─────┬──────┘   └────────┬─────────┘
            │                  │              │                   │
            │            all subscribe to ───►│◄──────────────────┘
            │          ┌──────────────────────┴────────┐
            └─────────►│      ToolCallInterceptor       │  ← single event bus
                       └────────────────┬───────────────┘
                       ┌────────────────▼───────────────┐
                       │           RufloClient           │  queue · reconnect · metrics
                       └────────────────┬───────────────┘
                       ┌────────────────▼───────────────┐
                       │   stdio  /  streamable-HTTP     │  → Ruflo MCP server
                       └─────────────────────────────────┘

  Persistence (better-sqlite3, WAL):  sessions · tool_calls · baselines
                                      budget_usage · alerts
```

## Data flow of a single tool call

1. A tab (or `SwarmMonitor` poll) calls `RufloClient.callTool(name, args)`.
2. Args are validated by the Zod **input** schema in `RufloToolRegistry`.
3. The call enters the bounded-concurrency queue (default 10). When a slot is
   free, `interceptor.begin()` fires `call_start`.
4. The MCP request is sent over the active transport with a 30 s timeout.
5. On response, the result is validated by the Zod **output** schema (which uses
   `.catch()` defaults, so a misbehaving server degrades gracefully instead of
   throwing). `interceptor.complete()` fires `call_end`.
6. Every subscriber reacts to `call_end` independently and in isolation:
   - `SessionRecorder` prices the call, builds a signed + hash-chained
     `ToolCallRow`, and persists it.
   - `CostTracker` accumulates spend and emits a `cost` event.
   - `AlertManager` feeds latency/error signals through the z-score + IQR
     monitors and may raise an alert.
7. `AuraRuntime` bridges `CostTracker`'s `cost` event into `BudgetEnforcer`
   (which may warn/pause/shutdown) and into cost-based anomaly detection.

This fan-out from one event bus is the core design decision: subsystems never
depend on each other, only on the interceptor, which makes each independently
testable and lets `SessionReplay` drive the *same* UI by re-emitting recorded
events.

## Layer responsibilities

| Layer | Module(s) | Responsibility |
|-------|-----------|----------------|
| Transport | `mcp/transports/*` | Connect to Ruflo via stdio or streamable-HTTP |
| Client | `mcp/RufloClient` | Typed calls, queue, reconnect, metrics |
| Registry | `mcp/RufloToolRegistry` | Zod I/O schemas for all 10 Ruflo tools |
| Bus | `mcp/ToolCallInterceptor` | Single source of "a tool was called" events |
| Swarm | `swarm/*` | Poll loops, agent tracking, topology graph, coordination health |
| Memory | `memory/*` | Shared-memory inspection, relatedness graph, access-pattern mining |
| Recorder | `recorder/*` | Signed/chained recording, DVR replay, JSON/NDJSON/CSV export |
| Cost | `cost/*` | Per-model pricing, accumulation, budgets, forecasting |
| Stats | `stats/*` | Baselines, z-score + IQR detectors, deduplicating alerts |
| Storage | `storage/*` | SQLite (WAL) connection + typed stores |
| Config | `config/*` | TOML load/validate (Zod) with full defaults |
| UI | `ui/*` | Ink tabs, components, themes, keybinds |

## Integrity model (`recorder/AuditLogger`)

Each recorded `ToolCallRow` carries:

- `signature` — an Ed25519 signature over the canonical record body, made with
  the persistent identity key in `~/.aura/identity.key` (created on first run,
  `chmod 0600`).
- `prevHash` — the SHA-256 chain hash of the previous record, so records form a
  contiguous chain seeded from a fixed `GENESIS` hash.

`verifyIntegrity()` recomputes the chain and re-checks every signature. Editing
or deleting any persisted row breaks the chain (`chainValid = false`) and/or the
signature count (`badSignatures > 0`). This is exercised by the
`SessionRecorder` "detects tampering" test, which mutates a row directly in
SQLite and asserts verification fails.

## Anomaly detection (`stats/*`)

Two complementary detectors run per `(metric, agentType, tool)` key:

- **Z-score** — assumes roughly normal data; `|Z| = |x − μ| / σ`, thresholds
  2.5 (warning) / 3.5 (critical). Silent until the baseline is *warm*
  (default 50 samples), so it never fires on cold data. The score is computed
  against the baseline *before* the new value is folded in, so a single outlier
  cannot mask itself.
- **IQR** — robust to skewed latency/cost distributions; Tukey fences at
  1.5·IQR (mild) and 3.0·IQR (extreme).

`AlertManager` raises an alert when *either* detector flags an outlier, then
deduplicates by `(category, tool, agent, severity)` within a configurable window
so a sustained spike does not spam the Alerts tab.

## Why these dependency versions

- **better-sqlite3 ^12** — v9 (in the original spec) fails to compile against
  Node 24's V8 headers.
- **ink-text-input ^6 / ink-testing-library ^4** — the v5/v3 lines peer-depend
  on Ink 4; AURA targets Ink 5.
- **ink-table removed** — incompatible with Ink 5; tables are rendered by
  bespoke components instead.
