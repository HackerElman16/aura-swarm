#!/usr/bin/env node
import React from 'react';
import { render } from 'ink';
import { Command } from 'commander';
import { ConfigLoader } from './config/ConfigLoader.js';
import { initLogger } from './utils/logger.js';
import { AuraRuntime } from './AuraRuntime.js';
import { App, type TabName } from './ui/App.js';
import { ExportEngine, type ExportFormat } from './recorder/ExportEngine.js';
import { Database } from './storage/Database.js';
import { SessionStore } from './storage/SessionStore.js';
import { AuditLogger } from './recorder/AuditLogger.js';
import { DEFAULT_CONFIG_PATH, DEFAULT_DB_PATH } from './config/defaults.js';
import { formatUsd, formatRelative, formatInt } from './utils/format.js';

/**
 * AURA CLI. Default action launches the TUI; subcommands cover connection
 * checks, recording control, replay, export, budget and config management.
 */

const program = new Command();

program
  .name('aura')
  .description('Terminal-native AI swarm observatory for Ruflo MCP agents')
  .version('0.1.0')
  .option('-c, --config <path>', 'path to config.toml', DEFAULT_CONFIG_PATH)
  .option('--db <path>', 'path to the SQLite database', DEFAULT_DB_PATH)
  .option('--url <url>', 'connect to a running Ruflo HTTP MCP server');

interface GlobalOpts {
  config: string;
  db: string;
  url?: string;
}

function loadConfig(opts: GlobalOpts): ReturnType<ConfigLoader['load']> {
  const loader = new ConfigLoader(opts.config);
  const result = loader.load();
  if (opts.url !== undefined) {
    result.config.ruflo.command = opts.url;
    result.config.ruflo.args = [];
  }
  initLogger({ level: result.config.logging.level, file: result.config.logging.file });
  return result;
}

async function launchTui(opts: GlobalOpts, overrides: { readOnly?: boolean; tab?: TabName; sessionName?: string }): Promise<void> {
  const { config } = loadConfig(opts);
  const runtime = new AuraRuntime({
    config,
    dbPath: opts.db,
    readOnly: overrides.readOnly ?? false,
    noRecord: overrides.readOnly ?? false,
  });

  runtime.client.on('fatal', (err) => {
    process.stderr.write(`\nAURA could not connect to Ruflo: ${err.message}\n`);
  });

  try {
    await runtime.start(overrides.sessionName);
  } catch {
    // Render anyway in a disconnected state so the user sees the error.
  }

  const { waitUntilExit } = render(
    React.createElement(App, { runtime, initialTab: overrides.tab ?? 'Dashboard' }),
  );
  await waitUntilExit();
  await runtime.shutdown();
}

program.action(async () => {
  await launchTui(program.opts<GlobalOpts>(), {});
});

