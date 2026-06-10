import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Database } from '../../src/storage/Database.js';
import { SessionStore } from '../../src/storage/SessionStore.js';
import { SessionRecorder } from '../../src/recorder/SessionRecorder.js';
import { ToolCallInterceptor } from '../../src/mcp/ToolCallInterceptor.js';
import { CostTracker } from '../../src/cost/CostTracker.js';
import { AuditLogger } from '../../src/recorder/AuditLogger.js';
import { generateKeyPair } from '../../src/utils/crypto.js';

describe('SessionRecorder', () => {
  let db: Database;
  let store: SessionStore;
  let interceptor: ToolCallInterceptor;
  let recorder: SessionRecorder;

  beforeEach(() => {
    db = new Database(':memory:');
    store = new SessionStore(db);
    interceptor = new ToolCallInterceptor();
    recorder = new SessionRecorder({
      store,
      interceptor,
      costTracker: new CostTracker(),
      keyPair: generateKeyPair(),
    });
  });

  afterEach(() => {
    db.close();
  });

  function emitCall(tool: string, isError = false): void {
    const id = interceptor.begin(tool, { agentId: 'coder-1', agentName: 'coder-1' });
    if (isError) interceptor.fail(id, new Error('x'));
    else interceptor.complete(id, { ok: true });
  }

  it('records completed calls into the session', () => {
    const sessionId = recorder.start('test-session');
    emitCall('swarm_status');
    emitCall('agent_list');
    const calls = store.getToolCalls(sessionId);
    expect(calls.length).toBe(2);
    expect(store.getSession(sessionId)?.totalCalls).toBe(2);
  });

  it('signs and chains records (verifiable)', () => {
    const keyPair = generateKeyPair();
    const r = new SessionRecorder({
      store,
      interceptor,
      costTracker: new CostTracker(),
      keyPair,
    });
    const sessionId = r.start('chain-session');
    emitCall('swarm_status');
    emitCall('agent_list');
    emitCall('coordination_metrics');
    const verification = AuditLogger.verifyIntegrity(store, sessionId, keyPair.publicKey);
    expect(verification.valid).toBe(true);
    expect(verification.total).toBe(3);
    expect(verification.badSignatures).toBe(0);
  });

  it('detects tampering when a record is mutated', () => {
    const keyPair = generateKeyPair();
    const r = new SessionRecorder({
      store,
      interceptor,
      costTracker: new CostTracker(),
      keyPair,
    });
    const sessionId = r.start('tamper-session');
    emitCall('swarm_status');
    emitCall('agent_list');
    // Mutate a persisted record directly.
    db.raw.prepare('UPDATE tool_calls SET cost_usd = 99 WHERE session_id = ?').run(sessionId);
    const verification = AuditLogger.verifyIntegrity(store, sessionId, keyPair.publicKey);
    expect(verification.valid).toBe(false);
  });

  it('does not record after stop', () => {
    const sessionId = recorder.start('stop-session');
    emitCall('swarm_status');
    recorder.stop();
    emitCall('agent_list');
    expect(store.getToolCalls(sessionId).length).toBe(1);
  });

  it('ignores duplicate start', () => {
    const id1 = recorder.start('one');
    const id2 = recorder.start('two');
    expect(id1).toBe(id2);
  });
});
