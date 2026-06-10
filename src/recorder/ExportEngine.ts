import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expandHome } from '../utils/logger.js';
import type { SessionStore, ToolCallRow, SessionRow } from '../storage/SessionStore.js';

/**
 * Exports recorded sessions to JSON, NDJSON or CSV for offline analysis.
 * JSON includes session metadata + full call records; NDJSON is one call per
 * line (stream-friendly); CSV is a flat tabular projection.
 */

export type ExportFormat = 'json' | 'ndjson' | 'csv';

export interface ExportResult {
  format: ExportFormat;
  path: string;
  bytes: number;
  records: number;
}

export class ExportEngine {
  constructor(
    private readonly store: SessionStore,
    private readonly exportDir: string = '~/.aura/exports',
  ) {}

  /** Serialises a session to a string in the chosen format. */
  serialize(sessionId: string, format: ExportFormat): string {
    const session = this.store.getSession(sessionId);
    if (session === null) throw new Error(`session not found: ${sessionId}`);
    const calls = this.store.getToolCalls(sessionId);

    switch (format) {
      case 'json':
        return this.toJson(session, calls);
      case 'ndjson':
        return this.toNdjson(calls);
      case 'csv':
        return this.toCsv(calls);
    }
  }

  /** Writes a session export to disk under the export directory. */
  export(sessionId: string, format: ExportFormat, outDir?: string): ExportResult {
    const content = this.serialize(sessionId, format);
    const dir = expandHome(outDir ?? this.exportDir);
    mkdirSync(dir, { recursive: true });
    const ext = format === 'ndjson' ? 'ndjson' : format;
    const path = join(dir, `${sessionId}.${ext}`);
    writeFileSync(path, content, 'utf8');
    const records = format === 'json' ? this.store.countToolCalls(sessionId) : content.length === 0 ? 0 : content.trimEnd().split('\n').length;
    return {
      format,
      path,
      bytes: Buffer.byteLength(content, 'utf8'),
      records: format === 'csv' ? Math.max(0, records - 1) : records,
    };
  }

  private toJson(session: SessionRow, calls: ToolCallRow[]): string {
    return JSON.stringify(
      {
        session,
        calls: calls.map((c) => ({
          ...c,
          args: tryParse(c.argsJson),
          result: c.resultJson === null ? null : tryParse(c.resultJson),
        })),
        exportedAt: new Date().toISOString(),
        version: '0.1.0',
      },
      null,
      2,
    );
  }

  private toNdjson(calls: ToolCallRow[]): string {
    return calls
      .map((c) =>
        JSON.stringify({
          ...c,
          args: tryParse(c.argsJson),
          result: c.resultJson === null ? null : tryParse(c.resultJson),
        }),
      )
      .join('\n');
  }

  private toCsv(calls: ToolCallRow[]): string {
    const header = [
      'id',
      'timestamp',
      'agent_id',
      'agent_name',
      'tool_name',
      'latency_ms',
      'input_tokens',
      'output_tokens',
      'cost_usd',
      'is_error',
      'error_message',
    ];
    const rows = calls.map((c) =>
      [
        c.id,
        new Date(c.timestamp).toISOString(),
        c.agentId,
        c.agentName,
        c.toolName,
        c.latencyMs,
        c.inputTokens,
        c.outputTokens,
        c.costUsd.toFixed(6),
        c.isError ? '1' : '0',
        c.errorMessage ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
    return [header.join(','), ...rows].join('\n');
  }
}

function csvCell(value: string | number): string {
  const s = String(value);
  if (/[",\n]/u.test(s)) {
    return `"${s.replace(/"/gu, '""')}"`;
  }
  return s;
}

function tryParse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return json;
  }
}
