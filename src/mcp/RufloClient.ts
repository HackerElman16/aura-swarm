import { EventEmitter } from 'eventemitter3';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  parseToolInput,
  parseToolOutput,
  type RufloToolMap,
  type RufloToolName,
} from './RufloToolRegistry.js';
import { ToolCallInterceptor } from './ToolCallInterceptor.js';
import type { AuraTransport, ConnectedClient } from './transports/StdioTransport.js';
import { withTimeout } from './transports/StdioTransport.js';
import { getLogger } from '../utils/logger.js';

/**
 * Typed MCP client for the Ruflo server with:
 *  - auto-reconnect (exponential backoff, N attempts, then 'fatal')
 *  - bounded-concurrency call queue (default 10), per-call timeout (30s)
 *  - rolling metrics: calls/sec, avg latency, error rate, uptime
 *  - lifecycle events surfaced through a shared ToolCallInterceptor
 */

export interface ClientMetrics {
  callsPerSec: number;
  avgLatencyMs: number;
  errorRate: number;
  uptimeMs: number;
  totalCalls: number;
  totalErrors: number;
  queueDepth: number;
  connected: boolean;
}

export interface CallOptions {
  timeout?: number;
  priority?: 'high' | 'normal';
}

export interface RufloClientOptions {
  transport: AuraTransport;
  reconnectAttempts?: number;
  concurrency?: number;
  defaultTimeoutMs?: number;
  /** Override backoff base for tests (ms). */
  backoffBaseMs?: number;
}

export interface RufloClientEvents {
  connected: () => void;
  disconnected: (reason: string) => void;
  reconnecting: (attempt: number, delayMs: number) => void;
  fatal: (error: Error) => void;
  tool_called: (name: string) => void;
  tool_completed: (name: string, latencyMs: number) => void;
  tool_error: (name: string, error: Error) => void;
}

interface QueueItem {
  toolName: RufloToolName;
  rawArgs: unknown;
  timeoutMs: number;
  priority: 'high' | 'normal';
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_CONCURRENCY = 10;
const DEFAULT_RECONNECT = 5;
const METRIC_WINDOW = 100;

export class RufloClient extends EventEmitter<RufloClientEvents> {
  readonly interceptor = new ToolCallInterceptor();

  private readonly transport: AuraTransport;
  private readonly reconnectAttempts: number;
  private readonly concurrency: number;
  private readonly defaultTimeoutMs: number;
  private readonly backoffBaseMs: number;
  private readonly log = getLogger().child('RufloClient');

  private connection: ConnectedClient | null = null;
  private connecting = false;
  private intentionalClose = false;
  private connectedAt = 0;

  private readonly queue: QueueItem[] = [];
  private inFlight = 0;

  private totalCalls = 0;
  private totalErrors = 0;
  private readonly latencyWindow: number[] = [];
  private readonly callTimestamps: number[] = [];

  constructor(options: RufloClientOptions) {
    super();
    this.transport = options.transport;
    this.reconnectAttempts = options.reconnectAttempts ?? DEFAULT_RECONNECT;
    this.concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.backoffBaseMs = options.backoffBaseMs ?? 500;
  }

  async connect(): Promise<void> {
    this.intentionalClose = false;
    await this.establish();
  }

  private async establish(): Promise<void> {
    if (this.connecting) return;
    this.connecting = true;
    let attempt = 0;
    let lastError: Error | null = null;

    while (attempt <= this.reconnectAttempts && !this.intentionalClose) {
      try {
        if (attempt > 0) {
          const delay = this.backoffBaseMs * 2 ** (attempt - 1);
          this.emit('reconnecting', attempt, delay);
          this.log.warn('reconnecting', { attempt, delay });
          await sleep(delay);
        }
        this.connection = await this.transport.connect();
        this.connectedAt = Date.now();
        this.connecting = false;
        this.log.info('connected', { transport: this.transport.describe() });
        this.emit('connected');
        this.pump();
        return;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        this.log.error('connect attempt failed', { attempt, error: lastError.message });
        attempt++;
      }
    }

    this.connecting = false;
    const fatal = lastError ?? new Error('connection failed');
    this.emit('fatal', fatal);
    throw fatal;
  }

  async disconnect(): Promise<void> {
    this.intentionalClose = true;
    const conn = this.connection;
    this.connection = null;
    for (const item of this.queue.splice(0)) {
      item.reject(new Error('client disconnected'));
    }
    if (conn !== null) {
      await conn.close();
      this.emit('disconnected', 'manual');
    }
  }

  isConnected(): boolean {
    return this.connection !== null;
  }

  getQueueDepth(): number {
    return this.queue.length + this.inFlight;
  }