program
  .command('connect')
  .description('verify connectivity to the Ruflo MCP server')
  .action(async () => {
    const opts = program.opts<GlobalOpts>();
    const { config } = loadConfig(opts);
    const runtime = new AuraRuntime({ config, dbPath: opts.db, readOnly: true, noRecord: true });
    try {
      await runtime.start();
      const status = await runtime.client.callTool('swarm_status', { includeAgents: true });
      process.stdout.write(
        `✓ connected — topology=${status.topology} agents=${status.agentCount} active=${status.activeCount}\n`,
      );
    } catch (err) {
      process.stdout.write(`✗ connection failed: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    } finally {
      await runtime.shutdown();
    }
  });

program
  .command('watch')
  .description('launch the TUI in read-only mode (no recording, no mutations)')
  .action(async () => {
    await launchTui(program.opts<GlobalOpts>(), { readOnly: true });
  });

program
  .command('record')
  .description('launch the TUI and start recording a named session')
  .requiredOption('-s, --session <name>', 'session name')
  .action(async (cmdOpts: { session: string }) => {
    await launchTui(program.opts<GlobalOpts>(), { tab: 'Recorder', sessionName: cmdOpts.session });
  });

program
  .command('replay <sessionId>')
  .description('launch the TUI on the Replay tab for a recorded session')
  .action(async (sessionId: string) => {
    const opts = program.opts<GlobalOpts>();
    const { config } = loadConfig(opts);
    const runtime = new AuraRuntime({ config, dbPath: opts.db, readOnly: true, noRecord: true });
    const session = runtime.store.findSessionByPrefixOrName(sessionId);
    if (session === null) {
      process.stdout.write(`session not found: ${sessionId}\n`);
      process.exitCode = 1;
      await runtime.shutdown();
      return;
    }
    runtime.replay.load(session.id);
    const { waitUntilExit } = render(React.createElement(App, { runtime, initialTab: 'Replay' }));
    await waitUntilExit();
    await runtime.shutdown();
  });

program
  .command('sessions')
  .description('list recorded sessions')
  .action(() => {
    const opts = program.opts<GlobalOpts>();
    loadConfig(opts);
    const db = new Database(opts.db);
    const store = new SessionStore(db);
    const sessions = store.listSessions(100);
    if (sessions.length === 0) {
      process.stdout.write('no recorded sessions\n');
    } else {
      for (const s of sessions) {
        process.stdout.write(
          `${s.id}  ${s.name.padEnd(28)}  calls=${formatInt(s.totalCalls)}  spend=${formatUsd(s.totalCostUsd)}  ${formatRelative(new Date(s.startedAt))}\n`,
        );
      }
    }
    db.close();
  });

program
  .command('export <sessionId>')
  .description('export a recorded session to JSON/NDJSON/CSV')
  .option('-f, --format <format>', 'json | ndjson | csv', 'json')
  .option('-o, --out <dir>', 'output directory')
  .action((sessionId: string, cmdOpts: { format: string; out?: string }) => {
    const opts = program.opts<GlobalOpts>();
    const { config } = loadConfig(opts);
    const db = new Database(opts.db);
    const store = new SessionStore(db);
    const session = store.findSessionByPrefixOrName(sessionId);
    if (session === null) {
      process.stdout.write(`session not found: ${sessionId}\n`);
      process.exitCode = 1;
      db.close();
      return;
    }
    const format = normaliseFormat(cmdOpts.format);
    const engine = new ExportEngine(store, config.recorder.export_dir);
    const result = engine.export(session.id, format, cmdOpts.out);
    process.stdout.write(`exported ${result.records} records (${result.bytes} bytes) → ${result.path}\n`);
    db.close();
  });

program
  .command('verify <sessionId>')
  .description('verify the tamper-evident audit chain of a session')
  .action((sessionId: string) => {
    const opts = program.opts<GlobalOpts>();
    loadConfig(opts);
    const db = new Database(opts.db);
    const store = new SessionStore(db);
    const session = store.findSessionByPrefixOrName(sessionId);
    if (session === null) {
      process.stdout.write(`session not found: ${sessionId}\n`);
      process.exitCode = 1;
      db.close();
      return;
    }
    const result = AuditLogger.verifyIntegrity(store, session.id);
    if (result.valid) {
      process.stdout.write(`✓ chain intact — ${result.total} records verified\n`);
    } else {
      process.stdout.write(
        `✗ integrity failure — ${result.badSignatures} bad signatures, broken @${result.brokenAtIndex}\n`,
      );
      process.exitCode = 1;
    }
    db.close();
  });

const budget = program.command('budget').description('manage spend budget counters');
budget
  .option('--max <usd>', 'set the max budget (informational)')
  .option('--reset', 'reset persisted budget counters')
  .action((cmdOpts: { max?: string; reset?: boolean }) => {
    const opts = program.opts<GlobalOpts>();
    const { config } = loadConfig(opts);
    const db = new Database(opts.db);
    const store = new SessionStore(db);
    if (cmdOpts.reset === true) {
      store.resetBudgetUsage();
      process.stdout.write('budget counters reset\n');
    }
    if (cmdOpts.max !== undefined) {
      process.stdout.write(
        `note: set [budget].max_usd = ${cmdOpts.max} in ${opts.config} to persist (current ${formatUsd(config.budget.max_usd)})\n`,
      );
    }
    if (cmdOpts.reset !== true && cmdOpts.max === undefined) {
      const used = store.getBudgetUsage(config.budget.scope, todayKey(), null);
      process.stdout.write(
        `budget scope=${config.budget.scope} used=${formatUsd(used)} of ${formatUsd(config.budget.max_usd)}\n`,
      );
    }
    db.close();
  });

const configCmd = program.command('config').description('show or initialise configuration');
configCmd
  .option('--init', 'write a default config file')
  .option('--force', 'overwrite an existing config file when used with --init')
  .action((cmdOpts: { init?: boolean; force?: boolean }) => {
    const opts = program.opts<GlobalOpts>();
    const loader = new ConfigLoader(opts.config);
    if (cmdOpts.init === true) {
      const { written, path } = loader.init(cmdOpts.force ?? false);
      process.stdout.write(written ? `wrote ${path}\n` : `config already exists at ${path} (use --force)\n`);
      return;
    }
    const { config, source, issues } = loader.load();
    process.stdout.write(`# config source: ${source} (${loader.getPath()})\n`);
    for (const line of ConfigLoader.describe(config)) process.stdout.write(`${line}\n`);
    if (issues.length > 0) {
      process.stdout.write('\n# validation issues:\n');
      for (const issue of issues) process.stdout.write(`  ${issue.path}: ${issue.message}\n`);
    }
  });

function normaliseFormat(value: string): ExportFormat {
  const v = value.toLowerCase();
  if (v === 'ndjson' || v === 'csv' || v === 'json') return v;
  return 'json';
}

function todayKey(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${(d.getUTCMonth() + 1).toString().padStart(2, '0')}-${d
    .getUTCDate()
    .toString()
    .padStart(2, '0')}`;
}

program.parseAsync(process.argv).catch((err) => {
  process.stderr.write(`fatal: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
