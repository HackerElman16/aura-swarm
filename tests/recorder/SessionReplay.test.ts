import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Database } from '../../src/storage/Database.js';
import { SessionStore } from '../../src/storage/SessionStore.js';
import { SessionReplay } from '../../src/recorder/SessionReplay.js';
import { AuditLogger } from '../../src/recorder/AuditLogger.js';
import { generateKeyPair } from '../../src/utils/crypto.js';

describe('SessionReplay', () => {
  let db: Database;
  let store: SessionStore;
  let sessionId: string;

  beforeEach(() => {
    db = new Database(':memory:');
    store = new SessionStore(db);
    sessionId = 'sess-1';
    store.createSession({ id: sessionId, name: 'replay', startedAt: 1000 });
    const audit = new AuditLogger(generateKeyPair());
    for (let i = 0; i < 5; i++) {
      const row = audit.build({
        sessionId,
        timestamp: 1000 + i * 100,
        agentId: 'coder-1',
        agentName: 'coder-1',
        toolName: i % 2 === 0 ? 'swarm_status' : 'agent_list',
        args: {},
        result: { ok: true },
        latencyMs: 10 + i,
        inputTokens: 5,
        outputTokens: 5,
        costUsd: 0.001,
        isError: false,
        errorMessage: null,
      });
      store.insertToolCall(row);
    }
  });

  afterEach(() => {
    db.close();
  });

  it('loads a session and reports total', () => {
    const replay = new SessionReplay(store);
    let loadedTotal = 0;
    replay.on('loaded', (_s, total) => {
      loadedTotal = total;
    });
    replay.load(sessionId);
    expect(loadedTotal).toBe(5);
    expect(replay.getProgress().total).toBe(5);
  });

  it('steps through calls one at a time', () => {
    const replay = new SessionReplay(store);
    const emitted: string[] = [];
    replay.on('call', (row) => emitted.push(row.toolName));
    replay.load(sessionId);
    replay.step();
    replay.step();
    expect(emitted.length).toBe(2);
    expect(replay.getProgress().current).toBe(2);
  });

  it('seeks by fraction', () => {
    const replay = new SessionReplay(store);
    replay.load(sessionId);
    replay.seekFraction(0.5);
    expect(replay.getProgress().current).toBe(2);
  });

  it('changes playback speed', () => {
    const replay = new SessionReplay(store);
    replay.load(sessionId);
    replay.setSpeed(4);
    expect(replay.getSpeed()).toBe(4);
  });

  it('throws on unknown session', () => {
    const replay = new SessionReplay(store);
    expect(() => replay.load('missing')).toThrow(/not found/);
  });

  it('plays to completion emitting all calls', async () => {
    const replay = new SessionReplay(store);
    const seen: string[] = [];
    replay.on('call', (row) => seen.push(row.id));
    await new Promise<void>((resolve) => {
      replay.on('ended', () => resolve());
      replay.load(sessionId);
      replay.setSpeed(4);
      replay.play();
    });
    expect(seen.length).toBe(5);
  });
});
