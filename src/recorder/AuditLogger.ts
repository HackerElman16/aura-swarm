import { v7 as uuidv7 } from 'uuid';
import {
  chainHash,
  GENESIS_HASH,
  signPayload,
  verifyChain,
  verifyPayload,
  type KeyPair,
} from '../utils/crypto.js';
import type { ToolCallRow, SessionStore } from '../storage/SessionStore.js';

/**
 * Tamper-evident audit chain over recorded tool calls. Each call is signed
 * with the AURA identity key and links to its predecessor via prevHash, so
 * any retroactive edit or deletion is detectable by verifyIntegrity().
 */

export interface AuditEntryInput {
  sessionId: string;
  timestamp: number;
  agentId: string;
  agentName: string;
  toolName: string;
  args: unknown;
  result: unknown;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  isError: boolean;
  errorMessage: string | null;
}

/** The canonical signable body of a record (excludes signature itself). */
export interface AuditBody {
  id: string;
  sessionId: string;
  timestamp: number;
  agentId: string;
  toolName: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  isError: boolean;
  prevHash: string;
}

export class AuditLogger {
  private prevHash: string;

  constructor(
    private readonly keyPair: KeyPair | undefined,
    initialPrevHash: string = GENESIS_HASH,
  ) {
    this.prevHash = initialPrevHash;
  }

  /** Restores chain head from the last persisted record after a restart. */
  resumeFrom(lastCall: ToolCallRow | null): void {
    if (lastCall === null) {
      this.prevHash = GENESIS_HASH;
      return;
    }
    const body = bodyFromRow(lastCall);
    this.prevHash = chainHash(lastCall.prevHash, body);
  }

  getHead(): string {
    return this.prevHash;
  }

  /** Builds a signed, chained ToolCallRow ready for persistence. */
  build(input: AuditEntryInput): ToolCallRow {
    const id = uuidv7();
    const body: AuditBody = {
      id,
      sessionId: input.sessionId,
      timestamp: input.timestamp,
      agentId: input.agentId,
      toolName: input.toolName,
      latencyMs: input.latencyMs,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      costUsd: input.costUsd,
      isError: input.isError,
      prevHash: this.prevHash,
    };
    const signature = signPayload(body, this.keyPair);
    const row: ToolCallRow = {
      id,
      sessionId: input.sessionId,
      timestamp: input.timestamp,
      agentId: input.agentId,
      agentName: input.agentName,
      toolName: input.toolName,
      argsJson: safeStringify(input.args),
      resultJson: input.result === undefined ? null : safeStringify(input.result),
      latencyMs: input.latencyMs,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      costUsd: input.costUsd,
      isError: input.isError,
      errorMessage: input.errorMessage,
      signature,
      prevHash: this.prevHash,
    };
    this.prevHash = chainHash(this.prevHash, body);
    return row;
  }

  /** Verifies signatures + hash chain for a session's recorded calls. */
  static verifyIntegrity(
    store: SessionStore,
    sessionId: string,
    publicKey?: KeyPair['publicKey'],
  ): AuditVerification {
    const calls = store.getToolCalls(sessionId);
    const chain = verifyChain(
      calls,
      (row) => bodyFromRow(row),
      (row) => row.prevHash,
    );

    let badSignatures = 0;
    for (const call of calls) {
      const ok = verifyPayload(bodyFromRow(call), call.signature, publicKey);
      if (!ok) badSignatures++;
    }

    return {
      total: calls.length,
      chainValid: chain.valid,
      brokenAtIndex: chain.brokenAtIndex,
      badSignatures,
      valid: chain.valid && badSignatures === 0,
    };
  }
}

export interface AuditVerification {
  total: number;
  chainValid: boolean;
  brokenAtIndex: number | null;
  badSignatures: number;
  valid: boolean;
}

function bodyFromRow(row: ToolCallRow): AuditBody {
  return {
    id: row.id,
    sessionId: row.sessionId,
    timestamp: row.timestamp,
    agentId: row.agentId,
    toolName: row.toolName,
    latencyMs: row.latencyMs,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    costUsd: row.costUsd,
    isError: row.isError,
    prevHash: row.prevHash,
  };
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value ?? null);
  } catch {
    return JSON.stringify({ unserializable: String(value) });
  }
}