  async callTool<T extends RufloToolName>(
    name: T,
    args: RufloToolMap[T]['input'],
    opts?: CallOptions,
  ): Promise<RufloToolMap[T]['output']> {
    const rawArgs = parseToolInput(name, args);
    const timeoutMs = opts?.timeout ?? this.defaultTimeoutMs;
    const priority = opts?.priority ?? 'normal';

    const result = await new Promise<unknown>((resolve, reject) => {
      const item: QueueItem = { toolName: name, rawArgs, timeoutMs, priority, resolve, reject };
      if (priority === 'high') {
        const idx = this.queue.findIndex((q) => q.priority === 'normal');
        if (idx === -1) this.queue.push(item);
        else this.queue.splice(idx, 0, item);
      } else {
        this.queue.push(item);
      }
      this.pump();
    });

    return parseToolOutput(name, result);
  }

  private pump(): void {
    if (this.connection === null) return;
    while (this.inFlight < this.concurrency && this.queue.length > 0) {
      const item = this.queue.shift();
      if (item === undefined) break;
      this.inFlight++;
      void this.execute(item).finally(() => {
        this.inFlight--;
        this.pump();
      });
    }
  }

  private async execute(item: QueueItem): Promise<void> {
    const conn = this.connection;
    if (conn === null) {
      item.reject(new Error('not connected'));
      return;
    }
    const callId = this.interceptor.begin(item.toolName, item.rawArgs);
    this.emit('tool_called', item.toolName);
    this.totalCalls++;
    this.recordTimestamp();

    try {
      const raw = await withTimeout(
        callMcpTool(conn.client, item.toolName, item.rawArgs),
        item.timeoutMs,
        `tool '${item.toolName}' timed out after ${item.timeoutMs}ms`,
      );
      const end = this.interceptor.complete(callId, raw);
      if (end !== null) this.recordLatency(end.latencyMs);
      this.emit('tool_completed', item.toolName, end?.latencyMs ?? 0);
      item.resolve(raw);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.totalErrors++;
      this.interceptor.fail(callId, error);
      this.emit('tool_error', item.toolName, error);
      this.maybeReconnect(error);
      item.reject(error);
    }
  }

  private maybeReconnect(error: Error): void {
    if (this.intentionalClose) return;
    const transient = /timed out|closed|EPIPE|ECONNRESET|not connected|stream/i.test(error.message);
    if (transient && this.connection !== null) {
      this.log.warn('connection looks unhealthy, recycling', { error: error.message });
      const conn = this.connection;
      this.connection = null;
      this.emit('disconnected', error.message);
      void conn.close().catch(() => undefined);
      void this.establish().catch(() => undefined);
    }
  }

  private recordTimestamp(): void {
    const now = Date.now();
    this.callTimestamps.push(now);
    const cutoff = now - 1000;
    while (this.callTimestamps.length > 0 && (this.callTimestamps[0] ?? 0) < cutoff) {
      this.callTimestamps.shift();
    }
  }

  private recordLatency(ms: number): void {
    this.latencyWindow.push(ms);
    if (this.latencyWindow.length > METRIC_WINDOW) this.latencyWindow.shift();
  }

  getMetrics(): ClientMetrics {
    const now = Date.now();
    const cutoff = now - 1000;
    const callsPerSec = this.callTimestamps.filter((t) => t >= cutoff).length;
    const avgLatency =
      this.latencyWindow.length === 0
        ? 0
        : this.latencyWindow.reduce((a, b) => a + b, 0) / this.latencyWindow.length;
    return {
      callsPerSec,
      avgLatencyMs: avgLatency,
      errorRate: this.totalCalls === 0 ? 0 : this.totalErrors / this.totalCalls,
      uptimeMs: this.connectedAt === 0 ? 0 : now - this.connectedAt,
      totalCalls: this.totalCalls,
      totalErrors: this.totalErrors,
      queueDepth: this.getQueueDepth(),
      connected: this.isConnected(),
    };
  }
}

/**
 * Invokes an MCP tool and unwraps the structured content. Ruflo returns
 * results either as `structuredContent` or as a JSON string inside the first
 * text content block; both are handled.
 */
async function callMcpTool(client: Client, name: string, args: unknown): Promise<unknown> {
  const response = await client.callTool({
    name,
    arguments: (args ?? {}) as Record<string, unknown>,
  });

  const structured = (response as { structuredContent?: unknown }).structuredContent;
  if (structured !== undefined) return structured;

  const content = (response as { content?: unknown }).content;
  if (Array.isArray(content)) {
    for (const block of content) {
      if (
        block !== null &&
        typeof block === 'object' &&
        (block as { type?: unknown }).type === 'text'
      ) {
        const text = (block as { text?: unknown }).text;
        if (typeof text === 'string') {
          try {
            return JSON.parse(text);
          } catch {
            return { text };
          }
        }
      }
    }
  }
  return response;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
