import { EventEmitter } from 'eventemitter3';
import { v7 as uuidv7 } from 'uuid';
import { AuditLogger, type AuditEntryInput } from './AuditLogger.js';
import { loadOrCreateKeyPair, type KeyPair } from '../utils/crypto.js';
import type { SessionStore, ToolCallRow } from '../storage/SessionStore.js';
import type { ToolCallInterceptor, InterceptedCallEnd } from '../mcp/ToolCallInterceptor.js';
import type { CostTracker } from '../cost/CostTracker.js';
import { getLogger } from '../utils/logger.js';

/**
 * Subscribes to the ToolCallInterceptor and records every completed call as
 * a signed, chained ToolCallRow in SQLite. Owns the lifecycle of a recording
 * session and enforces the DB size cap by pruning old sessions.
 */

export interface RecorderEvents {
  recorded: (row: ToolCallRow) => void;
  session_started: (sessionId: string, name: string) => void;
  session_ended: (sessionId: string) => void;
  pruned: (removed: number) => void;
}

export interface SessionRecorderOptions {
  store: SessionStore;
  interceptor: ToolCallInterceptor;
  costTracker: CostTracker;
  keyPair?: KeyPair;
  maxDbSizeMb?: number;
  /** Called to read current DB size for the prune check. */
  dbSizeBytes?: () => number;
}

export class SessionRecorder extends EventEmitter<RecorderEvents> {
  private readonly store: SessionStore;
  private readonly interceptor: ToolCallInterceptor;
  private readonly costTracker: CostTracker;
  private readonly audit: AuditLogger;
  private readonly maxDbBytes: number;
  private readonly dbSizeBytes: () => number;
  private readonly log = getLogger().child('SessionRecorder');

  private sessionId: string | null = null;
  private recording = false;
  private boundHandler: ((event: InterceptedCallEnd) => void) | null = null;

  constructor(options: SessionRecorderOptions) {
    super();
    this.store = options.store;
    this.interceptor = options.interceptor;
    this.costTracker = options.costTracker;
    const keyPair = options.keyPair ?? loadOrCreateKeyPair();
    this.audit = new AuditLogger(keyPair);
    this.maxDbBytes = (options.maxDbSizeMb ?? 500) * 1024 * 1024;
    this.dbSizeBytes = options.dbSizeBytes ?? (() => 0);
  }

  getSessionId(): string | null {
    return this.sessionId;
  }

  isRecording(): boolean {
    return this.recording;
  }

  start(name: string, meta?: { topology?: string | null; agentCount?: number }): string {
    if (this.recording) return this.sessionId as string;
    const id = uuidv7();
    this.sessionId = id;
    this.store.createSession({
      id,
      name,
      startedAt: Date.now(),
      topology: meta?.topology ?? null,
      agentCount: meta?.agentCount ?? 0,
    });
    this.audit.resumeFrom(null);
    this.recording = true;

    this.boundHandler = (event) => this.onCallEnd(event);
    this.interceptor.on('call_end', this.boundHandler);
    this.log.info('recording started', { sessionId: id, name });
    this.emit('session_started', id, name);
    return id;
  }

  stop(): void {
    if (!this.recording) return;
    this.recording = false;
    if (this.boundHandler !== null) {
      this.interceptor.off('call_end', this.boundHandler);
      this.boundHandler = null;
    }
    if (this.sessionId !== null) {
      this.store.endSession(this.sessionId, Date.now());
      this.log.info('recording stopped', { sessionId: this.sessionId });
      this.emit('session_ended', this.sessionId);
    }
    this.sessionId = null;
  }

  updateMeta(topology: string | null, agentCount: number): void {
    if (this.sessionId === null) return;
    this.store.updateSessionStats(this.sessionId, topology, agentCount);
  }

  private onCallEnd(event: InterceptedCallEnd): void {
    if (!this.recording || this.sessionId === null) return;

    const cost = this.costTracker.price(event.toolName, event.args, event.result);
    const input: AuditEntryInput = {
      sessionId: this.sessionId,
      timestamp: event.endedAt,
      agentId: event.agentId,
      agentName: event.agentName,
      toolName: event.toolName,
      args: event.args,
      result: event.result,
      latencyMs: event.latencyMs,
      inputTokens: cost.inputTokens,
      outputTokens: cost.outputTokens,
      costUsd: cost.costUsd,
      isError: event.isError,
      errorMessage: event.errorMessage,
    };

    const row = this.audit.build(input);
    try {
      this.store.insertToolCall(row);
      this.emit('recorded', row);
    } catch (err) {
      this.log.error('failed to persist tool call', {
        error: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    this.enforceSizeCap();
  }

  private enforceSizeCap(): void {
    const size = this.dbSizeBytes();
    if (size > 0 && size > this.maxDbBytes) {
      const removed = this.store.pruneOldestSessions(20);
      if (removed > 0) {
        this.log.warn('pruned old sessions to enforce size cap', { removed, size });
        this.emit('pruned', removed);
      }
    }
  }
}
